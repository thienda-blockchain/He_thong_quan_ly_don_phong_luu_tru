"use server";

import { revalidatePath } from "next/cache";
import { cancelJobSchema, completeJobSchema, manualJobSchema } from "../../../domain/cleaning/schemas";
import { jobRpcErrorMessage } from "../../../domain/job-errors";
import { createClient } from "../../../lib/supabase/server";
import { requireAccess } from "../../../server/auth/session";
import { regenerateJobs } from "../../../server/cleaning/regenerate";
import { refreshJobsAfterChange } from "../../../server/cleaning/refresh";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Dữ liệu không hợp lệ.";

async function finish(message: string): Promise<ActionState> {
  await refreshJobsAfterChange();
  revalidatePath("/jobs");
  revalidatePath("/rooms");
  return { ok: true, message };
}

export async function createManualJobAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/jobs");
  const parsed = manualJobSchema.safeParse({ roomId: str(fd, "roomId"), jobType: str(fd, "jobType"), serviceDate: str(fd, "serviceDate"), notes: str(fd, "notes"), minutes: str(fd, "minutes") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_manual_job", { p_room_id: v.roomId, p_type: v.jobType, p_service_date: v.serviceDate, p_notes: v.notes, p_estimated_minutes: v.minutes });
  if (error) {
    console.error("[jobs] create_manual_job thất bại:", { code: error.code });
    return { error: jobRpcErrorMessage(error) };
  }
  return finish("Đã tạo việc dọn.");
}

export async function cancelJobAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/jobs");
  const parsed = cancelJobSchema.safeParse({ id: str(fd, "id"), expectedVersion: str(fd, "expectedVersion"), reason: str(fd, "reason") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_job", { p_id: parsed.data.id, p_expected_version: parsed.data.expectedVersion, p_reason: parsed.data.reason });
  if (error) {
    console.error("[jobs] cancel_job thất bại:", { code: error.code });
    return { error: jobRpcErrorMessage(error) };
  }
  return finish("Đã hủy việc dọn.");
}

export async function completeJobAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/jobs");
  const parsed = completeJobSchema.safeParse({ id: str(fd, "id"), expectedVersion: str(fd, "expectedVersion"), note: str(fd, "note") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_job", { p_id: parsed.data.id, p_expected_version: parsed.data.expectedVersion, p_cleaned_at: new Date().toISOString(), p_note: parsed.data.note });
  if (error) {
    console.error("[jobs] complete_job thất bại:", { code: error.code });
    return { error: jobRpcErrorMessage(error) };
  }
  return finish("Đã ghi nhận hoàn thành. Phòng được tính là đã sạch.");
}

export async function regenerateAction(): Promise<ActionState> {
  await requireAccess("/jobs");
  try {
    const r = await regenerateJobs(await createClient());
    revalidatePath("/jobs");
    revalidatePath("/rooms");
    if (r.status === "conflict") return { error: "Dữ liệu vừa thay đổi trong lúc tính lịch. Hãy bấm lại." };
    const { inserts, updates, cancels } = r.counts;
    const warn = r.warnings.length > 0 ? ` Lưu ý: ${r.warnings.join(" ")}` : "";
    return { ok: true, message: `Đã tính lại lịch dọn (thêm ${inserts}, cập nhật ${updates}, hủy ${cancels}).${warn}` };
  } catch {
    return { error: "Không tính được lịch dọn. Vui lòng thử lại." };
  }
}
