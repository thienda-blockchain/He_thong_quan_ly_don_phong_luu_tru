import type { BookingStatus } from "../booking-labels";
import type { DateString } from "../time";
import { IcalError, type FeedEvent } from "./parser";

/** Số lần đồng bộ THÀNH CÔNG liên tiếp mà booking vắng mặt thì mới bị hủy (BR-08). */
export const MISSING_THRESHOLD = 2;

export interface ExistingBooking {
  id: string;
  uid: string | null;
  reservationCode: string | null;
  checkIn: DateString;
  checkOut: DateString;
  status: BookingStatus;
  version: number;
  missingCount: number;
  /** true nếu booking bị HỆ THỐNG đồng bộ hủy (khác với người dùng hủy tay). */
  syncCancelled: boolean;
}

export interface ExistingBlock {
  uid: string;
  checkIn: DateString;
  checkOut: DateString;
}

export interface BookingInsert {
  uid: string;
  reservationCode: string | null;
  checkIn: DateString;
  checkOut: DateString;
}
export interface BookingUpdate {
  id: string;
  expectedVersion: number;
  uid: string;
  reservationCode: string | null;
  checkIn: DateString;
  checkOut: DateString;
  reactivate: boolean;
}
export interface VersionedRef {
  id: string;
  expectedVersion: number;
}
export interface BlockUpsert {
  uid: string;
  checkIn: DateString;
  checkOut: DateString;
}

export interface SyncPlan {
  bookingInserts: BookingInsert[];
  bookingUpdates: BookingUpdate[];
  markMissing: VersionedRef[];
  cancels: VersionedRef[];
  blockUpserts: BlockUpsert[];
  blockDeletes: string[];
  warnings: string[];
}

export function isPlanEmpty(p: SyncPlan): boolean {
  return (
    p.bookingInserts.length + p.bookingUpdates.length + p.markMissing.length + p.cancels.length +
      p.blockUpserts.length + p.blockDeletes.length === 0
  );
}

const ACTIVE: ReadonlySet<BookingStatus> = new Set(["confirmed", "checked_in"]);

/** Lịch rỗng trong khi đang có booking Airbnb sắp tới ⇒ nhiều khả năng lỗi phía Airbnb, từ chối thay vì coi là "hủy hết". */
export function assertNotSuspiciouslyEmpty(events: readonly FeedEvent[], existing: readonly ExistingBooking[], today: DateString): void {
  if (events.length > 0) return;
  const upcoming = existing.filter((b) => ACTIVE.has(b.status) && b.checkOut > today).length;
  if (upcoming > 0) {
    throw new IcalError(`Lịch trả về rỗng trong khi đang có ${upcoming} booking Airbnb sắp tới; bỏ qua để tránh hủy nhầm.`, "empty_suspicious");
  }
}

/**
 * Đối soát lịch Airbnb với booking hiện có và trả về KẾ HOẠCH thay đổi (chưa ghi gì).
 * Hàm thuần, xác định: cùng đầu vào luôn ra cùng kết quả; chạy lần hai trên trạng thái đã áp dụng ⇒ kế hoạch rỗng.
 */
export function reconcile(input: {
  events: readonly FeedEvent[];
  existingBookings: readonly ExistingBooking[];
  existingBlocks: readonly ExistingBlock[];
  today: DateString;
  missingThreshold?: number;
}): SyncPlan {
  const { events, existingBookings, existingBlocks, today } = input;
  const threshold = input.missingThreshold ?? MISSING_THRESHOLD;
  const plan: SyncPlan = { bookingInserts: [], bookingUpdates: [], markMissing: [], cancels: [], blockUpserts: [], blockDeletes: [], warnings: [] };

  // ---------- Booking khách ----------
  const evs = events.filter((e) => e.kind === "booking");
  const matchedEv = new Set<number>();
  const matchedEx = new Set<string>();
  const pairs: { ev: FeedEvent; ex: ExistingBooking }[] = [];
  const link = (i: number, ex: ExistingBooking) => {
    matchedEv.add(i);
    matchedEx.add(ex.id);
    pairs.push({ ev: evs[i]!, ex });
  };
  const free = (ex: ExistingBooking) => !matchedEx.has(ex.id);

  // 1) khớp theo mã đặt chỗ (ổn định nhất)  2) theo UID  3) theo đúng cặp ngày (UID đổi, không có mã)
  evs.forEach((ev, i) => {
    if (!ev.reservationCode) return;
    const ex = existingBookings.find((b) => free(b) && b.reservationCode === ev.reservationCode);
    if (ex) link(i, ex);
  });
  evs.forEach((ev, i) => {
    if (matchedEv.has(i)) return;
    const ex = existingBookings.find((b) => free(b) && b.uid === ev.uid);
    if (ex) link(i, ex);
  });
  evs.forEach((ev, i) => {
    if (matchedEv.has(i)) return;
    const ex = existingBookings.find((b) => free(b) && b.checkIn === ev.checkIn && b.checkOut === ev.checkOut);
    if (ex) link(i, ex);
  });

  for (const { ev, ex } of pairs) {
    if (ex.status === "cancelled" || ex.status === "no_show") {
      if (ex.status === "cancelled" && ex.syncCancelled) {
        plan.bookingUpdates.push({ id: ex.id, expectedVersion: ex.version, uid: ev.uid, reservationCode: ev.reservationCode, checkIn: ev.checkIn, checkOut: ev.checkOut, reactivate: true });
        plan.warnings.push(`Booking ${label(ev)} xuất hiện lại trên Airbnb nên được khôi phục.`);
      } else {
        plan.warnings.push(`Booking ${label(ev)} đã bị hủy/không đến trong hệ thống nhưng vẫn còn trên Airbnb; cần kiểm tra.`);
      }
      continue;
    }
    if (ex.status === "checked_out") continue; // đã kết thúc, không đụng
    const code = ev.reservationCode ?? ex.reservationCode;
    const changed = ex.uid !== ev.uid || ex.reservationCode !== code || ex.checkIn !== ev.checkIn || ex.checkOut !== ev.checkOut || ex.missingCount > 0;
    if (changed) {
      plan.bookingUpdates.push({ id: ex.id, expectedVersion: ex.version, uid: ev.uid, reservationCode: code, checkIn: ev.checkIn, checkOut: ev.checkOut, reactivate: false });
    }
  }

  // Sự kiện mới: chỉ nhập booking CHƯA kết thúc (Airbnb vốn không trả booking đã xong).
  evs.forEach((ev, i) => {
    if (matchedEv.has(i)) return;
    if (ev.checkOut < today) return;
    plan.bookingInserts.push({ uid: ev.uid, reservationCode: ev.reservationCode, checkIn: ev.checkIn, checkOut: ev.checkOut });
  });

  // Booking có trong hệ thống nhưng vắng mặt khỏi lịch lần này.
  for (const ex of existingBookings) {
    if (matchedEx.has(ex.id) || !ACTIVE.has(ex.status)) continue;
    if (ex.checkOut <= today) continue; // đã kết thúc: Airbnb xóa là bình thường, KHÔNG phải hủy
    const next = ex.missingCount + 1;
    if (ex.status === "confirmed" && next >= threshold) {
      plan.cancels.push({ id: ex.id, expectedVersion: ex.version });
    } else {
      plan.markMissing.push({ id: ex.id, expectedVersion: ex.version });
      if (ex.status === "checked_in") {
        plan.warnings.push(`Booking đang ở (${ex.checkIn} → ${ex.checkOut}) biến mất khỏi lịch Airbnb; cần kiểm tra thủ công, hệ thống không tự hủy.`);
      }
    }
  }

  // ---------- Khoảng chủ nhà chặn lịch ----------
  const blocks = events.filter((e) => e.kind === "block");
  const exBlocks = new Map(existingBlocks.map((b) => [b.uid, b]));
  for (const b of blocks) {
    if (b.checkOut <= today) continue;
    const ex = exBlocks.get(b.uid);
    if (!ex || ex.checkIn !== b.checkIn || ex.checkOut !== b.checkOut) {
      plan.blockUpserts.push({ uid: b.uid, checkIn: b.checkIn, checkOut: b.checkOut });
    }
  }
  const liveBlockUids = new Set(blocks.map((b) => b.uid));
  for (const ex of existingBlocks) {
    if (!liveBlockUids.has(ex.uid) && ex.checkOut > today) plan.blockDeletes.push(ex.uid);
  }
  return plan;
}

function label(ev: FeedEvent): string {
  return ev.reservationCode ?? `${ev.checkIn} → ${ev.checkOut}`;
}
