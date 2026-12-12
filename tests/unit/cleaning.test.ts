import { describe, expect, it } from "vitest";
import {
  earliestStartAtCheckout,
  earliestStartAtVacant,
  sameDayTurnoverDeadline,
} from "../../src/domain/cleaning";
import { businessInstant } from "../../src/domain/time";

const base = { serviceDate: "2026-12-12", standardCheckOutTime: "11:00", staffStartTime: "10:30" };
const at = (hhmm: string) => businessInstant("2026-12-12", hhmm);

describe("BR-19 earliestStartAtCheckout", () => {
  it("chưa có xác nhận ⇒ giờ check-out chuẩn 11:00", () => {
    expect(earliestStartAtCheckout(base)).toEqual(at("11:00"));
  });
  it("khách trả sớm lúc 10:45 ⇒ 10:45", () => {
    expect(earliestStartAtCheckout({ ...base, actualCheckoutAt: at("10:45") })).toEqual(at("10:45"));
  });
  it("khách trả rất sớm lúc 08:00 ⇒ không sớm hơn giờ nhân viên có mặt (10:30)", () => {
    expect(earliestStartAtCheckout({ ...base, actualCheckoutAt: at("08:00") })).toEqual(at("10:30"));
  });
  it("được trả muộn đến 12:30 ⇒ 12:30", () => {
    expect(earliestStartAtCheckout({ ...base, lateCheckoutUntil: at("12:30") })).toEqual(at("12:30"));
  });
  it("trả muộn nhưng giờ nhập sớm hơn 11:00 ⇒ vẫn không sớm hơn 11:00", () => {
    expect(earliestStartAtCheckout({ ...base, lateCheckoutUntil: at("10:00") })).toEqual(at("11:00"));
  });
  it("đã xác nhận trả thực tế thì ưu tiên hơn giờ trả muộn dự kiến", () => {
    expect(
      earliestStartAtCheckout({ ...base, lateCheckoutUntil: at("13:00"), actualCheckoutAt: at("11:40") }),
    ).toEqual(at("11:40"));
  });
});

describe("phòng trống & same-day turnover", () => {
  it("phòng trống bắt đầu từ 10:30", () => {
    expect(earliestStartAtVacant("2026-12-12", "10:30")).toEqual(at("10:30"));
  });
  it("check-in cùng ngày ⇒ deadline 14:00", () => {
    expect(sameDayTurnoverDeadline("2026-12-12", "2026-12-12", "14:00")).toEqual(at("14:00"));
  });
  it("check-in ngày khác hoặc không có ⇒ không có deadline cứng", () => {
    expect(sameDayTurnoverDeadline("2026-12-12", "2026-12-13", "14:00")).toBeNull();
    expect(sameDayTurnoverDeadline("2026-12-12", null, "14:00")).toBeNull();
  });
});
