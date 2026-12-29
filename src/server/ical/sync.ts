import { createHash } from "node:crypto";
import { IcalError, parseIcal } from "../../domain/ical/parser";
import {
  assertNotSuspiciouslyEmpty,
  reconcile,
  type ExistingBlock,
  type ExistingBooking,
  type SyncPlan,
} from "../../domain/ical/reconcile";
import { addDays, toBusinessDate } from "../../domain/time";
import { FeedFetchError } from "./fetch-feed";

export interface FeedRecord {
  id: string;
  roomId: string;
  isActive: boolean;
}

export interface RunInfo {
  httpStatus: number;
  eventsSeen: number;
  payloadHash: string;
}

/** Cổng truy cập dữ liệu (cài đặt thật dùng Supabase; test dùng bản giả trong bộ nhớ). */
export interface SyncStore {
  getFeed(feedId: string): Promise<FeedRecord | null>;
  getFeedUrl(feedId: string): Promise<string | null>;
  /** Booking/khoảng chặn của feed có ngày check-out từ `sinceDate` trở đi (booking đã xong từ lâu không cần đối soát). */
  loadExisting(feedId: string, sinceDate: string): Promise<{ bookings: ExistingBooking[]; blocks: ExistingBlock[] }>;
  applyPlan(feedId: string, plan: SyncPlan, run: RunInfo): Promise<Record<string, number>>;
  recordFailure(feedId: string, status: "error" | "rejected", httpStatus: number | null, message: string): Promise<void>;
}

export class SyncConflictError extends Error {}

export type Fetcher = (url: string) => Promise<{ status: number; text: string }>;

export interface SyncOutcome {
  feedId: string;
  status: "ok" | "error" | "rejected" | "skipped";
  message: string;
  counts?: Record<string, number>;
  warnings?: string[];
}

/** Một lần đồng bộ cho một phòng. KHÔNG ném lỗi: lỗi nào cũng được ghi lại và trả về dưới dạng kết quả. */
export async function syncFeed(
  deps: { store: SyncStore; fetcher: Fetcher; now?: Date },
  feedId: string,
): Promise<SyncOutcome> {
  const { store, fetcher } = deps;
  const today = toBusinessDate(deps.now ?? new Date());
  const fail = async (status: "error" | "rejected", httpStatus: number | null, message: string): Promise<SyncOutcome> => {
    try {
      await store.recordFailure(feedId, status, httpStatus, message);
    } catch {
      /* không để lỗi ghi nhận làm hỏng cả đợt đồng bộ */
    }
    return { feedId, status, message };
  };

  const feed = await store.getFeed(feedId);
  if (!feed) return { feedId, status: "skipped", message: "Không tìm thấy liên kết đồng bộ." };
  if (!feed.isActive) return { feedId, status: "skipped", message: "Đồng bộ đang tắt cho phòng này." };
  const url = await store.getFeedUrl(feedId);
  if (!url) return fail("error", null, "Chưa có đường dẫn iCal.");

  let fetched: { status: number; text: string };
  try {
    fetched = await fetcher(url);
  } catch (e) {
    if (e instanceof FeedFetchError) return fail("error", e.httpStatus, e.message);
    return fail("error", null, "Không tải được lịch Airbnb.");
  }

  try {
    const { events } = parseIcal(fetched.text);
    const existing = await store.loadExisting(feedId, addDays(today, -60));
    assertNotSuspiciouslyEmpty(events, existing.bookings, today);
    const plan = reconcile({ events, existingBookings: existing.bookings, existingBlocks: existing.blocks, today });
    const payloadHash = createHash("sha256").update(fetched.text).digest("hex");
    const counts = await store.applyPlan(feedId, plan, { httpStatus: fetched.status, eventsSeen: events.length, payloadHash });
    return { feedId, status: "ok", message: "Đồng bộ thành công.", counts, warnings: plan.warnings };
  } catch (e) {
    if (e instanceof IcalError) return fail("rejected", fetched.status, e.message);
    if (e instanceof SyncConflictError) return fail("error", fetched.status, "Dữ liệu thay đổi trong lúc đồng bộ; sẽ tự thử lại ở lần sau.");
    return fail("error", fetched.status, "Không ghi được kết quả đồng bộ.");
  }
}

export async function syncAll(
  deps: { store: SyncStore; fetcher: Fetcher; now?: Date },
  feedIds: readonly string[],
): Promise<SyncOutcome[]> {
  const out: SyncOutcome[] = [];
  for (const id of feedIds) out.push(await syncFeed(deps, id)); // lần lượt từng phòng, tránh dồn dập lên Airbnb
  return out;
}
