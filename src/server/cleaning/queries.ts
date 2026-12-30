import { z } from "zod";
import { createClient } from "../../lib/supabase/server";

const jobRow = z.object({
  id: z.string(), room_id: z.string(),
  job_type: z.enum(["checkout", "vacant_refresh", "stayover"]), origin: z.enum(["system", "manual"]),
  service_date: z.string(), earliest_start_at: z.string().nullable(), deadline_at: z.string().nullable(),
  source_booking_id: z.string().nullable(),
  status: z.enum(["pending_assignment", "assigned", "sent", "accepted", "rejected", "in_progress", "completed", "cancelled"]),
  estimated_minutes: z.number(), same_day_turnover: z.boolean(), is_late_addition: z.boolean(),
  special_notes: z.string().nullable(), version: z.number(),
});
export type JobRow = z.infer<typeof jobRow>;
const COLUMNS =
  "id, room_id, job_type, origin, service_date, earliest_start_at, deadline_at, source_booking_id, status, estimated_minutes, same_day_turnover, is_late_addition, special_notes, version";

export async function listJobsForDate(date: string): Promise<JobRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("cleaning_jobs").select(COLUMNS).eq("service_date", date).neq("status", "cancelled").order("deadline_at", { ascending: true, nullsFirst: false }).limit(500);
  if (error) throw new Error("Không đọc được lịch dọn.");
  return z.array(jobRow).parse(data);
}

/** Việc của các ngày trước chưa hoàn thành/chưa hủy (cần xử lý). */
export async function listOverdueJobs(today: string): Promise<JobRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("cleaning_jobs").select(COLUMNS).lt("service_date", today).not("status", "in", "(completed,cancelled)").order("service_date", { ascending: true }).limit(200);
  if (error) throw new Error("Không đọc được việc quá hạn.");
  return z.array(jobRow).parse(data);
}

const statusRow = z.object({
  room_id: z.string(), code: z.string(), label: z.string(), operational_status: z.enum(["active", "maintenance", "retired"]),
  occupancy: z.enum(["occupied", "vacant", "blocked"]),
  cleaning_status: z.enum(["clean", "dirty", "unknown", "in_progress", "occupied"]),
  last_cleaned_at: z.string().nullable(), last_checkout_at: z.string().nullable(), open_jobs: z.coerce.number(),
});
export type RoomStatusRow = z.infer<typeof statusRow>;

export async function listRoomStatus(): Promise<RoomStatusRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("v_room_status").select("room_id, code, label, operational_status, occupancy, cleaning_status, last_cleaned_at, last_checkout_at, open_jobs");
  if (error) throw new Error("Không đọc được trạng thái phòng (đã áp dụng migration chưa?).");
  return z.array(statusRow).parse(data);
}
