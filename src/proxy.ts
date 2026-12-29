import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "./lib/supabase/proxy";

const PUBLIC_PATHS = new Set(["/login"]);

function redirectWithCookies(request: NextRequest, to: string, from: NextResponse) {
  const res = NextResponse.redirect(new URL(to, request.url));
  from.cookies.getAll().forEach((c) => res.cookies.set(c));
  return res;
}

// Chỉ là kiểm tra lạc quan. Quyền thật được kiểm tra ở server (requireAccess) và ở RLS.
export async function proxy(request: NextRequest) {
  const { response, isAuthenticated } = await updateSession(request);
  const path = request.nextUrl.pathname;
  // Route cron tự xác thực bằng CRON_SECRET (không dùng phiên đăng nhập).
  if (path.startsWith("/api/cron/")) return NextResponse.next();
  if (!isAuthenticated && !PUBLIC_PATHS.has(path)) return redirectWithCookies(request, "/login", response);
  if (isAuthenticated && path === "/login") return redirectWithCookies(request, "/", response);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
