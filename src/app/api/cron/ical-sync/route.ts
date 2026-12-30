import { NextResponse } from "next/server";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { regenerateJobs } from "../../../../server/cleaning/regenerate";
import { cronAuthorized, cronConfigured } from "../../../../server/cron/auth";
import { fetchFeed } from "../../../../server/ical/fetch-feed";
import { createSupabaseSyncStore } from "../../../../server/ical/supabase-store";
import { syncAll } from "../../../../server/ical/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request: Request) {
  if (!cronConfigured()) {
    return NextResponse.json({ ok: false, error: "CRON_SECRET chưa được cấu hình (cần ≥ 24 ký tự)." }, { status: 503 });
  }
  if (!cronAuthorized(request)) return NextResponse.json({ ok: false }, { status: 401 });

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ ok: false, error: "Máy chủ thiếu khóa quản trị (SUPABASE_SERVICE_ROLE_KEY)." }, { status: 503 });
  }
  const { data, error } = await admin.from("ical_feeds").select("id").eq("is_active", true);
  if (error) return NextResponse.json({ ok: false, error: "Không đọc được danh sách đồng bộ." }, { status: 500 });

  const results = await syncAll(
    { store: createSupabaseSyncStore(admin), fetcher: (url) => fetchFeed(url) },
    (data ?? []).map((r: { id: string }) => r.id),
  );
  // Booking vừa đổi ⇒ tính lại lịch dọn. Lỗi ở bước này không làm hỏng kết quả đồng bộ.
  let jobs: { status: string; inserts?: number; updates?: number; cancels?: number } = { status: "skipped" };
  try {
    const r = await regenerateJobs(admin);
    jobs = { status: r.status, ...r.counts };
  } catch {
    jobs = { status: "error" };
  }
  return NextResponse.json({
    ok: true,
    total: results.length,
    succeeded: results.filter((r) => r.status === "ok").length,
    failed: results.filter((r) => r.status === "error" || r.status === "rejected").length,
    jobs,
    // Không trả đường dẫn hay chi tiết nhạy cảm
    results: results.map((r) => ({ feedId: r.feedId, status: r.status, message: r.message })),
  });
}

export const GET = handle;
export const POST = handle;
