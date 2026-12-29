import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { planToRpcPayload } from "../../domain/ical/plan-json";
import type { ExistingBlock, ExistingBooking, SyncPlan } from "../../domain/ical/reconcile";
import { SyncConflictError, type FeedRecord, type RunInfo, type SyncStore } from "./sync";

const feedRow = z.object({ id: z.string(), room_id: z.string(), is_active: z.boolean() });
const bookingRow = z.object({
  id: z.string(),
  external_uid: z.string().nullable(),
  external_ref: z.string().nullable(),
  check_in: z.string(),
  check_out: z.string(),
  status: z.enum(["confirmed", "checked_in", "checked_out", "cancelled", "no_show"]),
  version: z.number(),
  missing_count: z.number(),
  sync_cancelled: z.boolean(),
});
const blockRow = z.object({ external_uid: z.string(), start_date: z.string(), end_date: z.string() });

/** Cài đặt SyncStore bằng Supabase với khóa service_role (chỉ chạy ở máy chủ). */
export function createSupabaseSyncStore(admin: SupabaseClient): SyncStore {
  return {
    async getFeed(feedId): Promise<FeedRecord | null> {
      const { data, error } = await admin.from("ical_feeds").select("id, room_id, is_active").eq("id", feedId).maybeSingle();
      if (error) throw new Error("Không đọc được liên kết đồng bộ.");
      if (!data) return null;
      const r = feedRow.parse(data);
      return { id: r.id, roomId: r.room_id, isActive: r.is_active };
    },
    async getFeedUrl(feedId) {
      const { data, error } = await admin.from("ical_feed_secrets").select("url").eq("feed_id", feedId).maybeSingle();
      if (error) throw new Error("Không đọc được đường dẫn đồng bộ.");
      return data ? z.object({ url: z.string() }).parse(data).url : null;
    },
    async loadExisting(feedId, sinceDate) {
      const [b, k] = await Promise.all([
        admin
          .from("bookings")
          .select("id, external_uid, external_ref, check_in, check_out, status, version, missing_count, sync_cancelled")
          .eq("feed_id", feedId)
          .gte("check_out", sinceDate)
          .limit(2000),
        admin.from("room_blocks").select("external_uid, start_date, end_date").eq("feed_id", feedId).gte("end_date", sinceDate).limit(2000),
      ]);
      if (b.error || k.error) throw new Error("Không đọc được dữ liệu hiện có.");
      const bookings: ExistingBooking[] = z.array(bookingRow).parse(b.data).map((r) => ({
        id: r.id, uid: r.external_uid, reservationCode: r.external_ref, checkIn: r.check_in, checkOut: r.check_out,
        status: r.status, version: r.version, missingCount: r.missing_count, syncCancelled: r.sync_cancelled,
      }));
      const blocks: ExistingBlock[] = z.array(blockRow).parse(k.data).map((r) => ({ uid: r.external_uid, checkIn: r.start_date, checkOut: r.end_date }));
      return { bookings, blocks };
    },
    async applyPlan(feedId, plan: SyncPlan, run: RunInfo) {
      const { data, error } = await admin.rpc("apply_ical_sync", {
        p_feed_id: feedId,
        p_plan: planToRpcPayload(plan),
        p_run: { http_status: run.httpStatus, events_seen: run.eventsSeen, payload_hash: run.payloadHash },
      });
      if (error) {
        if (error.code === "HK412") throw new SyncConflictError();
        throw new Error("apply_ical_sync thất bại");
      }
      return z.record(z.string(), z.number()).parse(data);
    },
    async recordFailure(feedId, status, httpStatus, message) {
      const { error } = await admin.rpc("record_ical_sync_failure", {
        p_feed_id: feedId, p_status: status, p_http_status: httpStatus, p_error: message,
      });
      if (error) throw new Error("Không ghi được lỗi đồng bộ.");
    },
  };
}
