import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { fetchFeed } from "../../../../server/ical/fetch-feed";
import { createSupabaseSyncStore } from "../../../../server/ical/supabase-store";
import { syncAll } from "../../../../server/ical/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 24) return false;
  const given = request.headers.get("authorization") ?? "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b);
}

async function handle(request: Request) {
  if (!process.env.CRON_SECRET || process.env.CRON_SECRET.length < 24) {
    return NextResponse.json({ ok: false, error: "CRON_SECRET chưa được cấu hình (cần ≥ 24 ký tự)." }, { status: 503 });
  }
  if (!authorized(request)) return NextResponse.json({ ok: false }, { status: 401 });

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
  const failed = results.filter((r) => r.status === "error" || r.status === "rejected").length;
  return NextResponse.json({
    ok: true,
    total: results.length,
    succeeded: results.filter((r) => r.status === "ok").length,
    failed,
    // Không trả đường dẫn hay chi tiết nhạy cảm
    results: results.map((r) => ({ feedId: r.feedId, status: r.status, message: r.message })),
  });
}

export const GET = handle;
export const POST = handle;
