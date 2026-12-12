import { describe, expect, it } from "vitest";
import { isVacantGapLongEnough, rangesOverlap, vacantNights } from "../../src/domain/booking";

const r = (checkIn: string, checkOut: string) => ({ checkIn, checkOut });

describe("rangesOverlap — khoảng nửa mở", () => {
  it("same-day turnover (check-out D, check-in D) KHÔNG xung đột", () => {
    expect(rangesOverlap(r("2026-12-10", "2026-12-12"), r("2026-12-12", "2026-12-14"))).toBe(false);
  });
  it("chồng 1 đêm thì xung đột", () => {
    expect(rangesOverlap(r("2026-12-10", "2026-12-13"), r("2026-12-12", "2026-12-14"))).toBe(true);
  });
  it("lồng nhau thì xung đột", () => {
    expect(rangesOverlap(r("2026-12-10", "2026-12-20"), r("2026-12-12", "2026-12-14"))).toBe(true);
  });
  it("giống hệt nhau thì xung đột", () => {
    expect(rangesOverlap(r("2026-12-10", "2026-12-12"), r("2026-12-10", "2026-12-12"))).toBe(true);
  });
  it("cách nhau thì không xung đột", () => {
    expect(rangesOverlap(r("2026-12-01", "2026-12-03"), r("2026-12-10", "2026-12-12"))).toBe(false);
  });
  it("từ chối khoảng không hợp lệ (check_out <= check_in)", () => {
    expect(() => rangesOverlap(r("2026-12-12", "2026-12-12"), r("2026-12-01", "2026-12-02"))).toThrow();
  });
});

describe("khoảng trống ≥ 3 đêm (BR-04)", () => {
  it("đếm đêm trống giữa 2 booking", () => {
    expect(vacantNights("2026-12-10", "2026-12-13")).toBe(3);
    expect(vacantNights("2026-12-10", "2026-12-10")).toBe(0);
  });
  it("ngưỡng 3 đêm", () => {
    expect(isVacantGapLongEnough("2026-12-10", "2026-12-12", 3)).toBe(false);
    expect(isVacantGapLongEnough("2026-12-10", "2026-12-13", 3)).toBe(true);
  });
});
