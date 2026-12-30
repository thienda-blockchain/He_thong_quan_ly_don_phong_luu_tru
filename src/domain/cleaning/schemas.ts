import { z } from "zod";
import { assertDate } from "../time";

const isDate = (v: string) => {
  try {
    assertDate(v);
    return true;
  } catch {
    return false;
  }
};
const versionField = z.string().trim().regex(/^\d{1,9}$/, { error: "Phiên bản không hợp lệ." }).transform(Number);
const note = (max: number) => z.string().trim().max(max, { error: `Tối đa ${max} ký tự.` }).transform((v) => (v === "" ? null : v));

export const manualJobSchema = z.object({
  roomId: z.uuid({ error: "Vui lòng chọn phòng." }),
  jobType: z.enum(["vacant_refresh", "stayover"], { error: "Loại việc không hợp lệ." }),
  serviceDate: z.string().refine(isDate, { error: "Ngày không hợp lệ." }),
  notes: note(1000),
  minutes: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 5 && v <= 600), { error: "Thời lượng phải từ 5 đến 600 phút." }),
});

export const cancelJobSchema = z.object({
  id: z.uuid(),
  expectedVersion: versionField,
  reason: z.string().trim().min(3, { error: "Vui lòng nhập lý do hủy (ít nhất 3 ký tự)." }).max(500, { error: "Lý do tối đa 500 ký tự." }),
});

export const completeJobSchema = z.object({ id: z.uuid(), expectedVersion: versionField, note: note(500) });
export const markCleanSchema = z.object({ roomId: z.uuid({ error: "Phòng không hợp lệ." }), note: note(500) });
