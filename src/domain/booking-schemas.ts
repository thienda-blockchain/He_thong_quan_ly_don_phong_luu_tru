import { z } from "zod";
import { assertDate } from "./time";

const isDate = (v: string) => {
  try {
    assertDate(v);
    return true;
  } catch {
    return false;
  }
};

const dateField = z.string().refine(isDate, { error: "Ngày không hợp lệ." });
const timeField = z
  .string()
  .trim()
  .refine((v) => v === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), { error: "Giờ không hợp lệ (HH:mm)." })
  .transform((v) => (v === "" ? null : v));
const optionalText = (max: number, error: string) =>
  z
    .string()
    .trim()
    .max(max, { error })
    .transform((v) => (v === "" ? null : v));
const guestCount = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : Number(v)))
  .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 50), { error: "Số khách phải từ 1 đến 50." });
const versionField = z
  .string()
  .trim()
  .regex(/^\d{1,9}$/, { error: "Phiên bản không hợp lệ." })
  .transform(Number);

const common = {
  roomId: z.uuid({ error: "Vui lòng chọn phòng." }),
  checkIn: dateField,
  checkOut: dateField,
  checkInTime: timeField,
  checkOutTime: timeField,
  guestName: optionalText(100, "Tên khách tối đa 100 ký tự."),
  guestCount,
  notes: optionalText(1000, "Ghi chú tối đa 1000 ký tự."),
  overrideReason: optionalText(500, "Lý do tối đa 500 ký tự."),
};

const dateOrder = (v: { checkIn: string; checkOut: string }) => v.checkOut > v.checkIn;
const dateOrderIssue = { error: "Ngày check-out phải sau ngày check-in.", path: ["checkOut"] };

export const createBookingSchema = z
  .object({ ...common, source: z.enum(["direct", "phone"], { error: "Nguồn booking không hợp lệ." }) })
  .refine(dateOrder, dateOrderIssue);

export const updateBookingSchema = z
  .object({ ...common, id: z.uuid(), expectedVersion: versionField })
  .refine(dateOrder, dateOrderIssue);

export const cancelBookingSchema = z.object({
  id: z.uuid(),
  expectedVersion: versionField,
  reason: z
    .string()
    .trim()
    .min(3, { error: "Vui lòng nhập lý do hủy (ít nhất 3 ký tự)." })
    .max(500, { error: "Lý do tối đa 500 ký tự." }),
});

export const bookingActionSchema = z.object({ id: z.uuid(), expectedVersion: versionField });

/** time rỗng = xóa giờ trả muộn đã cho. */
export const lateCheckoutSchema = z.object({
  id: z.uuid(),
  expectedVersion: versionField,
  checkOutDate: dateField,
  time: timeField,
});
