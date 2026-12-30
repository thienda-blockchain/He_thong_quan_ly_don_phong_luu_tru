import { createHash, timingSafeEqual } from "node:crypto";

/** Xác thực lời gọi cron bằng CRON_SECRET (≥ 24 ký tự), so sánh thời gian hằng định. */
export function cronConfigured(): boolean {
  const s = process.env.CRON_SECRET;
  return Boolean(s && s.length >= 24);
}

export function cronAuthorized(request: Request): boolean {
  if (!cronConfigured()) return false;
  const given = request.headers.get("authorization") ?? "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(`Bearer ${process.env.CRON_SECRET}`).digest();
  return timingSafeEqual(a, b);
}
