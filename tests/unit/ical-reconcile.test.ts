import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IcalError, parseIcal, type FeedEvent } from "../../src/domain/ical/parser";
import {
  assertNotSuspiciouslyEmpty,
  isPlanEmpty,
  reconcile,
  type ExistingBlock,
  type ExistingBooking,
  type SyncPlan,
} from "../../src/domain/ical/reconcile";

const fixtureEvents = parseIcal(readFileSync("tests/fixtures/airbnb-sample.sanitized.ics", "utf8")).events;
const TODAY = "2028-11-27";

interface State {
  bookings: ExistingBooking[];
  blocks: ExistingBlock[];
}

/** Mô phỏng đúng ngữ nghĩa hàm apply_ical_sync ở database, để kiểm tra nhiều lần đồng bộ liên tiếp. */
function apply(state: State, plan: SyncPlan): State {
  const bookings = state.bookings.map((b) => ({ ...b }));
  const byId = new Map(bookings.map((b) => [b.id, b]));
  let n = bookings.length;
  for (const i of plan.bookingInserts) {
    bookings.push({ id: `b${++n}`, uid: i.uid, reservationCode: i.reservationCode, checkIn: i.checkIn, checkOut: i.checkOut, status: "confirmed", version: 1, missingCount: 0, syncCancelled: false });
  }
  for (const u of plan.bookingUpdates) {
    const b = byId.get(u.id)!;
    expect(b.version).toBe(u.expectedVersion);
    Object.assign(b, { uid: u.uid, reservationCode: u.reservationCode, checkIn: u.checkIn, checkOut: u.checkOut, missingCount: 0, version: b.version + 1 });
    if (u.reactivate) Object.assign(b, { status: "confirmed", syncCancelled: false });
  }
  for (const m of plan.markMissing) {
    const b = byId.get(m.id)!;
    b.missingCount += 1;
    b.version += 1;
  }
  for (const c of plan.cancels) {
    const b = byId.get(c.id)!;
    Object.assign(b, { status: "cancelled", syncCancelled: true, version: b.version + 1 });
  }
  const blocks = state.blocks.filter((b) => !plan.blockDeletes.includes(b.uid));
  for (const u of plan.blockUpserts) {
    const i = blocks.findIndex((b) => b.uid === u.uid);
    if (i >= 0) blocks[i] = { ...u };
    else blocks.push({ ...u });
  }
  return { bookings, blocks };
}

const empty: State = { bookings: [], blocks: [] };
const sync = (state: State, events: FeedEvent[], today = TODAY) =>
  reconcile({ events, existingBookings: state.bookings, existingBlocks: state.blocks, today });
const run = (state: State, events: FeedEvent[], today = TODAY) => apply(state, sync(state, events, today));

const bookingEv = (uid: string, code: string | null, checkIn: string, checkOut: string): FeedEvent => ({ uid, kind: "booking", checkIn, checkOut, reservationCode: code });

describe("nhập lịch thật lần đầu", () => {
  it("thêm 20 booking và 2 khoảng chặn, kể cả booking đang ở (check-out hôm nay)", () => {
    const plan = sync(empty, fixtureEvents);
    expect(plan.bookingInserts).toHaveLength(20);
    expect(plan.blockUpserts).toHaveLength(2);
    expect(plan.cancels).toHaveLength(0);
  });
  it("chạy lại lần hai trên cùng lịch ⇒ kế hoạch RỖNG (không tạo trùng)", () => {
    let s = run(empty, fixtureEvents);
    for (let i = 0; i < 5; i++) {
      expect(isPlanEmpty(sync(s, fixtureEvents))).toBe(true);
      s = run(s, fixtureEvents);
    }
    expect(s.bookings).toHaveLength(20);
    expect(s.blocks).toHaveLength(2);
  });
  it("kết quả xác định: cùng đầu vào cho cùng kế hoạch", () => {
    expect(sync(empty, fixtureEvents)).toEqual(sync(empty, fixtureEvents));
  });
  it("bỏ qua booking đã kết thúc từ trước hôm nay (không nhập lịch sử)", () => {
    const plan = sync(empty, fixtureEvents, "2029-02-01");
    expect(plan.bookingInserts.every((i) => i.checkOut >= "2029-02-01")).toBe(true);
    expect(plan.bookingInserts.length).toBeLessThan(20);
  });
});

describe("booking biến mất khỏi lịch (BR-08)", () => {
  const without = (events: FeedEvent[], code: string) => events.filter((e) => e.reservationCode !== code);
  const target = fixtureEvents.filter((e) => e.kind === "booking")[3]!; // booking tương lai
  const base = () => run(empty, fixtureEvents);
  const find = (s: State) => s.bookings.find((b) => b.reservationCode === target.reservationCode)!;

  it("lần 1 vắng: chỉ đánh dấu; lần 2 liên tiếp: mới hủy", () => {
    const feed = without(fixtureEvents, target.reservationCode!);
    const p1 = sync(base(), feed);
    expect(p1.markMissing).toHaveLength(1);
    expect(p1.cancels).toHaveLength(0);
    const s1 = apply(base(), p1);
    expect(find(s1)).toMatchObject({ status: "confirmed", missingCount: 1 });

    const p2 = sync(s1, feed);
    expect(p2.cancels).toHaveLength(1);
    const s2 = apply(s1, p2);
    expect(find(s2)).toMatchObject({ status: "cancelled", syncCancelled: true });
    expect(isPlanEmpty(sync(s2, feed))).toBe(true); // lần 3: không làm gì thêm
  });
  it("xuất hiện lại sau khi vắng 1 lần ⇒ xóa dấu vắng, không hủy", () => {
    const s1 = run(base(), without(fixtureEvents, target.reservationCode!));
    const s2 = run(s1, fixtureEvents);
    expect(find(s2)).toMatchObject({ status: "confirmed", missingCount: 0 });
    expect(isPlanEmpty(sync(s2, fixtureEvents))).toBe(true);
  });
  it("đã bị đồng bộ hủy rồi xuất hiện lại ⇒ khôi phục", () => {
    const feed = without(fixtureEvents, target.reservationCode!);
    const cancelled = run(run(base(), feed), feed);
    expect(find(cancelled).status).toBe("cancelled");
    const plan = sync(cancelled, fixtureEvents);
    expect(plan.bookingUpdates.some((u) => u.reactivate)).toBe(true);
    expect(plan.bookingInserts).toHaveLength(0);
    expect(find(apply(cancelled, plan))).toMatchObject({ status: "confirmed", syncCancelled: false });
  });
  it("booking đã kết thúc vắng mặt thì KHÔNG bị hủy (Airbnb xóa booking cũ là bình thường)", () => {
    const s = base();
    const later = "2028-12-05"; // booking đầu tiên (→ 27/11) đã kết thúc
    const plan = sync(s, fixtureEvents.slice(1), later);
    const first = s.bookings.find((b) => b.reservationCode === "HMTEST0001")!;
    expect([...plan.markMissing, ...plan.cancels].some((r) => r.id === first.id)).toBe(false);
  });
  it("booking đang ở (checked_in) vắng mặt: không bao giờ tự hủy, chỉ cảnh báo", () => {
    let s = base();
    const b = find(s);
    b.status = "checked_in";
    b.missingCount = 5;
    const plan = sync(s, without(fixtureEvents, target.reservationCode!));
    expect(plan.cancels).toHaveLength(0);
    expect(plan.markMissing.map((m) => m.id)).toContain(b.id);
    expect(plan.warnings.join(" ")).toMatch(/kiểm tra thủ công/);
  });
});

describe("thay đổi của booking", () => {
  const e = [bookingEv("u1", "HMAAA11111", "2028-12-10", "2028-12-12")];
  it("UID đổi nhưng mã đặt chỗ giữ nguyên ⇒ cập nhật, không nhập trùng, không hủy", () => {
    const s = run(empty, e);
    const plan = sync(s, [bookingEv("u2", "HMAAA11111", "2028-12-10", "2028-12-12")]);
    expect(plan.bookingInserts).toHaveLength(0);
    expect(plan.cancels).toHaveLength(0);
    expect(plan.bookingUpdates).toHaveLength(1);
    expect(apply(s, plan).bookings[0]!.uid).toBe("u2");
  });
  it("khách gia hạn: ngày check-out đổi ⇒ cập nhật ngày", () => {
    const s = run(empty, e);
    const next = apply(s, sync(s, [bookingEv("u1", "HMAAA11111", "2028-12-10", "2028-12-14")]));
    expect(next.bookings[0]).toMatchObject({ checkOut: "2028-12-14", version: 2 });
  });
  it("UID đổi VÀ ngày đổi cùng lúc, chỉ còn mã đặt chỗ để nhận ra ⇒ cập nhật, không nhập trùng, không hủy", () => {
    const s = run(empty, e);
    const plan = sync(s, [bookingEv("u7", "HMAAA11111", "2028-12-11", "2028-12-15")]);
    expect(plan.bookingInserts).toHaveLength(0);
    expect(plan.markMissing).toHaveLength(0);
    expect(plan.cancels).toHaveLength(0);
    const next = apply(s, plan);
    expect(next.bookings).toHaveLength(1);
    expect(next.bookings[0]).toMatchObject({ uid: "u7", checkIn: "2028-12-11", checkOut: "2028-12-15" });
  });
  it("UID đổi và không có mã ⇒ khớp theo đúng cặp ngày", () => {
    const s = run(empty, [bookingEv("u1", null, "2028-12-10", "2028-12-12")]);
    const plan = sync(s, [bookingEv("u9", null, "2028-12-10", "2028-12-12")]);
    expect(plan.bookingInserts).toHaveLength(0);
    expect(plan.cancels).toHaveLength(0);
    expect(plan.bookingUpdates).toHaveLength(1);
  });
  it("hai booking nối liền (check-out = check-in) đều được nhập", () => {
    const plan = sync(empty, [bookingEv("a", "HMAAA00001", "2028-12-10", "2028-12-12"), bookingEv("b", "HMAAA00002", "2028-12-12", "2028-12-15")]);
    expect(plan.bookingInserts).toHaveLength(2);
  });
  it("booking người dùng đã hủy tay nhưng vẫn còn trên Airbnb ⇒ không nhập lại, chỉ cảnh báo", () => {
    const s = run(empty, e);
    s.bookings[0]!.status = "cancelled";
    s.bookings[0]!.syncCancelled = false;
    const plan = sync(s, e);
    expect(plan.bookingInserts).toHaveLength(0);
    expect(plan.bookingUpdates).toHaveLength(0);
    expect(plan.warnings.join(" ")).toMatch(/đã bị hủy/);
  });
  it("booking đã trả phòng không bị đụng tới", () => {
    const s = run(empty, e);
    s.bookings[0]!.status = "checked_out";
    expect(isPlanEmpty(sync(s, [bookingEv("u1", "HMAAA11111", "2028-12-10", "2028-12-13")]))).toBe(true);
  });
});

describe("khoảng chủ nhà chặn lịch", () => {
  const blk = (uid: string, a: string, b: string): FeedEvent => ({ uid, kind: "block", checkIn: a, checkOut: b, reservationCode: null });
  it("thêm, đổi ngày, và xóa khi chủ nhà bỏ chặn; không bao giờ thành booking", () => {
    let s = run(empty, [blk("k1", "2028-12-20", "2028-12-23")]);
    expect(s.blocks).toHaveLength(1);
    expect(s.bookings).toHaveLength(0);
    s = run(s, [blk("k1", "2028-12-20", "2028-12-25")]);
    expect(s.blocks[0]!.checkOut).toBe("2028-12-25");
    s = run(s, []);
    expect(s.blocks).toHaveLength(0);
  });
  it("khoảng chặn đã qua thì bỏ qua", () => {
    expect(isPlanEmpty(sync(empty, [blk("k1", "2028-11-01", "2028-11-05")]))).toBe(true);
  });
});

describe("lịch rỗng bất thường", () => {
  it("rỗng trong khi có booking Airbnb sắp tới ⇒ từ chối", () => {
    const s = run(empty, fixtureEvents);
    expect(() => assertNotSuspiciouslyEmpty([], s.bookings, TODAY)).toThrow(IcalError);
  });
  it("rỗng và chưa có booking sắp tới ⇒ hợp lệ; có sự kiện ⇒ hợp lệ", () => {
    expect(() => assertNotSuspiciouslyEmpty([], [], TODAY)).not.toThrow();
    expect(() => assertNotSuspiciouslyEmpty(fixtureEvents, [], TODAY)).not.toThrow();
  });
});
