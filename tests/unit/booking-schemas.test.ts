import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { findConflictingIds } from "../../src/domain/booking";
import { bookingRpcErrorMessage } from "../../src/domain/booking-errors";
import { holdsRoom } from "../../src/domain/booking-labels";
import {
  bookingActionSchema,
  cancelBookingSchema,
  createBookingSchema,
  lateCheckoutSchema,
  updateBookingSchema,
} from "../../src/domain/booking-schemas";
import { groupRoomsByBuilding } from "../../src/domain/rooms";
import { dateRange, formatDateVi, weekdayShortVi } from "../../src/domain/time";

const base = {
  roomId: randomUUID(), checkIn: "2026-12-10", checkOut: "2026-12-12", checkInTime: "", checkOutTime: "",
  guestName: "  Nguyễn Văn A ", guestCount: "2", notes: "", overrideReason: "", source: "direct",
};

describe("createBookingSchema", () => {
  it("hợp lệ: cắt khoảng trắng, chuỗi rỗng thành null, số khách thành số", () => {
    const r = createBookingSchema.parse(base);
    expect(r.guestName).toBe("Nguyễn Văn A");
    expect(r.guestCount).toBe(2);
    expect(r.notes).toBeNull();
    expect(r.checkInTime).toBeNull();
  });
  it("từ chối check-out không sau check-in", () => {
    expect(createBookingSchema.safeParse({ ...base, checkOut: "2026-12-10" }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...base, checkOut: "2026-12-09" }).success).toBe(false);
  });
  it("từ chối ngày không tồn tại, giờ sai, số khách sai, nguồn airbnb/lạ", () => {
    expect(createBookingSchema.safeParse({ ...base, checkIn: "2026-02-30" }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...base, checkInTime: "25:00" }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...base, guestCount: "0" }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...base, guestCount: "abc" }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...base, source: "airbnb" }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...base, roomId: "khong-phai-uuid" }).success).toBe(false);
  });
  it("chấp nhận giờ HH:mm và số khách để trống", () => {
    const r = createBookingSchema.parse({ ...base, guestCount: "", checkInTime: "14:00", checkOutTime: "11:00" });
    expect(r.guestCount).toBeNull();
    expect(r.checkInTime).toBe("14:00");
  });
});

describe("các schema thao tác", () => {
  it("update cần id + phiên bản số", () => {
    const { source: _s, ...rest } = base;
    expect(updateBookingSchema.parse({ ...rest, id: randomUUID(), expectedVersion: "3" }).expectedVersion).toBe(3);
    expect(updateBookingSchema.safeParse({ ...rest, id: randomUUID(), expectedVersion: "x" }).success).toBe(false);
  });
  it("hủy bắt buộc lý do ≥ 3 ký tự", () => {
    expect(cancelBookingSchema.safeParse({ id: randomUUID(), expectedVersion: "1", reason: " ab " }).success).toBe(false);
    expect(cancelBookingSchema.safeParse({ id: randomUUID(), expectedVersion: "1", reason: "Khách đổi lịch" }).success).toBe(true);
  });
  it("giờ trả muộn: rỗng = xóa, sai định dạng bị từ chối", () => {
    const ok = { id: randomUUID(), expectedVersion: "1", checkOutDate: "2026-12-12" };
    expect(lateCheckoutSchema.parse({ ...ok, time: "" }).time).toBeNull();
    expect(lateCheckoutSchema.parse({ ...ok, time: "12:30" }).time).toBe("12:30");
    expect(lateCheckoutSchema.safeParse({ ...ok, time: "12h30" }).success).toBe(false);
  });
  it("bookingActionSchema", () => {
    expect(bookingActionSchema.safeParse({ id: randomUUID(), expectedVersion: "2" }).success).toBe(true);
    expect(bookingActionSchema.safeParse({ id: "x", expectedVersion: "2" }).success).toBe(false);
  });
});

describe("bookingRpcErrorMessage", () => {
  it("ánh xạ các mã HK", () => {
    expect(bookingRpcErrorMessage({ code: "HK409" })).toMatch(/Trùng lịch/);
    expect(bookingRpcErrorMessage({ code: "HK412" })).toMatch(/tải lại/);
    expect(bookingRpcErrorMessage({ code: "HK403" })).toMatch(/không có quyền/);
    expect(bookingRpcErrorMessage({ code: "HK422", message: "Chỉ sửa được booking đang hiệu lực." })).toBe("Chỉ sửa được booking đang hiệu lực.");
  });
  it("lỗi lạ không lộ chi tiết kỹ thuật", () => {
    const m = bookingRpcErrorMessage({ code: "XX000", message: "relation \"public.bookings\" secret detail" });
    expect(m).not.toMatch(/relation|secret/);
  });
});

describe("tiện ích ngày, trạng thái, nhóm phòng", () => {
  it("định dạng và thứ", () => {
    expect(formatDateVi("2026-12-25")).toBe("25/12/2026");
    expect(weekdayShortVi("2026-12-25")).toBe("T6");
    expect(weekdayShortVi("2026-12-27")).toBe("CN");
  });
  it("dateRange qua tháng", () => {
    expect(dateRange("2026-12-30", 4)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });
  it("trạng thái giữ phòng khớp database", () => {
    expect(holdsRoom("confirmed")).toBe(true);
    expect(holdsRoom("checked_out")).toBe(true);
    expect(holdsRoom("cancelled")).toBe(false);
    expect(holdsRoom("no_show")).toBe(false);
  });
  it("nhóm phòng theo tòa, sắp xếp có tính số", () => {
    const r = (id: string, code: string, buildingName: string, buildingOrder: number) => ({ id, code, label: code, status: "active" as const, buildingName, buildingOrder });
    const g = groupRoomsByBuilding([r("a", "10", "Tòa 1", 1), r("b", "2", "Tòa 1", 1), r("c", "P1", "Tòa 2", 2)]);
    expect(g.map((x) => x.buildingName)).toEqual(["Tòa 1", "Tòa 2"]);
    expect(g[0]!.rooms.map((x) => x.code)).toEqual(["2", "10"]);
  });
});

describe("findConflictingIds", () => {
  const b = (id: string, roomId: string, checkIn: string, checkOut: string, holds = true) => ({ id, roomId, checkIn, checkOut, holdsRoom: holds });
  it("same-day turnover không bị cảnh báo", () => {
    expect(findConflictingIds([b("a", "r1", "2026-12-10", "2026-12-12"), b("b", "r1", "2026-12-12", "2026-12-14")]).size).toBe(0);
  });
  it("chồng ngày cùng phòng bị cảnh báo cả hai", () => {
    expect([...findConflictingIds([b("a", "r1", "2026-12-10", "2026-12-13"), b("b", "r1", "2026-12-12", "2026-12-14")])].sort()).toEqual(["a", "b"]);
  });
  it("khác phòng, hoặc booking đã hủy thì không tính", () => {
    expect(findConflictingIds([b("a", "r1", "2026-12-10", "2026-12-13"), b("b", "r2", "2026-12-10", "2026-12-13")]).size).toBe(0);
    expect(findConflictingIds([b("a", "r1", "2026-12-10", "2026-12-13"), b("b", "r1", "2026-12-11", "2026-12-12", false)]).size).toBe(0);
  });
  it("booking dài bao trùm nhiều booking ngắn", () => {
    const ids = findConflictingIds([b("long", "r1", "2026-12-01", "2026-12-20"), b("s1", "r1", "2026-12-05", "2026-12-06"), b("s2", "r1", "2026-12-10", "2026-12-11"), b("free", "r1", "2026-12-20", "2026-12-22")]);
    expect([...ids].sort()).toEqual(["long", "s1", "s2"]);
  });
});
