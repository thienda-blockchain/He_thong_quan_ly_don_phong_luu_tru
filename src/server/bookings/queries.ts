import { z } from "zod";
import { createClient } from "../../lib/supabase/server";
import type { RoomOption } from "../../domain/rooms";

export const bookingRow = z.object({
  id: z.string(),
  room_id: z.string(),
  source: z.enum(["airbnb", "direct", "phone"]),
  status: z.enum(["confirmed", "checked_in", "checked_out", "cancelled", "no_show"]),
  check_in: z.string(),
  check_out: z.string(),
  check_in_time: z.string().nullable(),
  check_out_time: z.string().nullable(),
  actual_checkout_at: z.string().nullable(),
  late_checkout_until: z.string().nullable(),
  guest_name: z.string().nullable(),
  guest_count: z.number().nullable(),
  notes: z.string().nullable(),
  cancel_reason: z.string().nullable(),
  conflict_override_reason: z.string().nullable(),
  external_ref: z.string().nullable(),
  missing_count: z.number(),
  version: z.number(),
});
export type BookingRow = z.infer<typeof bookingRow>;

const COLUMNS =
  "id, room_id, source, status, check_in, check_out, check_in_time, check_out_time, actual_checkout_at, late_checkout_until, guest_name, guest_count, notes, cancel_reason, conflict_override_reason, external_ref, missing_count, version";

const buildingEmbed = z.object({ code: z.string(), name: z.string(), sort_order: z.number() });
const roomRow = z.object({
  id: z.string(),
  code: z.string(),
  label: z.string(),
  operational_status: z.enum(["active", "maintenance", "retired"]),
  buildings: z.union([buildingEmbed, z.array(buildingEmbed)]),
});

export async function listRooms(): Promise<RoomOption[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rooms")
    .select("id, code, label, operational_status, buildings(code, name, sort_order)");
  if (error) throw new Error("Không đọc được danh sách phòng.");
  return z.array(roomRow).parse(data).flatMap((r) => {
    const b = Array.isArray(r.buildings) ? r.buildings[0] : r.buildings;
    if (!b) return [];
    return [{ id: r.id, code: r.code, label: r.label, status: r.operational_status, buildingName: b.name, buildingOrder: b.sort_order }];
  });
}

export async function listBookings(opts: {
  from: string;
  to: string;
  status?: string | undefined;
  roomId?: string | undefined;
}): Promise<BookingRow[]> {
  const supabase = await createClient();
  let q = supabase
    .from("bookings")
    .select(COLUMNS)
    .lte("check_in", opts.to)
    .gte("check_out", opts.from)
    .order("check_in", { ascending: true })
    .limit(500);
  if (opts.status) q = q.eq("status", opts.status);
  if (opts.roomId) q = q.eq("room_id", opts.roomId);
  const { data, error } = await q;
  if (error) throw new Error("Không đọc được danh sách booking.");
  return z.array(bookingRow).parse(data);
}

export async function getBooking(id: string): Promise<BookingRow | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("bookings").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error("Không đọc được booking.");
  return data ? bookingRow.parse(data) : null;
}

export interface BlockRow {
  roomId: string;
  startDate: string;
  endDate: string;
}

/** Khoảng chủ nhà chặn lịch trên Airbnb. Lỗi (vd chưa áp dụng migration) thì coi như không có để không làm hỏng trang. */
export async function listBlocks(from: string, to: string): Promise<BlockRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("room_blocks").select("room_id, start_date, end_date").lte("start_date", to).gte("end_date", from).limit(2000);
  if (error || !data) return [];
  const parsed = z.array(z.object({ room_id: z.string(), start_date: z.string(), end_date: z.string() })).safeParse(data);
  return parsed.success ? parsed.data.map((r) => ({ roomId: r.room_id, startDate: r.start_date, endDate: r.end_date })) : [];
}
