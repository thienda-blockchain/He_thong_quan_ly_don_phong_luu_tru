import { businessInstant, type DateString, type TimeString } from "./time";

export interface EarliestStartInput {
  serviceDate: DateString;
  /** Giờ check-out chuẩn, mặc định 11:00. */
  standardCheckOutTime: TimeString;
  /** Giờ nhân viên có mặt, mặc định 10:30. */
  staffStartTime: TimeString;
  /** Giờ khách thực sự trả phòng (quản lý/lễ tân xác nhận). */
  actualCheckoutAt?: Date | null | undefined;
  /** Giờ được đồng ý trả muộn (quản lý/lễ tân xác nhận). */
  lateCheckoutUntil?: Date | null | undefined;
}

const maxDate = (a: Date, b: Date) => (a.getTime() >= b.getTime() ? a : b);

/**
 * BR-19 — giờ bắt đầu sớm nhất của job CHECKOUT.
 * 1. Khách đã trả phòng (đã xác nhận): giờ thực, nhưng không sớm hơn giờ nhân viên có mặt.
 * 2. Được trả muộn: giờ trả muộn đã xác nhận (không sớm hơn giờ check-out chuẩn).
 * 3. Chưa có xác nhận: giờ check-out chuẩn.
 */
export function earliestStartAtCheckout(i: EarliestStartInput): Date {
  const staffStart = businessInstant(i.serviceDate, i.staffStartTime);
  const standard = businessInstant(i.serviceDate, i.standardCheckOutTime);
  if (i.actualCheckoutAt) return maxDate(i.actualCheckoutAt, staffStart);
  if (i.lateCheckoutUntil) return maxDate(i.lateCheckoutUntil, standard);
  return standard;
}

/** Phòng trống (VACANT_REFRESH, STAYOVER phòng trống): bắt đầu từ giờ nhân viên có mặt. */
export function earliestStartAtVacant(serviceDate: DateString, staffStartTime: TimeString): Date {
  return businessInstant(serviceDate, staffStartTime);
}

/**
 * BR-03: nếu check-in kế tiếp cùng ngày với ngày dọn thì deadline = giờ check-in
 * (đây là same-day turnover). Ngược lại không có deadline cứng.
 */
export function sameDayTurnoverDeadline(
  serviceDate: DateString,
  nextCheckInDate: DateString | null,
  checkInTime: TimeString,
): Date | null {
  if (nextCheckInDate !== serviceDate) return null;
  return businessInstant(serviceDate, checkInTime);
}
