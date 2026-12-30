import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { generateJobs, isJobPlanEmpty, jobPlanToRpcPayload, type ExistingJob, type GenBooking, type GenRoom, type GenSettings } from "../../domain/cleaning/generate";
import { addDays, toBusinessDate } from "../../domain/time";

const roomRow = z.object({ id: z.string(), operational_status: z.enum(["active", "maintenance", "retired"]), default_clean_minutes: z.number() });
const bookingRow = z.object({
  id: z.string(), room_id: z.string(),
  status: z.enum(["confirmed", "checked_in", "checked_out", "cancelled", "no_show"]),
  check_in: z.string(), check_out: z.string(), check_in_time: z.string().nullable(), check_out_time: z.string().nullable(),
  actual_checkout_at: z.string().nullable(), late_checkout_until: z.string().nullable(),
});
const jobRow = z.object({
  id: z.string(), room_id: z.string(), job_type: z.enum(["checkout", "vacant_refresh", "stayover"]), origin: z.enum(["system", "manual"]),
  service_date: z.string(), earliest_start_at: z.string().nullable(), deadline_at: z.string().nullable(), dedupe_key: z.string(),
  status: z.enum(["pending_assignment", "assigned", "sent", "accepted", "rejected", "in_progress", "completed", "cancelled"]),
  version: z.number(), same_day_turnover: z.boolean(), cancelled_by_user: z.boolean(),
});
const logRow = z.object({ room_id: z.string(), cleaned_at: z.string() });
const settingRow = z.object({ key: z.string(), value: z.unknown() });

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);
const d = (iso: string | null) => (iso ? new Date(iso) : null);

export const DEFAULT_SETTINGS: GenSettings = {
  standardCheckIn: "14:00", standardCheckOut: "11:00", staffStart: "10:30", vacantThresholdNights: 3, planDeadline: "20:00",
};

export function settingsFromRows(rows: { key: string; value: unknown }[]): GenSettings {
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const time = (k: string, def: string) => {
    const v = m.get(k);
    return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : def;
  };
  const ww = m.get("work_window");
  const start = typeof ww === "object" && ww !== null && typeof (ww as { start?: unknown }).start === "string" ? (ww as { start: string }).start : DEFAULT_SETTINGS.staffStart;
  const nights = m.get("vacant_threshold_nights");
  return {
    standardCheckIn: time("standard_check_in_time", DEFAULT_SETTINGS.standardCheckIn),
    standardCheckOut: time("standard_check_out_time", DEFAULT_SETTINGS.standardCheckOut),
    staffStart: /^([01]\d|2[0-3]):[0-5]\d$/.test(start) ? start : DEFAULT_SETTINGS.staffStart,
    vacantThresholdNights: typeof nights === "number" && nights >= 1 && nights <= 30 ? nights : DEFAULT_SETTINGS.vacantThresholdNights,
    planDeadline: time("plan_deadline_time", DEFAULT_SETTINGS.planDeadline),
  };
}

export interface RegenerateResult {
  status: "ok" | "conflict";
  counts: { inserts: number; updates: number; cancels: number };
  warnings: string[];
}

/**
 * Đọc dữ liệu, tính kế hoạch (hàm thuần generateJobs) và áp dụng bằng hàm database apply_job_plan.
 * `client` là client của quản lý (RLS) hoặc service_role (cron). Idempotent: chạy lại bao nhiêu lần cũng an toàn.
 */
export async function regenerateJobs(client: SupabaseClient, now: Date = new Date()): Promise<RegenerateResult> {
  const today = toBusinessDate(now);
  const since = addDays(today, -60);
  const [rooms, bookings, jobs, logs, settings] = await Promise.all([
    client.from("rooms").select("id, operational_status, default_clean_minutes"),
    client.from("bookings").select("id, room_id, status, check_in, check_out, check_in_time, check_out_time, actual_checkout_at, late_checkout_until").gte("check_out", since).limit(5000),
    client.from("cleaning_jobs").select("id, room_id, job_type, origin, service_date, earliest_start_at, deadline_at, dedupe_key, status, version, same_day_turnover, cancelled_by_user").gte("service_date", since).limit(5000),
    client.from("room_cleaning_log").select("room_id, cleaned_at").order("cleaned_at", { ascending: false }).limit(10000),
    client.from("app_settings").select("key, value"),
  ]);
  for (const r of [rooms, bookings, jobs, logs, settings]) if (r.error) throw new Error("Không đọc được dữ liệu để tính lịch dọn.");

  const genRooms: GenRoom[] = z.array(roomRow).parse(rooms.data).map((r) => ({ id: r.id, status: r.operational_status, defaultCleanMinutes: r.default_clean_minutes }));
  const genBookings: GenBooking[] = z.array(bookingRow).parse(bookings.data).map((b) => ({
    id: b.id, roomId: b.room_id, status: b.status, checkIn: b.check_in, checkOut: b.check_out, checkInTime: hhmm(b.check_in_time),
    checkOutTime: hhmm(b.check_out_time), actualCheckoutAt: d(b.actual_checkout_at), lateCheckoutUntil: d(b.late_checkout_until),
  }));
  const existing: ExistingJob[] = z.array(jobRow).parse(jobs.data).map((j) => ({
    id: j.id, roomId: j.room_id, type: j.job_type, origin: j.origin, serviceDate: j.service_date, earliestStartAt: d(j.earliest_start_at),
    deadlineAt: d(j.deadline_at), dedupeKey: j.dedupe_key, status: j.status, version: j.version, sameDayTurnover: j.same_day_turnover, cancelledByUser: j.cancelled_by_user,
  }));
  const last = new Map<string, Date>();
  for (const l of z.array(logRow).parse(logs.data)) if (!last.has(l.room_id)) last.set(l.room_id, new Date(l.cleaned_at)); // đã sắp giảm dần: dòng đầu là mới nhất

  const plan = generateJobs({ rooms: genRooms, bookings: genBookings, lastCleanedAt: last, existingJobs: existing, settings: settingsFromRows(z.array(settingRow).parse(settings.data)), now });
  if (isJobPlanEmpty(plan)) return { status: "ok", counts: { inserts: 0, updates: 0, cancels: 0 }, warnings: plan.warnings };

  const { error } = await client.rpc("apply_job_plan", { p_plan: jobPlanToRpcPayload(plan) });
  if (error) {
    if (error.code === "HK412") return { status: "conflict", counts: { inserts: 0, updates: 0, cancels: 0 }, warnings: plan.warnings };
    throw new Error("Không áp dụng được kế hoạch lịch dọn.");
  }
  return { status: "ok", counts: { inserts: plan.inserts.length, updates: plan.updates.length, cancels: plan.cancels.length }, warnings: plan.warnings };
}
