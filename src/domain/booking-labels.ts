export type BookingStatus = "confirmed" | "checked_in" | "checked_out" | "cancelled" | "no_show";
export type BookingSource = "airbnb" | "direct" | "phone";

export const BOOKING_STATUSES: readonly BookingStatus[] = ["confirmed", "checked_in", "checked_out", "cancelled", "no_show"];

export const STATUS_LABEL: Record<BookingStatus, string> = {
  confirmed: "Đã xác nhận",
  checked_in: "Đang ở",
  checked_out: "Đã trả phòng",
  cancelled: "Đã hủy",
  no_show: "Không đến",
};

export const SOURCE_LABEL: Record<BookingSource, string> = {
  airbnb: "Airbnb",
  direct: "Khách đặt trực tiếp",
  phone: "Khách gọi điện",
};

/** Booking còn giữ phòng (khớp hàm booking_conflicts trong database). */
export function holdsRoom(status: BookingStatus): boolean {
  return status === "confirmed" || status === "checked_in" || status === "checked_out";
}
