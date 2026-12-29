import { z } from "zod";
import { feedHealth, type FeedHealth } from "../../../domain/ical/health";
import { groupRoomsByBuilding } from "../../../domain/rooms";
import { createClient } from "../../../lib/supabase/server";
import { requireAccess } from "../../../server/auth/session";
import { listRooms } from "../../../server/bookings/queries";
import { ActionForm } from "../../../components/booking/action-form";
import { saveFeedAction, setFeedActiveAction, syncNowAction } from "./actions";

const feedRow = z.object({
  id: z.string(),
  room_id: z.string(),
  is_active: z.boolean(),
  last_attempt_at: z.string().nullable(),
  last_success_at: z.string().nullable(),
  consecutive_failures: z.number(),
  last_error: z.string().nullable(),
});

const fmt = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "—";

const HEALTH: Record<FeedHealth, { label: string; cls: string }> = {
  ok: { label: "✔ Đang đồng bộ", cls: "bg-green-100 text-green-800" },
  stale: { label: "⚠ Dữ liệu có thể cũ", cls: "bg-amber-100 text-amber-900" },
  failing: { label: "✕ Đang lỗi", cls: "bg-red-100 text-red-800" },
  never: { label: "… Chưa đồng bộ lần nào", cls: "bg-slate-200 text-slate-700" },
  inactive: { label: "⊘ Đã tắt", cls: "bg-slate-200 text-slate-700" },
};

export default async function FeedsPage() {
  await requireAccess("/feeds");
  const supabase = await createClient();
  const [rooms, feedsRes] = await Promise.all([
    listRooms(),
    supabase.from("ical_feeds").select("id, room_id, is_active, last_attempt_at, last_success_at, consecutive_failures, last_error"),
  ]);
  if (feedsRes.error) throw new Error("Không đọc được cấu hình đồng bộ (đã áp dụng migration chưa?).");
  const feeds = new Map(z.array(feedRow).parse(feedsRes.data).map((f) => [f.room_id, f]));
  const now = new Date();
  const groups = groupRoomsByBuilding(rooms.filter((r) => r.status !== "retired"));
  const configured = feeds.size;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Đồng bộ Airbnb</h1>
        <p className="mt-1 text-sm text-slate-600">
          Mỗi phòng một liên kết iCal xuất từ Airbnb (Lịch → Availability → Connect calendars → Export calendar). Đã cấu hình {configured}/{rooms.filter((r) => r.status !== "retired").length} phòng.
          Liên kết là <strong>bí mật</strong>: sau khi lưu sẽ không hiển thị lại. Hệ thống tự đồng bộ định kỳ; booking Airbnb chỉ đọc trên giao diện.
        </p>
      </div>

      {groups.map((g) => (
        <section key={g.buildingName}>
          <h2 className="mb-2 text-lg font-semibold">{g.buildingName}</h2>
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {g.rooms.map((r) => {
              const f = feeds.get(r.id);
              const health = f ? feedHealth({ isActive: f.is_active, lastSuccessAt: f.last_success_at, consecutiveFailures: f.consecutive_failures }, now) : null;
              return (
                <li key={r.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="w-24 font-semibold">{r.label.split("·").pop()?.trim()}</span>
                    {health ? (
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${HEALTH[health].cls}`}>{HEALTH[health].label}</span>
                    ) : (
                      <span className="rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-xs text-slate-600">Chưa cấu hình</span>
                    )}
                    {f && <span className="text-sm text-slate-600">Thành công gần nhất: {fmt(f.last_success_at)}</span>}
                  </div>
                  {f && f.last_error && f.consecutive_failures > 0 && (
                    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                      Lỗi {f.consecutive_failures} lần liên tiếp (lần gần nhất {fmt(f.last_attempt_at)}): {f.last_error}. Dữ liệu cũ được giữ nguyên.
                    </p>
                  )}
                  <details className="text-sm">
                    <summary className="cursor-pointer py-2 font-medium">{f ? "Đổi liên kết / đồng bộ ngay" : "Cấu hình liên kết"}</summary>
                    <div className="grid gap-4 pt-2 sm:grid-cols-2">
                      <ActionForm action={saveFeedAction} submitLabel={f ? "Lưu liên kết mới và đồng bộ" : "Lưu và đồng bộ"}>
                        <input type="hidden" name="roomId" value={r.id} />
                        <label className="block">
                          <span className="mb-1 block font-medium">Liên kết iCal của Airbnb</span>
                          <input name="url" type="password" autoComplete="off" required minLength={10} maxLength={2000} placeholder="https://www.airbnb.com/calendar/ical/…" className="h-11 w-full rounded-lg border border-slate-300 px-3" />
                        </label>
                      </ActionForm>
                      {f && (
                        <div className="space-y-4">
                          <ActionForm action={syncNowAction} submitLabel="Đồng bộ ngay">
                            <input type="hidden" name="feedId" value={f.id} />
                          </ActionForm>
                          <ActionForm action={setFeedActiveAction} submitLabel={f.is_active ? "Tắt đồng bộ" : "Bật lại đồng bộ"} tone={f.is_active ? "danger" : "default"}>
                            <input type="hidden" name="roomId" value={r.id} />
                            <input type="hidden" name="active" value={String(!f.is_active)} />
                          </ActionForm>
                        </div>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
