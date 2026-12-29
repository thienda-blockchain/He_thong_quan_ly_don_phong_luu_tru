import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IcalError, parseIcal } from "../../src/domain/ical/parser";

const fixture = readFileSync("tests/fixtures/airbnb-sample.sanitized.ics", "utf8");

const wrap = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}END:VCALENDAR\r\n`;
const ev = (lines: string[]) => `BEGIN:VEVENT\r\n${lines.join("\r\n")}\r\nEND:VEVENT\r\n`;
const good = ["UID:a@x", "DTSTART;VALUE=DATE:20290101", "DTEND;VALUE=DATE:20290103", "SUMMARY:Reserved"];

function code(text: string): string | undefined {
  try {
    parseIcal(text);
  } catch (e) {
    return e instanceof IcalError ? e.code : "khác";
  }
  return undefined;
}

describe("parseIcal — lịch Airbnb thật (đã làm sạch)", () => {
  const { events } = parseIcal(fixture);

  it("đọc đủ 22 sự kiện: 20 booking + 2 khoảng chặn", () => {
    expect(events).toHaveLength(22);
    expect(events.filter((e) => e.kind === "booking")).toHaveLength(20);
    expect(events.filter((e) => e.kind === "block")).toHaveLength(2);
  });
  it("ghép dòng bị ngắt giữa đường dẫn và lấy đúng mã đặt chỗ", () => {
    expect(events[0]!.reservationCode).toBe("HMTEST0001");
    expect(events.filter((e) => e.kind === "booking").every((e) => /^HMTEST\d{4}$/.test(e.reservationCode ?? ""))).toBe(true);
  });
  it("khoảng chặn không có mã đặt chỗ", () => {
    expect(events.filter((e) => e.kind === "block").every((e) => e.reservationCode === null)).toBe(true);
  });
  it("KHÔNG giữ lại dữ liệu cá nhân (mô tả, số điện thoại)", () => {
    const dump = JSON.stringify(events);
    expect(dump).not.toMatch(/phone|digits|reservation url/i);
  });
  it("DTEND là ngày check-out (nửa mở) và luôn sau check-in", () => {
    expect(events[0]).toMatchObject({ checkIn: "2028-11-22", checkOut: "2028-11-27" });
    expect(events.every((e) => e.checkOut > e.checkIn)).toBe(true);
  });
  it("giữ đúng đặc điểm của dữ liệu thật: 5 lần khách nối khách trong ngày, có kỳ ở 31 đêm", () => {
    const bookings = events.filter((e) => e.kind === "booking");
    const turnovers = bookings.filter((b, i) => i > 0 && bookings[i - 1]!.checkOut === b.checkIn).length;
    expect(turnovers).toBe(5);
    const nights = (e: { checkIn: string; checkOut: string }) => (Date.parse(e.checkOut) - Date.parse(e.checkIn)) / 86_400_000;
    expect(Math.max(...bookings.map(nights))).toBe(31);
  });
  it("sắp xếp theo ngày check-in", () => {
    const ins = events.map((e) => e.checkIn);
    expect(ins).toEqual([...ins].sort());
  });
});

describe("parseIcal — chịu được biến thể hợp lệ", () => {
  it("kết thúc dòng LF thay vì CRLF", () => {
    expect(parseIcal(fixture.replace(/\r\n/g, "\n")).events).toHaveLength(22);
  });
  it("DTSTART không có tham số VALUE=DATE", () => {
    const r = parseIcal(wrap(ev(["UID:a@x", "DTSTART:20290101", "DTEND:20290103", "SUMMARY:Reserved"])));
    expect(r.events[0]).toMatchObject({ checkIn: "2029-01-01", checkOut: "2029-01-03", kind: "booking" });
  });
  it("sự kiện STATUS:CANCELLED bị bỏ qua và được đếm", () => {
    const r = parseIcal(wrap(ev([...good, "STATUS:CANCELLED"])));
    expect(r.events).toHaveLength(0);
    expect(r.skipped).toBe(1);
  });
  it("tóm tắt không nhận diện được và không có mã ⇒ coi là khoảng chặn", () => {
    expect(parseIcal(wrap(ev(["UID:b@x", "DTSTART:20290101", "DTEND:20290102", "SUMMARY:Gì đó lạ"]))).events[0]!.kind).toBe("block");
  });
  it("lịch trống hợp lệ", () => {
    expect(parseIcal(wrap("")).events).toEqual([]);
  });
});

describe("parseIcal — từ chối cả lịch khi có điều không an toàn", () => {
  it("không phải iCal", () => {
    expect(code("<html>Lỗi 500</html>")).toBe("not_calendar");
    expect(code("")).toBe("not_calendar");
  });
  it("thiếu VERSION:2.0 hoặc thiếu END:VCALENDAR (bị cắt cụt)", () => {
    expect(code("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n")).toBe("not_calendar");
    expect(code(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${ev(good)}`)).toBe("not_calendar");
  });
  it("có rác trước BEGIN:VCALENDAR hoặc sau END:VCALENDAR (vd trang HTML bọc ngoài)", () => {
    const valid = wrap(ev(good));
    expect(code(`<html>\r\n${valid}`)).toBe("not_calendar");
    expect(code(`${valid}<html>`)).toBe("not_calendar");
    expect(code(valid)).toBeUndefined();
  });
  it("sự kiện lặp (RRULE) và giờ cụ thể (DATE-TIME) chưa hỗ trợ", () => {
    expect(code(wrap(ev([...good, "RRULE:FREQ=DAILY"])))).toBe("unsupported");
    expect(code(wrap(ev(["UID:a@x", "DTSTART:20290101T100000Z", "DTEND:20290102T100000Z"])))).toBe("unsupported");
  });
  it("dữ liệu sự kiện sai", () => {
    expect(code(wrap(ev(["UID:a@x", "DTSTART:20290103", "DTEND:20290103"])))).toBe("invalid_event");
    expect(code(wrap(ev(["UID:a@x", "DTSTART:20290230", "DTEND:20290301"])))).toBe("invalid_event");
    expect(code(wrap(ev(["DTSTART:20290101", "DTEND:20290102"])))).toBe("invalid_event");
  });
  it("hai sự kiện trùng UID", () => {
    expect(code(wrap(ev(good) + ev(good)))).toBe("invalid_event");
  });
  it("lịch quá lớn", () => {
    expect(code("x".repeat(1_000_001))).toBe("too_large");
  });
});
