import { describe, expect, it } from "vitest";
import { addDays, assertDate, businessInstant, diffDays, toBusinessDate } from "../../src/domain/time";

describe("toBusinessDate (Asia/Ho_Chi_Minh, UTC+7)", () => {
  it("23:59 giờ VN vẫn là cùng ngày", () => {
    expect(toBusinessDate(new Date("2026-12-12T16:59:00Z"))).toBe("2026-12-12");
  });
  it("00:01 giờ VN là ngày hôm sau (biên nửa đêm)", () => {
    expect(toBusinessDate(new Date("2026-12-12T17:01:00Z"))).toBe("2026-12-13");
  });
  it("20:00 giờ VN = 13:00 UTC cùng ngày", () => {
    expect(toBusinessDate(new Date("2026-12-12T13:00:00Z"))).toBe("2026-12-12");
  });
  it("từ chối thời điểm không hợp lệ", () => {
    expect(() => toBusinessDate(new Date("x"))).toThrow();
  });
});

describe("businessInstant", () => {
  it("10:30 giờ VN = 03:30 UTC", () => {
    expect(businessInstant("2026-12-12", "10:30").toISOString()).toBe("2026-12-12T03:30:00.000Z");
  });
  it("00:30 giờ VN rơi vào ngày UTC hôm trước", () => {
    expect(businessInstant("2026-12-12", "00:30").toISOString()).toBe("2026-12-11T17:30:00.000Z");
  });
  it("từ chối giờ/ngày sai", () => {
    expect(() => businessInstant("2026-12-12", "24:00")).toThrow();
    expect(() => businessInstant("2026-02-30", "10:00")).toThrow();
  });
});

describe("addDays / diffDays / assertDate", () => {
  it("qua tháng và năm", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("năm nhuận", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(() => assertDate("2027-02-29")).toThrow();
  });
  it("diffDays", () => {
    expect(diffDays("2026-12-12", "2026-12-15")).toBe(3);
    expect(diffDays("2026-12-15", "2026-12-12")).toBe(-3);
  });
});
