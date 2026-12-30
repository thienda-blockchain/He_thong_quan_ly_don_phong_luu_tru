"use server";

import { revalidatePath } from "next/cache";
import { markCleanSchema } from "../../../domain/cleaning/schemas";
import { jobRpcErrorMessage } from "../../../domain/job-errors";
import { createClient } from "../../../lib/supabase/server";
import { requireAccess } from "../../../server/auth/session";
import { refreshJobsAfterChange } from "../../../server/cleaning/refresh";

export type ActionState = { ok?: boolean; error?: string; message?: string };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

export async function markRoomCleanAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/rooms");
  const parsed = markCleanSchema.safeParse({ roomId: str(fd, "roomId"), note: str(fd, "note") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_room_clean", { p_room_id: parsed.data.roomId, p_note: parsed.data.note, p_at: new Date().toISOString() });
  if (error) {
    console.error("[rooms] mark_room_clean thất bại:", { code: error.code });
    return { error: jobRpcErrorMessage(error) };
  }
  await refreshJobsAfterChange();
  revalidatePath("/rooms");
  revalidatePath("/jobs");
  return { ok: true, message: "Đã ghi nhận phòng sạch." };
}

/** Go-live: xác lập "sạch" cho mọi phòng đang ở trạng thái chưa rõ, sau khi quản lý xác nhận đã kiểm tra thực tế. */
export async function markUnknownRoomsCleanAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/rooms");
  if (str(fd, "confirm") !== "on") return { error: "Vui lòng tích xác nhận rằng các phòng này hiện đã sạch." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("v_room_status").select("room_id").eq("cleaning_status", "unknown").neq("operational_status", "retired");
  if (error) return { error: "Không đọc được danh sách phòng." };
  const ids = (data ?? []).map((r: { room_id: string }) => r.room_id);
  for (const id of ids) {
    const res = await supabase.rpc("mark_room_clean", { p_room_id: id, p_note: "Xác lập trạng thái sạch ban đầu (go-live)", p_at: new Date().toISOString() });
    if (res.error) return { error: `Dừng giữa chừng sau khi ghi ${ids.indexOf(id)}/${ids.length} phòng: ${jobRpcErrorMessage(res.error)}` };
  }
  await refreshJobsAfterChange();
  revalidatePath("/rooms");
  revalidatePath("/jobs");
  return { ok: true, message: `Đã xác lập ${ids.length} phòng là sạch.` };
}
