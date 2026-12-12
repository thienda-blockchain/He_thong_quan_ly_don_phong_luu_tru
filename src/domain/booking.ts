import { assertDate, diffDays, type DateString } from "./time";

/** Khoảng ngày NỬA MỞ [checkIn, checkOut): đêm checkOut không thuộc booking. */
export interface DateRange {
  checkIn: DateString;
  checkOut: DateString;
}

export function assertValidRange(r: DateRange): void {
  assertDate(r.checkIn);
  assertDate(r.checkOut);
  if (!(r.checkOut > r.checkIn)) {
    throw new RangeError("check_out phải sau check_in");
  }
}

/**
 * BR-02: hai khoảng chồng nhau khi và chỉ khi a.in < b.out && b.in < a.out.
 * Check-out ngày D và check-in ngày D cùng phòng KHÔNG xung đột.
 */
export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  assertValidRange(a);
  assertValidRange(b);
  return a.checkIn < b.checkOut && b.checkIn < a.checkOut;
}

/** Số đêm phòng trống giữa check-out của booking trước và check-in của booking sau. */
export function vacantNights(prevCheckOut: DateString, nextCheckIn: DateString): number {
  return Math.max(0, diffDays(prevCheckOut, nextCheckIn));
}

/** BR-04 (điều kiện 2): khoảng trống đủ dài để xét VACANT_REFRESH. */
export function isVacantGapLongEnough(
  prevCheckOut: DateString,
  nextCheckIn: DateString,
  thresholdNights: number,
): boolean {
  return vacantNights(prevCheckOut, nextCheckIn) >= thresholdNights;
}
