"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { bookingRpcErrorMessage } from "../../../domain/booking-errors";
import { createAdminClient } from "../../../lib/supabase/admin";
import { createClient } from "../../../lib/supabase/server";
import { requireAccess } from "../../../server/auth/session";
import { fetchFeed } from "../../../server/ical/fetch-feed";
import { createSupabaseSyncStore } from "../../../server/ical/supabase-store";
import { syncFeed, type SyncOutcome } from "../../../server/ical/sync";
import { refreshJobsAfterChange } from "../../../server/cleaning/refresh";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

async function runSync(feedId: string): Promise<SyncOutcome> {
  const admin = createAdminClient();
  return syncFeed({ store: createSupabaseSyncStore(admin), fetcher: (u) => fetchFeed(u) }, feedId);
}

function describeOutcome(o: SyncOutcome): ActionState {
  if (o.status === "ok") {
    const c = o.counts ?? {};
    const parts = [
      `thêm ${c.inserts ?? 0}`, `cập nhật ${c.updates ?? 0}`, `đánh dấu vắng ${c.marked_missing ?? 0}`, `hủy ${c.cancelled ?? 0}`, `khoảng chặn đổi ${c.block_changes ?? 0}`,
    ];
    const warn = o.warnings && o.warnings.length > 0 ? ` Lưu ý: ${o.warnings.join(" ")}` : "";
    return { ok: true, message: `Đồng bộ xong (${parts.join(", ")}).${warn}` };
  }
  return { error: `Đồng bộ chưa được: ${o.message}` };
}

export async function saveFeedAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/feeds");
  const parsed = z
    .object({ roomId: z.uuid({ error: "Phòng không hợp lệ." }), url: z.string().trim().min(10, { error: "Vui lòng dán liên kết iCal của Airbnb." }).max(2000, { error: "Liên kết quá dài." }) })
    .safeParse({ roomId: str(fd, "roomId"), url: str(fd, "url") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_ical_feed", { p_room_id: parsed.data.roomId, p_url: parsed.data.url });
  if (error) {
    console.error("[feeds] save_ical_feed thất bại:", { code: error.code });
    return { error: bookingRpcErrorMessage(error) };
  }
  revalidatePath("/feeds");
  try {
    const outcome = await runSync(String(data));
    if (outcome.status === "ok") await refreshJobsAfterChange();
    revalidatePath("/bookings");
    const r = describeOutcome(outcome);
    return r.ok ? { ok: true, message: `Đã lưu liên kết. ${r.message}` } : { error: `Đã lưu liên kết. ${r.error}` };
  } catch {
    return { error: "Đã lưu liên kết, nhưng chưa đồng bộ được vì máy chủ thiếu SUPABASE_SERVICE_ROLE_KEY." };
  }
}

export async function syncNowAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/feeds");
  const id = z.uuid().safeParse(str(fd, "feedId"));
  if (!id.success) return { error: "Liên kết không hợp lệ." };
  try {
    const outcome = await runSync(id.data);
    if (outcome.status === "ok") await refreshJobsAfterChange();
    revalidatePath("/feeds");
    revalidatePath("/bookings");
    return describeOutcome(outcome);
  } catch {
    return { error: "Máy chủ chưa cấu hình khóa quản trị (SUPABASE_SERVICE_ROLE_KEY)." };
  }
}

export async function setFeedActiveAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess("/feeds");
  const roomId = z.uuid().safeParse(str(fd, "roomId"));
  if (!roomId.success) return { error: "Phòng không hợp lệ." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_ical_feed_active", { p_room_id: roomId.data, p_active: str(fd, "active") === "true" });
  if (error) return { error: bookingRpcErrorMessage(error) };
  revalidatePath("/feeds");
  return { ok: true, message: str(fd, "active") === "true" ? "Đã bật đồng bộ." : "Đã tắt đồng bộ." };
}
