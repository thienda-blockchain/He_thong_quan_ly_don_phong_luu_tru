import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { cancelJobSchema, completeJobSchema, manualJobSchema, markCleanSchema } from "../../src/domain/cleaning/schemas";
import { jobRpcErrorMessage } from "../../src/domain/job-errors";
import { DEFAULT_SETTINGS, regenerateJobs, settingsFromRows } from "../../src/server/cleaning/regenerate";

const uuid = "5b0e9a8e-6f4c-4d7b-9a53-2f6f0e1c7a10";

describe("settingsFromRows", () => {
  it("đọc giá trị hợp lệ từ app_settings", () => {
    const s = settingsFromRows([
      { key: "standard_check_in_time", value: "15:00" }, { key: "standard_check_out_time", value: "12:00" },
      { key: "work_window", value: { start: "09:30", end: "14:30" } }, { key: "vacant_threshold_nights", value: 5 }, { key: "plan_deadline_time", value: "19:00" },
    ]);
    expect(s).toEqual({ standardCheckIn: "15:00", standardCheckOut: "12:00", staffStart: "09:30", vacantThresholdNights: 5, planDeadline: "19:00" });
  });
  it("giá trị thiếu hoặc sai ⇒ dùng mặc định đã chốt (14:00, 11:00, 10:30, 3 đêm, 20:00)", () => {
    expect(settingsFromRows([])).toEqual(DEFAULT_SETTINGS);
    const bad = settingsFromRows([{ key: "standard_check_in_time", value: "25:99" }, { key: "work_window", value: { start: 5 } }, { key: "vacant_threshold_nights", value: -1 }, { key: "plan_deadline_time", value: 20 }]);
    expect(bad).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual({ standardCheckIn: "14:00", standardCheckOut: "11:00", staffStart: "10:30", vacantThresholdNights: 3, planDeadline: "20:00" });
  });
});

function fakeClient(tables: Record<string, unknown[]>, rpcResult: { error: { code: string } | null }, calls: { name: string; args: unknown }[], readError?: string) {
  const builder = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "gte", "lte", "eq", "order", "limit"]) b[m] = () => b;
    b.then = (res: (v: unknown) => unknown) => res(readError === table ? { data: null, error: { code: "X" } } : { data: tables[table] ?? [], error: null });
    return b;
  };
  return { from: (t: string) => builder(t), rpc: async (name: string, args: unknown) => (calls.push({ name, args }), rpcResult) } as unknown as SupabaseClient;
}
const NOW = new Date("2028-12-01T03:00:00Z");
const base = {
  rooms: [{ id: "r1", operational_status: "active", default_clean_minutes: 45 }],
  bookings: [{ id: "b1", room_id: "r1", status: "confirmed", check_in: "2028-12-01", check_out: "2028-12-03", check_in_time: null, check_out_time: "11:00:00", actual_checkout_at: null, late_checkout_until: null }],
  cleaning_jobs: [], room_cleaning_log: [{ room_id: "r1", cleaned_at: "2028-11-01T02:00:00+00:00" }], app_settings: [],
};

describe("regenerateJobs (đọc dữ liệu → kế hoạch → áp dụng)", () => {
  it("có việc mới: gọi apply_job_plan với đúng dữ liệu (giờ HH:mm:ss của database được chuẩn hóa)", async () => {
    const calls: { name: string; args: unknown }[] = [];
    const r = await regenerateJobs(fakeClient(base, { error: null }, calls), NOW);
    expect(r).toMatchObject({ status: "ok", counts: { inserts: 1, updates: 0, cancels: 0 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.name).toBe("apply_job_plan");
    const plan = (calls[0]!.args as { p_plan: { inserts: { dedupe_key: string; service_date: string; earliest_start_at: string }[] } }).p_plan;
    expect(plan.inserts[0]).toMatchObject({ dedupe_key: "checkout:b1", service_date: "2028-12-03", earliest_start_at: "2028-12-03T04:00:00.000Z" });
  });
  it("không có thay đổi ⇒ không gọi database ghi", async () => {
    const calls: { name: string; args: unknown }[] = [];
    const r = await regenerateJobs(fakeClient({ ...base, bookings: [] }, { error: null }, calls), NOW);
    expect(r.counts).toEqual({ inserts: 0, updates: 0, cancels: 0 });
    expect(calls).toHaveLength(0);
  });
  it("xung đột phiên bản ⇒ trả conflict (không ném lỗi); lỗi khác ⇒ ném lỗi chung không lộ chi tiết", async () => {
    expect((await regenerateJobs(fakeClient(base, { error: { code: "HK412" } }, []), NOW)).status).toBe("conflict");
    await expect(regenerateJobs(fakeClient(base, { error: { code: "XX000" } }, []), NOW)).rejects.toThrow(/Không áp dụng được/);
  });
  it("không đọc được dữ liệu ⇒ ném lỗi và không ghi gì", async () => {
    const calls: { name: string; args: unknown }[] = [];
    await expect(regenerateJobs(fakeClient(base, { error: null }, calls, "bookings"), NOW)).rejects.toThrow(/Không đọc được/);
    expect(calls).toHaveLength(0);
  });
});

describe("schema và thông báo lỗi việc dọn", () => {
  it("manualJobSchema", () => {
    const ok = { roomId: uuid, jobType: "stayover", serviceDate: "2028-12-05", notes: " cần cũi ", minutes: "30" };
    expect(manualJobSchema.parse(ok)).toMatchObject({ notes: "cần cũi", minutes: 30 });
    expect(manualJobSchema.parse({ ...ok, minutes: "", notes: "" })).toMatchObject({ minutes: null, notes: null });
    for (const bad of [{ jobType: "checkout" }, { serviceDate: "2028-02-31" }, { minutes: "2" }, { minutes: "abc" }, { roomId: "x" }]) {
      expect(manualJobSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
  });
  it("hủy bắt buộc lý do; hoàn thành và đánh dấu sạch kiểm tra dữ liệu", () => {
    expect(cancelJobSchema.safeParse({ id: uuid, expectedVersion: "1", reason: "ab" }).success).toBe(false);
    expect(cancelJobSchema.safeParse({ id: uuid, expectedVersion: "1", reason: "Khách hủy" }).success).toBe(true);
    expect(completeJobSchema.parse({ id: uuid, expectedVersion: "2", note: "" }).note).toBeNull();
    expect(markCleanSchema.safeParse({ roomId: "khong-phai-uuid", note: "" }).success).toBe(false);
  });
  it("jobRpcErrorMessage", () => {
    expect(jobRpcErrorMessage({ code: "HK409", message: "Đã có việc dọn cùng loại cho phòng này vào ngày đó." })).toMatch(/Đã có việc dọn/);
    expect(jobRpcErrorMessage({ code: "HK412" })).toMatch(/tải lại/);
    expect(jobRpcErrorMessage({ code: "HK403" })).toMatch(/không có quyền/);
    const leak = jobRpcErrorMessage({ code: "XX000", message: 'relation "cleaning_jobs" secret' });
    expect(leak).not.toMatch(/relation|secret/);
  });
});
