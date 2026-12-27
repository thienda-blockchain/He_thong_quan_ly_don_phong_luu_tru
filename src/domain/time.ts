/**
 * Module thời gian DUY NHẤT của dự án (xem CLAUDE.md).
 * Ngày nghiệp vụ = chuỗi "YYYY-MM-DD" theo múi giờ Asia/Ho_Chi_Minh.
 * Việt Nam là UTC+7 và không có giờ mùa hè.
 */
export const BUSINESS_TZ = "Asia/Ho_Chi_Minh";
const BUSINESS_OFFSET = "+07:00";

export type DateString = string; // YYYY-MM-DD
export type TimeString = string; // HH:mm

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function assertDate(value: string): asserts value is DateString {
  if (!DATE_RE.test(value)) throw new RangeError(`Ngày không hợp lệ: "${value}"`);
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.toISOString().slice(0, 10) !== value) {
    throw new RangeError(`Ngày không tồn tại: "${value}"`);
  }
}

export function assertTime(value: string): asserts value is TimeString {
  if (!TIME_RE.test(value)) throw new RangeError(`Giờ không hợp lệ: "${value}"`);
}

/** Ngày nghiệp vụ (giờ Việt Nam) của một thời điểm. */
export function toBusinessDate(instant: Date): DateString {
  if (Number.isNaN(instant.getTime())) throw new RangeError("Thời điểm không hợp lệ");
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** Thời điểm tuyệt đối của "ngày + giờ" theo giờ Việt Nam. */
export function businessInstant(date: DateString, time: TimeString): Date {
  assertDate(date);
  assertTime(time);
  return new Date(`${date}T${time}:00${BUSINESS_OFFSET}`);
}

export function addDays(date: DateString, days: number): DateString {
  assertDate(date);
  if (!Number.isInteger(days)) throw new RangeError("days phải là số nguyên");
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Số ngày từ a đến b (b - a). */
export function diffDays(a: DateString, b: DateString): number {
  assertDate(a);
  assertDate(b);
  const ms = (s: string) => {
    const [y, m, d] = s.split("-").map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((ms(b) - ms(a)) / 86_400_000);
}

const WEEKDAYS_VI = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

/** "2026-12-25" → "25/12/2026" */
export function formatDateVi(date: DateString): string {
  assertDate(date);
  const [y, m, d] = date.split("-") as [string, string, string];
  return `${d}/${m}/${y}`;
}

/** Thứ viết tắt tiếng Việt: CN, T2 … T7. */
export function weekdayShortVi(date: DateString): string {
  assertDate(date);
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return WEEKDAYS_VI[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

/** Danh sách `days` ngày liên tiếp bắt đầu từ `from`. */
export function dateRange(from: DateString, days: number): DateString[] {
  return Array.from({ length: days }, (_, i) => addDays(from, i));
}
