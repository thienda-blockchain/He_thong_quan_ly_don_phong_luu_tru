import Link from "next/link";
import { feedHealth, needsAttention } from "../../domain/ical/health";
import { createClient } from "../../lib/supabase/server";

/** Banner cảnh báo khi dữ liệu Airbnb có thể cũ. Không bao giờ làm hỏng trang nếu truy vấn lỗi. */
export async function SyncHealthBanner({ isAdmin }: { isAdmin: boolean }) {
  let attention = 0;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("ical_feeds").select("is_active, last_success_at, consecutive_failures");
    if (error || !data) return null;
    const now = new Date();
    attention = data.filter((f) =>
      needsAttention(feedHealth({ isActive: Boolean(f.is_active), lastSuccessAt: (f.last_success_at as string | null) ?? null, consecutiveFailures: Number(f.consecutive_failures ?? 0) }, now)),
    ).length;
  } catch {
    return null;
  }
  if (attention === 0) return null;
  return (
    <p role="alert" className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
      ⚠ Dữ liệu Airbnb của {attention} phòng có thể đã cũ hoặc đang lỗi đồng bộ: booking mới trên Airbnb có thể chưa hiện ở đây.{" "}
      {isAdmin ? (
        <Link href="/feeds" className="font-semibold underline">
          Xem chi tiết
        </Link>
      ) : (
        "Hãy báo quản trị viên."
      )}
    </p>
  );
}
