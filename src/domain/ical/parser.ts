import { assertDate, type DateString } from "../time";

export type IcalErrorCode = "not_calendar" | "too_large" | "unsupported" | "invalid_event" | "empty_suspicious";

/** Lỗi khiến TOÀN BỘ lịch bị từ chối (không áp dụng gì), theo BR-08. */
export class IcalError extends Error {
  constructor(
    message: string,
    readonly code: IcalErrorCode,
  ) {
    super(message);
    this.name = "IcalError";
  }
}

export interface FeedEvent {
  uid: string;
  /** booking = khách đặt (Reserved); block = chủ nhà chặn lịch (Not available). */
  kind: "booking" | "block";
  checkIn: DateString;
  /** Ngày check-out. Trong iCal DTEND là ngày KHÔNG bao gồm (khoảng nửa mở) nên trùng với ngày check-out. */
  checkOut: DateString;
  /** Mã đặt chỗ Airbnb (HM…) lấy từ đường dẫn trong mô tả; null nếu không có (vd khoảng chặn). */
  reservationCode: string | null;
}

export const MAX_ICAL_CHARS = 1_000_000;
export const MAX_EVENTS = 5000;

const UNFOLD = /\r?\n[ \t]/g;
const RESERVATION_RE = /reservations\/details\/([A-Z0-9]{8,14})/;

function unescapeText(v: string): string {
  return v.replace(/\\([nN,;\\])/g, (_m, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

function parseDateValue(name: string, params: string, value: string): DateString {
  if (/VALUE=DATE-TIME/i.test(params) || value.includes("T")) {
    throw new IcalError(`${name} có giờ cụ thể (DATE-TIME), chưa hỗ trợ.`, "unsupported");
  }
  if (!/^\d{8}$/.test(value)) throw new IcalError(`${name} không hợp lệ.`, "invalid_event");
  const iso = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  try {
    assertDate(iso);
  } catch {
    throw new IcalError(`${name} không phải ngày có thật.`, "invalid_event");
  }
  return iso;
}

/**
 * Đọc lịch iCal của Airbnb. Chặt chẽ có chủ đích: gặp thứ không hiểu thì TỪ CHỐI cả lịch
 * (để dữ liệu cũ được giữ nguyên) thay vì đoán, vì bỏ sót sự kiện có thể dẫn tới hủy nhầm booking.
 */
export function parseIcal(text: string): { events: FeedEvent[]; skipped: number } {
  if (text.length > MAX_ICAL_CHARS) throw new IcalError("Lịch quá lớn.", "too_large");
  const lines = text.replace(UNFOLD, "").split(/\r?\n/).filter((l) => l.length > 0);

  if (lines[0]?.trim() !== "BEGIN:VCALENDAR" || lines[lines.length - 1]?.trim() !== "END:VCALENDAR") {
    throw new IcalError("Nội dung không phải lịch iCal (VCALENDAR).", "not_calendar");
  }
  if (!lines.some((l) => l.trim() === "VERSION:2.0")) {
    throw new IcalError("Thiếu VERSION:2.0.", "not_calendar");
  }
  if (lines.some((l) => /^(RRULE|RDATE|EXDATE)[:;]/.test(l))) {
    throw new IcalError("Lịch có sự kiện lặp (RRULE), chưa hỗ trợ.", "unsupported");
  }

  const events: FeedEvent[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let depth = 0;
  let cur: Map<string, { params: string; value: string }> | null = null;

  for (const line of lines) {
    if (line.startsWith("BEGIN:")) {
      depth++;
      if (line === "BEGIN:VEVENT") {
        if (cur) throw new IcalError("VEVENT lồng nhau.", "not_calendar");
        cur = new Map();
      }
      continue;
    }
    if (line.startsWith("END:")) {
      depth--;
      if (depth < 0) throw new IcalError("Cấu trúc BEGIN/END không cân.", "not_calendar");
      if (line === "END:VEVENT") {
        const ev = cur;
        cur = null;
        if (!ev) throw new IcalError("END:VEVENT thừa.", "not_calendar");
        const parsed = toEvent(ev);
        if (parsed === "skip") {
          skipped++;
        } else {
          if (seen.has(parsed.uid)) throw new IcalError("Có hai sự kiện trùng UID.", "invalid_event");
          seen.add(parsed.uid);
          events.push(parsed);
          if (events.length > MAX_EVENTS) throw new IcalError("Quá nhiều sự kiện.", "too_large");
        }
      }
      continue;
    }
    if (cur) {
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      const head = line.slice(0, colon);
      const semi = head.indexOf(";");
      const name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase();
      cur.set(name, { params: semi < 0 ? "" : head.slice(semi + 1), value: line.slice(colon + 1) });
    }
  }
  if (depth !== 0 || cur) throw new IcalError("Cấu trúc BEGIN/END không cân.", "not_calendar");

  events.sort((a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : a.uid < b.uid ? -1 : 1));
  return { events, skipped };
}

function toEvent(props: Map<string, { params: string; value: string }>): FeedEvent | "skip" {
  if (props.get("STATUS")?.value.trim().toUpperCase() === "CANCELLED") return "skip";
  const uid = props.get("UID")?.value.trim();
  const start = props.get("DTSTART");
  const end = props.get("DTEND");
  if (!uid || !start || !end) throw new IcalError("Sự kiện thiếu UID/DTSTART/DTEND.", "invalid_event");

  const checkIn = parseDateValue("DTSTART", start.params, start.value.trim());
  const checkOut = parseDateValue("DTEND", end.params, end.value.trim());
  if (checkOut <= checkIn) throw new IcalError("Sự kiện có DTEND không sau DTSTART.", "invalid_event");

  const summary = unescapeText(props.get("SUMMARY")?.value ?? "").trim();
  const description = unescapeText(props.get("DESCRIPTION")?.value ?? "");
  // Chỉ giữ MÃ đặt chỗ. Không lưu phần mô tả (có 4 số cuối điện thoại của khách).
  const reservationCode = RESERVATION_RE.exec(description)?.[1] ?? null;
  const kind: FeedEvent["kind"] = reservationCode || /^reserved\b/i.test(summary) ? "booking" : "block";
  return { uid, kind, checkIn, checkOut, reservationCode };
}
