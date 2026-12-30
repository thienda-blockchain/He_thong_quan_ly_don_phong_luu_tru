import { NextResponse } from "next/server";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { regenerateJobs } from "../../../../server/cleaning/regenerate";
import { cronAuthorized, cronConfigured } from "../../../../server/cron/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Tính lại lịch dọn (chạy định kỳ, ví dụ trước giờ chuẩn bị lịch 18:00). Idempotent. */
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
  try {
    const r = await regenerateJobs(admin);
    return NextResponse.json({ ok: true, status: r.status, ...r.counts, warnings: r.warnings.length });
  } catch {
    return NextResponse.json({ ok: false, error: "Không tính được lịch dọn." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
