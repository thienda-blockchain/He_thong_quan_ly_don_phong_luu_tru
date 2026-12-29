export type FeedHealth = "inactive" | "never" | "ok" | "stale" | "failing";

export interface FeedStatusInput {
  isActive: boolean;
  lastSuccessAt: string | null;
  consecutiveFailures: number;
}

/** Quá thời hạn này không có lần đồng bộ thành công nào ⇒ dữ liệu Airbnb có thể đã cũ. */
export const STALE_AFTER_MINUTES = 120;

export function feedHealth(f: FeedStatusInput, now: Date): FeedHealth {
  if (!f.isActive) return "inactive";
  if (!f.lastSuccessAt) return f.consecutiveFailures > 0 ? "failing" : "never";
  const ageMin = (now.getTime() - Date.parse(f.lastSuccessAt)) / 60_000;
  if (ageMin > STALE_AFTER_MINUTES) return "stale";
  return f.consecutiveFailures > 0 ? "failing" : "ok";
}

/** Có cần hiện cảnh báo "dữ liệu Airbnb có thể cũ"? (ok và chưa cấu hình thì không) */
export function needsAttention(h: FeedHealth): boolean {
  return h === "stale" || h === "failing";
}
