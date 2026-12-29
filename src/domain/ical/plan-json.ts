import type { SyncPlan } from "./reconcile";

/** Chuyển kế hoạch đồng bộ sang JSON (snake_case) đúng với hàm public.apply_ical_sync trong database. */
export function planToRpcPayload(plan: SyncPlan) {
  return {
    inserts: plan.bookingInserts.map((i) => ({ uid: i.uid, reservation_code: i.reservationCode, check_in: i.checkIn, check_out: i.checkOut })),
    updates: plan.bookingUpdates.map((u) => ({
      id: u.id, expected_version: u.expectedVersion, uid: u.uid, reservation_code: u.reservationCode,
      check_in: u.checkIn, check_out: u.checkOut, reactivate: u.reactivate,
    })),
    mark_missing: plan.markMissing.map((m) => ({ id: m.id, expected_version: m.expectedVersion })),
    cancels: plan.cancels.map((c) => ({ id: c.id, expected_version: c.expectedVersion })),
    block_upserts: plan.blockUpserts.map((b) => ({ uid: b.uid, check_in: b.checkIn, check_out: b.checkOut })),
    block_deletes: plan.blockDeletes,
  };
}
