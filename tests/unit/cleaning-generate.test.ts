import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseIcal } from "../../src/domain/ical/parser";
import {
  generateJobs, isJobPlanEmpty, isLateAddition, jobPlanToRpcPayload,
  type ExistingJob, type GenBooking, type GenRoom, type GenSettings, type JobPlan,
} from "../../src/domain/cleaning/generate";
import { businessInstant } from "../../src/domain/time";

const NOW = new Date("2028-12-01T03:00:00Z"); // 10:00 giờ VN, 01/12/2028
const SETTINGS: GenSettings = { standardCheckIn: "14:00", standardCheckOut: "11:00", staffStart: "10:30", vacantThresholdNights: 3, planDeadline: "20:00" };
const R1: GenRoom = { id: "r1", status: "active", defaultCleanMinutes: 45 };
const ROOMS: GenRoom[] = [R1, { id: "r2", status: "maintenance", defaultCleanMinutes: 45 }, { id: "r3", status: "retired", defaultCleanMinutes: 45 }];
const at = (date: string, hhmm: string) => businessInstant(date, hhmm);

const bk = (id: string, checkIn: string, checkOut: string, over: Partial<GenBooking> = {}): GenBooking => ({
  id, roomId: "r1", status: "confirmed", checkIn, checkOut, checkInTime: null, checkOutTime: null, actualCheckoutAt: null, lateCheckoutUntil: null, ...over,
});

interface State { jobs: ExistingJob[] }
/** Mô phỏng ngữ nghĩa hàm apply_job_plan ở database. */
function apply(state: State, plan: JobPlan): State {
  const jobs = state.jobs.map((j) => ({ ...j }));
  let n = jobs.length;
  for (const i of plan.inserts) {
    if (jobs.some((j) => j.dedupeKey === i.dedupeKey && j.status !== "cancelled")) continue;
    jobs.push({ id: `j${++n}`, roomId: i.roomId, type: i.jobType, origin: "system", serviceDate: i.serviceDate, earliestStartAt: i.earliestStartAt, deadlineAt: i.deadlineAt, dedupeKey: i.dedupeKey, status: "pending_assignment", version: 1, sameDayTurnover: i.sameDayTurnover, cancelledByUser: false });
  }
  for (const u of plan.updates) {
    const j = jobs.find((x) => x.id === u.id)!;
    expect(j.version).toBe(u.expectedVersion);
    expect(["pending_assignment", "assigned"]).toContain(j.status);
    Object.assign(j, { serviceDate: u.serviceDate, earliestStartAt: u.earliestStartAt, deadlineAt: u.deadlineAt, sameDayTurnover: u.sameDayTurnover, version: j.version + 1 });
  }
  for (const c of plan.cancels) {
    const j = jobs.find((x) => x.id === c.id)!;
    expect(j.version).toBe(c.expectedVersion);
    Object.assign(j, { status: "cancelled", cancelledByUser: false, version: j.version + 1 });
  }
  return { jobs };
}

// Mặc định: các phòng đã được xác lập "sạch" từ đầu năm (baseline), để các test CHECKOUT không bị lẫn việc refresh. Test refresh tự truyền `last`.
const BASELINE = new Map([["r1", new Date("2028-01-01T02:00:00Z")], ["r2", new Date("2028-01-01T02:00:00Z")], ["r3", new Date("2028-01-01T02:00:00Z")]]);
const run = (bookings: GenBooking[], state: State = { jobs: [] }, over: { last?: Map<string, Date>; now?: Date; rooms?: GenRoom[] } = {}) =>
  generateJobs({ rooms: over.rooms ?? ROOMS, bookings, lastCleanedAt: over.last ?? BASELINE, existingJobs: state.jobs, settings: SETTINGS, now: over.now ?? NOW });
const step = (bookings: GenBooking[], state: State = { jobs: [] }, over: { last?: Map<string, Date>; now?: Date; rooms?: GenRoom[] } = {}) => apply(state, run(bookings, state, over));
const cleaned = (when: Date) => new Map([["r1", when]]);

describe("CHECKOUT (BR-03)", () => {
  it("mỗi booking sinh đúng một việc vào ngày check-out, bắt đầu từ 11:00", () => {
    const p = run([bk("b1", "2028-12-01", "2028-12-03")]);
    expect(p.inserts).toHaveLength(1);
    expect(p.inserts[0]).toMatchObject({ jobType: "checkout", serviceDate: "2028-12-03", dedupeKey: "checkout:b1", estimatedMinutes: 45, sameDayTurnover: false, deadlineAt: null, sourceBookingId: "b1" });
    expect(p.inserts[0]!.earliestStartAt).toEqual(at("2028-12-03", "11:00"));
  });
  it("check-out và check-in cùng ngày ⇒ same-day turnover, deadline = giờ check-in (mặc định 14:00)", () => {
    const p = run([bk("b1", "2028-12-01", "2028-12-03"), bk("b2", "2028-12-03", "2028-12-05")]);
    const j = p.inserts.find((i) => i.dedupeKey === "checkout:b1")!;
    expect(j.sameDayTurnover).toBe(true);
    expect(j.deadlineAt).toEqual(at("2028-12-03", "14:00"));
    expect(p.inserts.find((i) => i.dedupeKey === "checkout:b2")!.sameDayTurnover).toBe(false);
  });
  it("giờ check-in riêng của booking kế tiếp được dùng làm deadline", () => {
    const p = run([bk("b1", "2028-12-01", "2028-12-03"), bk("b2", "2028-12-03", "2028-12-05", { checkInTime: "15:30" })]);
    expect(p.inserts.find((i) => i.dedupeKey === "checkout:b1")!.deadlineAt).toEqual(at("2028-12-03", "15:30"));
  });
  it("giờ check-out riêng của booking quyết định giờ bắt đầu", () => {
    expect(run([bk("b1", "2028-12-01", "2028-12-03", { checkOutTime: "12:00" })]).inserts[0]!.earliestStartAt).toEqual(at("2028-12-03", "12:00"));
  });
  it("check-out đã qua thì không sinh việc mới; check-out hôm nay thì có", () => {
    expect(run([bk("b1", "2028-11-20", "2028-11-30")]).inserts).toHaveLength(0);
    expect(run([bk("b1", "2028-11-28", "2028-12-01")]).inserts).toHaveLength(1);
  });
  it("khách trả phòng sớm (đã xác nhận): ngày dọn và giờ bắt đầu theo giờ thực, không sớm hơn 10:30", () => {
    const early = run([bk("b1", "2028-11-29", "2028-12-05", { actualCheckoutAt: at("2028-12-02", "10:45") })]).inserts[0]!;
    expect(early.serviceDate).toBe("2028-12-02");
    expect(early.earliestStartAt).toEqual(at("2028-12-02", "10:45"));
    const veryEarly = run([bk("b1", "2028-11-29", "2028-12-05", { actualCheckoutAt: at("2028-12-02", "07:00") })]).inserts[0]!;
    expect(veryEarly.earliestStartAt).toEqual(at("2028-12-02", "10:30"));
  });
  it("được trả muộn đến 12:30 ⇒ bắt đầu từ 12:30", () => {
    expect(run([bk("b1", "2028-12-01", "2028-12-03", { lateCheckoutUntil: at("2028-12-03", "12:30") })]).inserts[0]!.earliestStartAt).toEqual(at("2028-12-03", "12:30"));
  });
  it("phòng ngừng sử dụng không sinh việc; phòng bảo trì vẫn có việc checkout", () => {
    const p = run([bk("b1", "2028-12-01", "2028-12-03", { roomId: "r3" }), bk("b2", "2028-12-01", "2028-12-03", { roomId: "r2" })]);
    expect(p.inserts.map((i) => i.roomId)).toEqual(["r2"]);
  });
});

describe("idempotent (BR-06)", () => {
  const bookings = [bk("b1", "2028-12-01", "2028-12-03"), bk("b2", "2028-12-03", "2028-12-06"), bk("b3", "2028-12-20", "2028-12-22")];
  it("chạy lại nhiều lần trên cùng dữ liệu ⇒ không tạo thêm gì", () => {
    let s = step(bookings);
    const count = s.jobs.length;
    for (let i = 0; i < 5; i++) {
      expect(isJobPlanEmpty(run(bookings, s))).toBe(true);
      s = step(bookings, s);
    }
    expect(s.jobs).toHaveLength(count);
  });
  it("kết quả xác định", () => {
    expect(run(bookings)).toEqual(run(bookings));
  });
});

describe("thay đổi booking (BR-17, BR-18)", () => {
  it("đổi ngày check-out ⇒ cập nhật job (không tạo job mới)", () => {
    const s = step([bk("b1", "2028-12-01", "2028-12-03")]);
    const p = run([bk("b1", "2028-12-01", "2028-12-05")], s);
    expect(p.inserts).toHaveLength(0);
    expect(p.updates).toHaveLength(1);
    expect(p.updates[0]).toMatchObject({ serviceDate: "2028-12-05", expectedVersion: 1 });
    const s2 = apply(s, p);
    expect(s2.jobs).toHaveLength(1);
    expect(isJobPlanEmpty(run([bk("b1", "2028-12-01", "2028-12-05")], s2))).toBe(true);
  });
  it("có booking mới nối liền ⇒ job cũ thành same-day turnover", () => {
    const s = step([bk("b1", "2028-12-01", "2028-12-03")]);
    const p = run([bk("b1", "2028-12-01", "2028-12-03"), bk("b2", "2028-12-03", "2028-12-04")], s);
    expect(p.updates.find((u) => u.id === s.jobs[0]!.id)).toMatchObject({ sameDayTurnover: true, deadlineAt: at("2028-12-03", "14:00") });
  });
  it("booking bị hủy ⇒ job chưa giao bị hủy kèm lý do; vẫn không bị tạo lại", () => {
    const s = step([bk("b1", "2028-12-01", "2028-12-03")]);
    const p = run([bk("b1", "2028-12-01", "2028-12-03", { status: "cancelled" })], s);
    expect(p.cancels).toHaveLength(1);
    expect(p.cancels[0]!.reason).toMatch(/Booking đã hủy/);
    const s2 = apply(s, p);
    expect(s2.jobs[0]!.status).toBe("cancelled");
    expect(isJobPlanEmpty(run([bk("b1", "2028-12-01", "2028-12-03", { status: "cancelled" })], s2))).toBe(true);
  });
  it("việc đã giao cho nhân viên không bị tự đổi/hủy: chỉ cảnh báo", () => {
    const s = step([bk("b1", "2028-12-01", "2028-12-03")]);
    s.jobs[0]!.status = "sent";
    const moved = run([bk("b1", "2028-12-01", "2028-12-05")], s);
    expect(moved.updates).toHaveLength(0);
    expect(moved.warnings.join(" ")).toMatch(/đã giao/);
    const cancelled = run([bk("b1", "2028-12-01", "2028-12-03", { status: "cancelled" })], s);
    expect(cancelled.cancels).toHaveLength(0);
    expect(cancelled.warnings.join(" ")).toMatch(/đã giao/);
  });
  it("việc đã hoàn thành không bị đụng tới", () => {
    const s = step([bk("b1", "2028-12-01", "2028-12-03")]);
    s.jobs[0]!.status = "completed";
    expect(isJobPlanEmpty(run([bk("b1", "2028-12-01", "2028-12-09", { status: "cancelled" })], s))).toBe(true);
  });
  it("việc đã hoàn thành: dù lịch booking đổi vẫn không cập nhật, không cảnh báo, không tạo mới", () => {
    const s = step([bk("b1", "2028-12-01", "2028-12-03")]);
    s.jobs[0]!.status = "completed";
    const p = run([bk("b1", "2028-12-01", "2028-12-05")], s);
    expect(isJobPlanEmpty(p)).toBe(true);
    expect(p.warnings).toHaveLength(0);
  });
  it("người dùng đã hủy tay ⇒ không tạo lại; hệ thống tự hủy mà booking vẫn còn ⇒ tạo lại", () => {
    const s = step([bk("b1", "2028-12-01", "2028-12-03")]);
    s.jobs[0]!.status = "cancelled";
    s.jobs[0]!.cancelledByUser = true;
    expect(run([bk("b1", "2028-12-01", "2028-12-03")], s).inserts).toHaveLength(0);
    s.jobs[0]!.cancelledByUser = false;
    expect(run([bk("b1", "2028-12-01", "2028-12-03")], s).inserts).toHaveLength(1);
  });
  it("việc tạo tay (stayover/refresh tay) không bao giờ bị hệ thống hủy", () => {
    const manual: ExistingJob = { id: "m1", roomId: "r1", type: "stayover", origin: "manual", serviceDate: "2028-12-10", earliestStartAt: null, deadlineAt: null, dedupeKey: "manual:stayover:r1:2028-12-10", status: "pending_assignment", version: 1, sameDayTurnover: false, cancelledByUser: false };
    expect(isJobPlanEmpty(run([], { jobs: [manual] }))).toBe(true);
  });
});

describe("cờ bổ sung muộn (BR-14)", () => {
  it("so với giờ chốt 20:00 của ngày hôm trước", () => {
    expect(isLateAddition("2028-12-02", NOW, "20:00")).toBe(false);                                   // 10:00 ngày 1 < 20:00 ngày 1
    expect(isLateAddition("2028-12-02", new Date("2028-12-01T14:00:00Z"), "20:00")).toBe(true);       // 21:00 ngày 1
    expect(isLateAddition("2028-12-01", NOW, "20:00")).toBe(true);                                    // việc cho chính hôm nay
    expect(isLateAddition("2028-12-20", NOW, "20:00")).toBe(false);
  });
  it("gắn vào job khi sinh", () => {
    const p = run([bk("b1", "2028-11-29", "2028-12-01"), bk("b2", "2028-12-01", "2028-12-20")]);
    expect(p.inserts.find((i) => i.dedupeKey === "checkout:b1")!.isLateAddition).toBe(true);
  });
});

describe("VACANT_REFRESH (BR-04)", () => {
  const prev = bk("p", "2028-11-20", "2028-11-28");       // đã trả phòng
  it("trống ≥ 3 đêm, chưa rõ sạch ⇒ sinh việc vào ngày trước check-in, hạn là giờ check-in", () => {
    const j = run([prev, bk("n", "2028-12-10", "2028-12-12")]).inserts.find((i) => i.jobType === "vacant_refresh")!;
    expect(j).toMatchObject({ serviceDate: "2028-12-09", dedupeKey: "refresh:r1:n", sameDayTurnover: false, sourceBookingId: "n" });
    expect(j.earliestStartAt).toEqual(at("2028-12-09", "10:30"));
    expect(j.deadlineAt).toEqual(at("2028-12-10", "14:00"));
  });
  it("ngưỡng 3 đêm: đúng 3 thì sinh, 2 thì không", () => {
    const refresh = (p: GenBooking, n: GenBooking) => run([p, n]).inserts.some((i) => i.jobType === "vacant_refresh");
    expect(refresh(bk("p", "2028-11-20", "2028-11-28"), bk("n", "2028-12-01", "2028-12-02"))).toBe(true);   // 28/11 → 01/12 = 3 đêm
    expect(refresh(bk("p", "2028-11-20", "2028-11-29"), bk("n", "2028-12-01", "2028-12-02"))).toBe(false);  // 2 đêm
  });
  it("không có booking kế tiếp ⇒ không sinh việc chỉ vì phòng trống", () => {
    expect(run([prev]).inserts).toHaveLength(0);
  });
  it("đã dọn sạch SAU lần trả phòng trước ⇒ không sinh; dọn TRƯỚC lần trả phòng ⇒ vẫn sinh", () => {
    const bookings = [prev, bk("n", "2028-12-10", "2028-12-12")];
    const refresh = (last: Date) => run(bookings, { jobs: [] }, { last: cleaned(last) }).inserts.filter((i) => i.jobType === "vacant_refresh").length;
    expect(refresh(at("2028-11-29", "09:00"))).toBe(0);
    expect(refresh(at("2028-11-27", "09:00"))).toBe(1);
  });
  it("việc CHECKOUT sắp dọn thì không sinh thêm refresh", () => {
    const p = run([bk("p", "2028-12-01", "2028-12-03"), bk("n", "2028-12-10", "2028-12-12")]);
    expect(p.inserts.map((i) => i.jobType)).toEqual(["checkout", "checkout"]);
  });
  it("việc CHECKOUT bị người dùng hủy và phòng chưa sạch ⇒ refresh xuất hiện", () => {
    const bookings = [bk("p", "2028-12-01", "2028-12-03"), bk("n", "2028-12-10", "2028-12-12")];
    const s = step(bookings);
    const j = s.jobs.find((x) => x.dedupeKey === "checkout:p")!;
    j.status = "cancelled";
    j.cancelledByUser = true;
    const p = run(bookings, s);
    expect(p.inserts.some((i) => i.dedupeKey === "refresh:r1:n")).toBe(true);
  });
  it("booking đầu tiên của phòng: chưa từng dọn ⇒ sinh; đã có lịch sử dọn ⇒ không", () => {
    expect(run([bk("n", "2028-12-10", "2028-12-12")], { jobs: [] }, { last: new Map() }).inserts.some((i) => i.jobType === "vacant_refresh")).toBe(true);
    expect(run([bk("n", "2028-12-10", "2028-12-12")], { jobs: [] }, { last: cleaned(at("2028-10-01", "09:00")) }).inserts.some((i) => i.jobType === "vacant_refresh")).toBe(false);
  });
  it("check-in ngay hôm nay: ngày dọn không lùi về quá khứ", () => {
    const j = run([prev, bk("n", "2028-12-01", "2028-12-03")]).inserts.find((i) => i.jobType === "vacant_refresh")!;
    expect(j.serviceDate).toBe("2028-12-01");
  });
  it("phòng bảo trì không sinh refresh; booking chồng nhau không tạo khoảng trống", () => {
    // phòng bảo trì: chỉ có việc CHECKOUT của booking n, không có refresh (kể cả khi chưa từng dọn)
    const maint = run([bk("p", "2028-11-20", "2028-11-28", { roomId: "r2" }), bk("n", "2028-12-10", "2028-12-12", { roomId: "r2" })], { jobs: [] }, { last: new Map() });
    expect(maint.inserts.map((i) => i.jobType)).toEqual(["checkout"]);
    expect(run([bk("a", "2028-12-05", "2028-12-12"), bk("n", "2028-12-08", "2028-12-14")]).inserts.some((i) => i.jobType === "vacant_refresh")).toBe(false);
  });
  it("phòng được dọn sạch ⇒ refresh chưa giao bị hủy; booking kế tiếp bị hủy ⇒ cũng hủy", () => {
    const bookings = [prev, bk("n", "2028-12-10", "2028-12-12")];
    const s = step(bookings);
    expect(s.jobs.some((j) => j.type === "vacant_refresh")).toBe(true);
    const cleanedPlan = run(bookings, s, { last: cleaned(at("2028-11-30", "10:00")) });
    expect(cleanedPlan.cancels.some((c) => /đã sạch/.test(c.reason))).toBe(true);
    const cancelledNext = run([prev, bk("n", "2028-12-10", "2028-12-12", { status: "cancelled" })], s);
    expect(cancelledNext.cancels.some((c) => c.id === s.jobs.find((j) => j.type === "vacant_refresh")!.id)).toBe(true);
  });
  it("refresh đã sinh thì chạy lại không đổi gì", () => {
    const bookings = [prev, bk("n", "2028-12-10", "2028-12-12")];
    const s = step(bookings);
    expect(isJobPlanEmpty(run(bookings, s))).toBe(true);
  });
});

describe("kiểm chứng với lịch Airbnb thật (đã làm sạch)", () => {
  const events = parseIcal(readFileSync("tests/fixtures/airbnb-sample.sanitized.ics", "utf8")).events.filter((e) => e.kind === "booking");
  const bookings: GenBooking[] = events.map((e, i) => bk(`f${i}`, e.checkIn, e.checkOut));
  const TODAY = "2028-12-01";

  it("mỗi booking chưa kết thúc có đúng một việc CHECKOUT; số same-day turnover khớp dữ liệu", () => {
    const p = run(bookings);
    const checkouts = p.inserts.filter((i) => i.jobType === "checkout");
    const upcoming = bookings.filter((b) => b.checkOut >= TODAY);
    expect(checkouts).toHaveLength(upcoming.length);
    expect(new Set(checkouts.map((c) => c.dedupeKey)).size).toBe(checkouts.length);
    const sorted = [...bookings].sort((a, b) => (a.checkIn < b.checkIn ? -1 : 1));
    const expectedTurnovers = sorted.filter((b, i) => i > 0 && sorted[i - 1]!.checkOut === b.checkIn && sorted[i - 1]!.checkOut >= TODAY).length;
    expect(checkouts.filter((c) => c.sameDayTurnover)).toHaveLength(expectedTurnovers);
    expect(expectedTurnovers).toBeGreaterThanOrEqual(4);
    for (const c of checkouts.filter((x) => x.sameDayTurnover)) expect(c.deadlineAt).toEqual(at(c.serviceDate, "14:00"));
  });
  it("chạy lại nhiều lần ⇒ ổn định", () => {
    let s = step(bookings);
    expect(isJobPlanEmpty(run(bookings, s))).toBe(true);
    s = step(bookings, s);
    expect(isJobPlanEmpty(run(bookings, s))).toBe(true);
  });
});

describe("jobPlanToRpcPayload", () => {
  it("đúng tên khóa mà hàm apply_job_plan đọc và không gửi cảnh báo", () => {
    const p = run([bk("b1", "2028-12-01", "2028-12-03"), bk("b2", "2028-12-03", "2028-12-04")]);
    const s = apply({ jobs: [] }, p);
    const payload = jobPlanToRpcPayload({ ...run([bk("b1", "2028-12-01", "2028-12-04"), bk("b2", "2028-12-03", "2028-12-04")], s), warnings: ["bí mật"] });
    expect(Object.keys(payload).sort()).toEqual(["cancels", "inserts", "updates"]);
    expect(Object.keys(jobPlanToRpcPayload(p).inserts[0]!).sort()).toEqual(
      ["deadline_at", "dedupe_key", "earliest_start_at", "estimated_minutes", "is_late_addition", "job_type", "room_id", "same_day_turnover", "service_date", "source_booking_id"],
    );
    expect(JSON.stringify(payload)).not.toMatch(/bí mật/);
    expect(typeof jobPlanToRpcPayload(p).inserts[0]!.earliest_start_at).toBe("string");
  });
});
