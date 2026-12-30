import { vacantNights } from "../booking";
import { holdsRoom, type BookingStatus } from "../booking-labels";
import { earliestStartAtCheckout, earliestStartAtVacant, sameDayTurnoverDeadline } from "../cleaning";
import { addDays, businessInstant, toBusinessDate, type DateString, type TimeString } from "../time";

export type JobType = "checkout" | "vacant_refresh" | "stayover";
export type JobStatus = "pending_assignment" | "assigned" | "sent" | "accepted" | "rejected" | "in_progress" | "completed" | "cancelled";

export interface GenRoom {
  id: string;
  status: "active" | "maintenance" | "retired";
  defaultCleanMinutes: number;
}

export interface GenBooking {
  id: string;
  roomId: string;
  status: BookingStatus;
  checkIn: DateString;
  checkOut: DateString;
  checkInTime: TimeString | null;
  checkOutTime: TimeString | null;
  actualCheckoutAt: Date | null;
  lateCheckoutUntil: Date | null;
}

export interface ExistingJob {
  id: string;
  roomId: string;
  type: JobType;
  origin: "system" | "manual";
  serviceDate: DateString;
  earliestStartAt: Date | null;
  deadlineAt: Date | null;
  dedupeKey: string;
  status: JobStatus;
  version: number;
  sameDayTurnover: boolean;
  cancelledByUser: boolean;
}

export interface GenSettings {
  standardCheckIn: TimeString;
  standardCheckOut: TimeString;
  staffStart: TimeString;
  vacantThresholdNights: number;
  /** Giờ chốt lịch hôm trước (mặc định 20:00); việc phát sinh sau mốc này bị gắn cờ "bổ sung muộn". */
  planDeadline: TimeString;
}

export interface JobInsert {
  roomId: string;
  jobType: JobType;
  serviceDate: DateString;
  earliestStartAt: Date;
  deadlineAt: Date | null;
  sourceBookingId: string;
  dedupeKey: string;
  estimatedMinutes: number;
  sameDayTurnover: boolean;
  isLateAddition: boolean;
}
export interface JobUpdate {
  id: string;
  expectedVersion: number;
  serviceDate: DateString;
  earliestStartAt: Date | null;
  deadlineAt: Date | null;
  sameDayTurnover: boolean;
}
export interface JobCancel {
  id: string;
  expectedVersion: number;
  reason: string;
}
export interface JobPlan {
  inserts: JobInsert[];
  updates: JobUpdate[];
  cancels: JobCancel[];
  warnings: string[];
}

export function isJobPlanEmpty(p: JobPlan): boolean {
  return p.inserts.length + p.updates.length + p.cancels.length === 0;
}

const LIVE: ReadonlySet<JobStatus> = new Set(["pending_assignment", "assigned", "sent", "accepted", "rejected", "in_progress"]);
const EDITABLE: ReadonlySet<JobStatus> = new Set(["pending_assignment", "assigned"]);

/** BR-03/19: ngày dọn CHECKOUT = ngày khách thực sự trả phòng nếu đã xác nhận, ngược lại ngày check-out theo booking. */
export function checkoutServiceDate(b: Pick<GenBooking, "checkOut" | "actualCheckoutAt">): DateString {
  return b.actualCheckoutAt ? toBusinessDate(b.actualCheckoutAt) : b.checkOut;
}

/** Việc phát sinh sau giờ chốt lịch của ngày hôm trước ⇒ cờ "bổ sung muộn" (BR-14). */
export function isLateAddition(serviceDate: DateString, now: Date, planDeadline: TimeString): boolean {
  return now.getTime() > businessInstant(addDays(serviceDate, -1), planDeadline).getTime();
}

const ms = (d: Date | null) => (d ? d.getTime() : null);

/**
 * Tính KẾ HOẠCH thay đổi việc dọn (chưa ghi gì). Hàm thuần, xác định và idempotent:
 * chạy lại trên trạng thái đã áp dụng ⇒ kế hoạch rỗng.
 *
 *  - CHECKOUT: mỗi booking còn giữ phòng, ngày dọn = ngày trả phòng (BR-03); same-day turnover có deadline.
 *  - VACANT_REFRESH: trước booking kế tiếp có khoảng trống ≥ ngưỡng đêm mà phòng CHƯA sạch và chưa có việc CHECKOUT sắp dọn (BR-04).
 *  - STAYOVER và job tạo tay: không bao giờ do hệ thống tạo/hủy.
 */
export function generateJobs(input: {
  rooms: readonly GenRoom[];
  bookings: readonly GenBooking[];
  /** Lần dọn gần nhất của từng phòng (từ lịch sử dọn). */
  lastCleanedAt: ReadonlyMap<string, Date>;
  existingJobs: readonly ExistingJob[];
  settings: GenSettings;
  now: Date;
}): JobPlan {
  const { rooms, bookings, lastCleanedAt, existingJobs, settings, now } = input;
  const today = toBusinessDate(now);
  const plan: JobPlan = { inserts: [], updates: [], cancels: [], warnings: [] };

  const liveByKey = new Map<string, ExistingJob>();
  const userCancelled = new Set<string>();
  for (const j of existingJobs) {
    if (LIVE.has(j.status) || j.status === "completed") liveByKey.set(j.dedupeKey, j);
    else if (j.status === "cancelled" && j.cancelledByUser) userCancelled.add(j.dedupeKey);
  }
  const isPending = (key: string) => {
    const j = liveByKey.get(key);
    return j !== undefined && LIVE.has(j.status);
  };

  const desired = new Map<string, JobInsert>();

  for (const room of rooms) {
    if (room.status === "retired") continue;
    const rb = bookings
      .filter((b) => b.roomId === room.id && holdsRoom(b.status))
      .sort((a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : a.checkOut < b.checkOut ? -1 : a.checkOut > b.checkOut ? 1 : a.id < b.id ? -1 : 1));

    // --- CHECKOUT ---
    for (const b of rb) {
      const serviceDate = checkoutServiceDate(b);
      if (serviceDate < today) continue; // đã qua: không sinh việc mới (việc cũ chưa xong vẫn nằm đó)
      const nextSameDay = rb.find((o) => o.id !== b.id && o.checkIn === serviceDate);
      const deadlineAt = nextSameDay ? sameDayTurnoverDeadline(serviceDate, nextSameDay.checkIn, nextSameDay.checkInTime ?? settings.standardCheckIn) : null;
      const key = `checkout:${b.id}`;
      desired.set(key, {
        roomId: room.id,
        jobType: "checkout",
        serviceDate,
        earliestStartAt: earliestStartAtCheckout({
          serviceDate,
          standardCheckOutTime: b.checkOutTime ?? settings.standardCheckOut,
          staffStartTime: settings.staffStart,
          actualCheckoutAt: b.actualCheckoutAt,
          lateCheckoutUntil: b.lateCheckoutUntil,
        }),
        deadlineAt,
        sourceBookingId: b.id,
        dedupeKey: key,
        estimatedMinutes: room.defaultCleanMinutes,
        sameDayTurnover: nextSameDay !== undefined,
        isLateAddition: isLateAddition(serviceDate, now, settings.planDeadline),
      });
    }

    // --- VACANT_REFRESH (chỉ phòng đang hoạt động) ---
    if (room.status !== "active") continue;
    const last = lastCleanedAt.get(room.id) ?? null;
    rb.forEach((n, i) => {
      if (n.checkIn < today) return;
      let prev: GenBooking | undefined;
      for (const p of rb.slice(0, i)) if (!prev || p.checkOut > prev.checkOut) prev = p;
      const gap = prev ? vacantNights(prev.checkOut, n.checkIn) : Number.POSITIVE_INFINITY;
      if (gap < settings.vacantThresholdNights) return;
      const prevInstant = prev ? (prev.actualCheckoutAt ?? businessInstant(prev.checkOut, prev.checkOutTime ?? settings.standardCheckOut)) : null;
      const clean = last !== null && (prevInstant === null || last.getTime() >= prevInstant.getTime());
      if (clean) return;
      // Việc CHECKOUT của booking trước sẽ dọn phòng ⇒ không cần refresh. Việc bị người dùng hủy thì KHÔNG tính (sẽ không có ai dọn).
      const prevKey = prev ? `checkout:${prev.id}` : null;
      if (prevKey && ((desired.has(prevKey) && !userCancelled.has(prevKey)) || isPending(prevKey))) return;
      const serviceDate = addDays(n.checkIn, -1) < today ? today : addDays(n.checkIn, -1);
      const key = `refresh:${room.id}:${n.id}`;
      desired.set(key, {
        roomId: room.id,
        jobType: "vacant_refresh",
        serviceDate,
        earliestStartAt: earliestStartAtVacant(serviceDate, settings.staffStart),
        deadlineAt: businessInstant(n.checkIn, n.checkInTime ?? settings.standardCheckIn),
        sourceBookingId: n.id,
        dedupeKey: key,
        estimatedMinutes: room.defaultCleanMinutes,
        sameDayTurnover: false,
        isLateAddition: isLateAddition(serviceDate, now, settings.planDeadline),
      });
    });
  }

  // ---------- So với việc đã có ----------
  for (const [key, want] of desired) {
    const ex = liveByKey.get(key);
    if (!ex) {
      if (!userCancelled.has(key)) plan.inserts.push(want);
      continue;
    }
    if (ex.status === "completed") continue;
    const differs =
      ex.serviceDate !== want.serviceDate || ms(ex.earliestStartAt) !== ms(want.earliestStartAt) ||
      ms(ex.deadlineAt) !== ms(want.deadlineAt) || ex.sameDayTurnover !== want.sameDayTurnover;
    if (!differs) continue;
    if (EDITABLE.has(ex.status)) {
      plan.updates.push({ id: ex.id, expectedVersion: ex.version, serviceDate: want.serviceDate, earliestStartAt: want.earliestStartAt, deadlineAt: want.deadlineAt, sameDayTurnover: want.sameDayTurnover });
    } else {
      plan.warnings.push(`Việc dọn đã giao (${key}) nhưng lịch/giờ của booking đã đổi; cần kiểm tra và báo lại nhân viên.`);
    }
  }

  for (const ex of existingJobs) {
    if (ex.origin !== "system" || !LIVE.has(ex.status) || desired.has(ex.dedupeKey) || ex.serviceDate < today) continue;
    if (EDITABLE.has(ex.status)) {
      plan.cancels.push({
        id: ex.id,
        expectedVersion: ex.version,
        reason: ex.type === "checkout" ? "Booking đã hủy hoặc thay đổi nên không còn cần dọn." : "Phòng đã sạch hoặc lịch khách đã đổi nên không cần dọn thêm.",
      });
    } else {
      plan.warnings.push(`Việc dọn đã giao (${ex.dedupeKey}) không còn cần thiết theo lịch booking; cần kiểm tra và báo lại nhân viên.`);
    }
  }

  plan.inserts.sort((a, b) => (a.serviceDate < b.serviceDate ? -1 : a.serviceDate > b.serviceDate ? 1 : a.dedupeKey < b.dedupeKey ? -1 : 1));
  return plan;
}

/** Chuyển kế hoạch sang JSON (snake_case) đúng với hàm public.apply_job_plan. */
export function jobPlanToRpcPayload(plan: JobPlan) {
  return {
    inserts: plan.inserts.map((i) => ({
      room_id: i.roomId, job_type: i.jobType, service_date: i.serviceDate, earliest_start_at: i.earliestStartAt.toISOString(),
      deadline_at: i.deadlineAt ? i.deadlineAt.toISOString() : null, source_booking_id: i.sourceBookingId, dedupe_key: i.dedupeKey,
      estimated_minutes: i.estimatedMinutes, same_day_turnover: i.sameDayTurnover, is_late_addition: i.isLateAddition,
    })),
    updates: plan.updates.map((u) => ({
      id: u.id, expected_version: u.expectedVersion, service_date: u.serviceDate,
      earliest_start_at: u.earliestStartAt ? u.earliestStartAt.toISOString() : null,
      deadline_at: u.deadlineAt ? u.deadlineAt.toISOString() : null, same_day_turnover: u.sameDayTurnover,
    })),
    cancels: plan.cancels.map((c) => ({ id: c.id, expected_version: c.expectedVersion, reason: c.reason })),
  };
}
