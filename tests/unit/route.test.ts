import { describe, expect, it } from "vitest";
import { buildingSwitches, fitsWindow, routeMinutes, type Stop } from "../../src/domain/scheduling/route";

const stops = (...b: string[]): Stop[] => b.map((buildingId) => ({ buildingId, minutes: 45 }));
const WINDOW = 240;
const TRAVEL = 15;

// Kiểm chứng đúng các con số trong REQUIREMENTS mục 3
describe("công suất 1 nhân viên (240')", () => {
  it("5 phòng cùng 1 tòa = 225'", () => {
    expect(routeMinutes(stops("4", "4", "4", "4", "4"), TRAVEL)).toBe(225);
  });
  it("5 phòng, 1 lần chuyển tòa = 240' (vừa khít)", () => {
    const t = routeMinutes(stops("1", "1", "1", "4", "4"), TRAVEL);
    expect(t).toBe(240);
    expect(fitsWindow(t, WINDOW)).toBe(true);
  });
  it("4 phòng, 2 lần chuyển tòa = 210'", () => {
    expect(routeMinutes(stops("1", "2", "4", "4"), TRAVEL)).toBe(210);
  });
  it("6 phòng cùng tòa = 270' ⇒ vượt cửa sổ", () => {
    const t = routeMinutes(stops("4", "4", "4", "4", "4", "4"), TRAVEL);
    expect(t).toBe(270);
    expect(fitsWindow(t, WINDOW)).toBe(false);
  });
  it("lần đến tòa đầu tiên không tính di chuyển; lộ trình rỗng = 0", () => {
    expect(routeMinutes(stops("2"), TRAVEL)).toBe(45);
    expect(routeMinutes([], TRAVEL)).toBe(0);
  });
  it("đếm số lần chuyển tòa", () => {
    expect(buildingSwitches(stops("1", "1", "2", "1"))).toBe(2);
  });
  it("từ chối thời lượng không hợp lệ", () => {
    expect(() => routeMinutes([{ buildingId: "1", minutes: 0 }], TRAVEL)).toThrow();
  });
});
