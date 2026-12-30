"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { bookingRpcErrorMessage } from "../../../domain/booking-errors";
import {
  bookingActionSchema,
  cancelBookingSchema,
  createBookingSchema,
  lateCheckoutSchema,
  updateBookingSchema,
} from "../../../domain/booking-schemas";
import { businessInstant } from "../../../domain/time";
import { createClient } from "../../../lib/supabase/server";
import { requireAccess } from "../../../server/auth/session";
import { refreshJobsAfterChange } from "../../../server/cleaning/refresh";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Dữ liệu không hợp lệ.";

async function callRpc(name: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    console.error(`[booking] ${name} thất bại:`, { code: error.code });
    return { error: bookingRpcErrorMessage(error) } as const;
  }
  return { data } as const;
}

async function done(id: string, message: string): Promise<ActionState> {
  await refreshJobsAfterChange(); // lịch dọn luôn khớp với booking (BR-17, BR-18); lỗi ở đây không làm hỏng thao tác chính
  revalidatePath("/bookings");
  revalidatePath(`/bookings/${id}`);
  revalidatePath("/jobs");
  revalidatePath("/rooms");
  return { ok: true, message };
}

export async function createBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/bookings");
  const parsed = createBookingSchema.safeParse({
    roomId: str(fd, "roomId"), source: str(fd, "source"), checkIn: str(fd, "checkIn"), checkOut: str(fd, "checkOut"),
    checkInTime: str(fd, "checkInTime"), checkOutTime: str(fd, "checkOutTime"), guestName: str(fd, "guestName"),
    guestCount: str(fd, "guestCount"), notes: str(fd, "notes"), overrideReason: str(fd, "overrideReason"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const res = await callRpc("create_booking", {
    p_room_id: v.roomId, p_source: v.source, p_check_in: v.checkIn, p_check_out: v.checkOut,
    p_guest_name: v.guestName, p_guest_count: v.guestCount, p_notes: v.notes,
    p_check_in_time: v.checkInTime, p_check_out_time: v.checkOutTime, p_override_reason: v.overrideReason,
  });
  if ("error" in res) return { error: res.error };
  const id = (res.data as { id?: string } | null)?.id;
  await refreshJobsAfterChange();
  revalidatePath("/bookings");
  revalidatePath("/jobs");
  redirect(id ? `/bookings/${id}` : "/bookings");
}

export async function updateBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/bookings");
  const parsed = updateBookingSchema.safeParse({
    id: str(fd, "id"), expectedVersion: str(fd, "expectedVersion"), roomId: str(fd, "roomId"),
    checkIn: str(fd, "checkIn"), checkOut: str(fd, "checkOut"), checkInTime: str(fd, "checkInTime"),
    checkOutTime: str(fd, "checkOutTime"), guestName: str(fd, "guestName"), guestCount: str(fd, "guestCount"),
    notes: str(fd, "notes"), overrideReason: str(fd, "overrideReason"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const res = await callRpc("update_booking", {
    p_id: v.id, p_expected_version: v.expectedVersion, p_room_id: v.roomId, p_check_in: v.checkIn,
    p_check_out: v.checkOut, p_guest_name: v.guestName, p_guest_count: v.guestCount, p_notes: v.notes,
    p_check_in_time: v.checkInTime, p_check_out_time: v.checkOutTime, p_override_reason: v.overrideReason,
  });
  if ("error" in res) return { error: res.error };
  return await done(v.id, "Đã lưu thay đổi.");
}

export async function cancelBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/bookings");
  const parsed = cancelBookingSchema.safeParse({ id: str(fd, "id"), expectedVersion: str(fd, "expectedVersion"), reason: str(fd, "reason") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const res = await callRpc("cancel_booking", { p_id: v.id, p_expected_version: v.expectedVersion, p_reason: v.reason });
  if ("error" in res) return { error: res.error };
  return await done(v.id, "Đã hủy booking.");
}

export async function checkInAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/bookings");
  const parsed = bookingActionSchema.safeParse({ id: str(fd, "id"), expectedVersion: str(fd, "expectedVersion") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const res = await callRpc("mark_booking_checked_in", { p_id: v.id, p_expected_version: v.expectedVersion });
  if ("error" in res) return { error: res.error };
  return await done(v.id, "Đã đánh dấu khách nhận phòng.");
}

/** "Khách đã trả phòng": lưu giờ thực (giờ hiện tại) để job dọn biết có thể bắt đầu. */
export async function checkOutAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/bookings");
  const parsed = bookingActionSchema.safeParse({ id: str(fd, "id"), expectedVersion: str(fd, "expectedVersion") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const res = await callRpc("mark_booking_checked_out", {
    p_id: v.id, p_expected_version: v.expectedVersion, p_at: new Date().toISOString(),
  });
  if ("error" in res) return { error: res.error };
  return await done(v.id, "Đã ghi nhận khách trả phòng.");
}

export async function lateCheckoutAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/bookings");
  const parsed = lateCheckoutSchema.safeParse({
    id: str(fd, "id"), expectedVersion: str(fd, "expectedVersion"), checkOutDate: str(fd, "checkOutDate"), time: str(fd, "time"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const until = v.time ? businessInstant(v.checkOutDate, v.time).toISOString() : null;
  const res = await callRpc("set_late_checkout", { p_id: v.id, p_expected_version: v.expectedVersion, p_until: until });
  if ("error" in res) return { error: res.error };
  return await done(v.id, until ? `Đã cho trả muộn đến ${v.time}.` : "Đã xóa giờ trả muộn.");
}
