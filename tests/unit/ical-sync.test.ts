import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { feedHealth, needsAttention } from "../../src/domain/ical/health";
import type { ExistingBlock, ExistingBooking, SyncPlan } from "../../src/domain/ical/reconcile";
import { assertAllowedFeedUrl, fetchFeed, FeedFetchError, type FetchLike } from "../../src/server/ical/fetch-feed";
import { SyncConflictError, syncFeed, type SyncStore } from "../../src/server/ical/sync";

const ICS = readFileSync("tests/fixtures/airbnb-sample.sanitized.ics", "utf8");
const URL_OK = "https://www.airbnb.com/calendar/ical/1.ics?s=TOKEN";
const NOW = new Date("2028-11-27T03:00:00Z"); // 10:00 giờ VN, 27/11/2028

const res = (status: number, body = "", headers: Record<string, string> = {}) => new Response(body, { status, headers });

describe("assertAllowedFeedUrl (chống SSRF)", () => {
  it("chấp nhận tên miền Airbnb", () => {
    for (const u of [URL_OK, "https://airbnb.com/calendar/ical/1.ics", "https://www.airbnb.com.vn/calendar/ical/1.ics", "https://www.airbnb.co.uk/calendar/ical/1.ics"]) {
      expect(() => assertAllowedFeedUrl(u)).not.toThrow();
    }
  });
  it("từ chối http, tên miền khác, giả mạo tên miền, tài khoản/cổng, địa chỉ nội bộ", () => {
    for (const u of [
      "http://www.airbnb.com/calendar/ical/1.ics", "https://evil.com/calendar/ical/1.ics",
      "https://airbnb.com.evil.com/calendar/ical/1.ics", "https://evilairbnb.com/calendar/ical/1.ics",
      "https://airbnb.com@evil.com/calendar/ical/1.ics", "https://www.airbnb.com:8443/calendar/ical/1.ics",
      "https://169.254.169.254/latest/meta-data", "https://localhost/calendar/ical/1.ics", "khong-phai-url", "file:///etc/passwd",
    ]) {
      expect(() => assertAllowedFeedUrl(u), u).toThrow(FeedFetchError);
    }
  });
});

describe("fetchFeed", () => {
  it("tải thành công", async () => {
    const f: FetchLike = async () => res(200, "BEGIN:VCALENDAR");
    expect(await fetchFeed(URL_OK, { fetchImpl: f })).toEqual({ status: 200, text: "BEGIN:VCALENDAR" });
  });
  it("lỗi HTTP không phải 200 ⇒ FeedFetchError kèm mã", async () => {
    const f: FetchLike = async () => res(503);
    await expect(fetchFeed(URL_OK, { fetchImpl: f })).rejects.toMatchObject({ kind: "http", httpStatus: 503 });
  });
  it("theo chuyển hướng nhưng kiểm tra lại tên miền từng bước", async () => {
    const ok: FetchLike = async (u) => (u.includes("moved") ? res(200, "ok") : res(302, "", { location: "https://www.airbnb.com/moved.ics" }));
    expect((await fetchFeed(URL_OK, { fetchImpl: ok })).text).toBe("ok");
    const evil: FetchLike = async () => res(302, "", { location: "https://evil.com/steal" });
    await expect(fetchFeed(URL_OK, { fetchImpl: evil })).rejects.toMatchObject({ kind: "blocked" });
    const loop: FetchLike = async () => res(302, "", { location: URL_OK });
    await expect(fetchFeed(URL_OK, { fetchImpl: loop })).rejects.toBeInstanceOf(FeedFetchError);
  });
  it("giới hạn dung lượng", async () => {
    const f: FetchLike = async () => res(200, "x".repeat(5000));
    await expect(fetchFeed(URL_OK, { fetchImpl: f, maxBytes: 1000 })).rejects.toMatchObject({ kind: "too_large" });
  });
  it("hết thời gian chờ và lỗi mạng", async () => {
    const hang: FetchLike = (_u, init) => new Promise((_r, rej) => init.signal!.addEventListener("abort", () => rej(new Error("aborted"))));
    await expect(fetchFeed(URL_OK, { fetchImpl: hang, timeoutMs: 20 })).rejects.toMatchObject({ kind: "timeout" });
    const down: FetchLike = async () => {
      throw new Error("ECONNREFUSED");
    };
    await expect(fetchFeed(URL_OK, { fetchImpl: down })).rejects.toMatchObject({ kind: "network" });
  });
  it("thông báo lỗi không chứa đường dẫn bí mật", async () => {
    const f: FetchLike = async () => res(500);
    const err = await fetchFeed(URL_OK, { fetchImpl: f }).catch((e: Error) => e);
    expect((err as Error).message).not.toMatch(/TOKEN|airbnb\.com/);
  });
});

function fakeStore(over: Partial<SyncStore> = {}, existing: { bookings: ExistingBooking[]; blocks: ExistingBlock[] } = { bookings: [], blocks: [] }) {
  const calls = { applied: [] as SyncPlan[], failures: [] as { status: string; http: number | null; message: string }[] };
  const store: SyncStore = {
    getFeed: async (id) => ({ id, roomId: "room-1", isActive: true }),
    getFeedUrl: async () => URL_OK,
    loadExisting: async () => existing,
    applyPlan: async (_id, plan) => {
      calls.applied.push(plan);
      return { inserts: plan.bookingInserts.length };
    },
    recordFailure: async (_id, status, http, message) => {
      calls.failures.push({ status, http, message });
    },
    ...over,
  };
  return { store, calls };
}
const okFetch = async () => ({ status: 200, text: ICS });

describe("syncFeed", () => {
  it("thành công: áp dụng kế hoạch, không ghi lỗi", async () => {
    const { store, calls } = fakeStore();
    const out = await syncFeed({ store, fetcher: okFetch, now: NOW }, "f1");
    expect(out.status).toBe("ok");
    expect(calls.applied).toHaveLength(1);
    expect(calls.applied[0]!.bookingInserts).toHaveLength(20);
    expect(calls.failures).toHaveLength(0);
  });
  it("tải lỗi: ghi nhận lỗi, KHÔNG áp dụng gì (giữ nguyên dữ liệu cũ)", async () => {
    const { store, calls } = fakeStore();
    const out = await syncFeed({ store, fetcher: async () => { throw new FeedFetchError("Airbnb trả lỗi HTTP 503.", "http", 503); }, now: NOW }, "f1");
    expect(out).toMatchObject({ status: "error" });
    expect(calls.applied).toHaveLength(0);
    expect(calls.failures[0]).toMatchObject({ status: "error", http: 503 });
  });
  it("nội dung không phải iCal: bị từ chối, không áp dụng", async () => {
    const { store, calls } = fakeStore();
    const out = await syncFeed({ store, fetcher: async () => ({ status: 200, text: "<html>Đăng nhập</html>" }), now: NOW }, "f1");
    expect(out.status).toBe("rejected");
    expect(calls.applied).toHaveLength(0);
    expect(calls.failures[0]!.status).toBe("rejected");
  });
  it("lịch rỗng trong khi có booking sắp tới: bị từ chối, không hủy gì", async () => {
    const existing = { blocks: [], bookings: [{ id: "b1", uid: "u", reservationCode: "HMX", checkIn: "2028-12-10", checkOut: "2028-12-12", status: "confirmed" as const, version: 1, missingCount: 0, syncCancelled: false }] };
    const { store, calls } = fakeStore({}, existing);
    const out = await syncFeed({ store, fetcher: async () => ({ status: 200, text: "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n" }), now: NOW }, "f1");
    expect(out.status).toBe("rejected");
    expect(calls.applied).toHaveLength(0);
  });
  it("xung đột phiên bản khi ghi: ghi nhận lỗi tạm thời", async () => {
    const { store, calls } = fakeStore({ applyPlan: async () => { throw new SyncConflictError(); } });
    const out = await syncFeed({ store, fetcher: okFetch, now: NOW }, "f1");
    expect(out.status).toBe("error");
    expect(out.message).toMatch(/thử lại/);
    expect(calls.failures).toHaveLength(1);
  });
  it("lỗi bất ngờ không làm sập đợt đồng bộ và không lộ chi tiết", async () => {
    const { store } = fakeStore({ applyPlan: async () => { throw new Error("connection string postgres://user:pw@host"); } });
    const out = await syncFeed({ store, fetcher: okFetch, now: NOW }, "f1");
    expect(out.status).toBe("error");
    expect(out.message).not.toMatch(/postgres|pw/);
  });
  it("tắt đồng bộ hoặc thiếu đường dẫn", async () => {
    const off = fakeStore({ getFeed: async (id) => ({ id, roomId: "r", isActive: false }) });
    expect((await syncFeed({ store: off.store, fetcher: okFetch, now: NOW }, "f1")).status).toBe("skipped");
    const none = fakeStore({ getFeedUrl: async () => null });
    expect((await syncFeed({ store: none.store, fetcher: okFetch, now: NOW }, "f1")).status).toBe("error");
  });
});

describe("feedHealth", () => {
  const now = new Date("2028-11-27T10:00:00Z");
  const h = (over: Partial<{ isActive: boolean; lastSuccessAt: string | null; consecutiveFailures: number }>) =>
    feedHealth({ isActive: true, lastSuccessAt: "2028-11-27T09:30:00Z", consecutiveFailures: 0, ...over }, now);
  it("các trạng thái", () => {
    expect(h({})).toBe("ok");
    expect(h({ isActive: false })).toBe("inactive");
    expect(h({ lastSuccessAt: null })).toBe("never");
    expect(h({ lastSuccessAt: null, consecutiveFailures: 2 })).toBe("failing");
    expect(h({ consecutiveFailures: 1 })).toBe("failing");
    expect(h({ lastSuccessAt: "2028-11-27T07:00:00Z" })).toBe("stale");
  });
  it("chỉ cảnh báo khi cũ hoặc đang lỗi", () => {
    expect(needsAttention("stale")).toBe(true);
    expect(needsAttention("failing")).toBe(true);
    expect(["ok", "never", "inactive"].some((x) => needsAttention(x as never))).toBe(false);
  });
});

import { planToRpcPayload } from "../../src/domain/ical/plan-json";

describe("planToRpcPayload", () => {
  it("dùng đúng tên khóa mà hàm apply_ical_sync ở database đọc", () => {
    const p = planToRpcPayload({
      bookingInserts: [{ uid: "u", reservationCode: "HM1", checkIn: "2029-01-01", checkOut: "2029-01-02" }],
      bookingUpdates: [{ id: "i", expectedVersion: 3, uid: "u", reservationCode: null, checkIn: "2029-01-01", checkOut: "2029-01-03", reactivate: true }],
      markMissing: [{ id: "m", expectedVersion: 1 }],
      cancels: [{ id: "c", expectedVersion: 2 }],
      blockUpserts: [{ uid: "k", checkIn: "2029-02-01", checkOut: "2029-02-02" }],
      blockDeletes: ["k0"],
      warnings: ["không được gửi sang database"],
    });
    expect(Object.keys(p).sort()).toEqual(["block_deletes", "block_upserts", "cancels", "inserts", "mark_missing", "updates"]);
    expect(p.inserts[0]).toEqual({ uid: "u", reservation_code: "HM1", check_in: "2029-01-01", check_out: "2029-01-02" });
    expect(p.updates[0]).toMatchObject({ expected_version: 3, reactivate: true, reservation_code: null });
    expect(p.mark_missing[0]).toEqual({ id: "m", expected_version: 1 });
    expect(JSON.stringify(p)).not.toMatch(/warnings|không được gửi/);
  });
});
