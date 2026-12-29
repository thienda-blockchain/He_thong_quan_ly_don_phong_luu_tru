import { MAX_ICAL_CHARS } from "../../domain/ical/parser";

export type FetchErrorKind = "blocked" | "http" | "network" | "timeout" | "too_large";

/** Lỗi tải lịch. Thông điệp KHÔNG chứa đường dẫn (đường dẫn iCal là bí mật). */
export class FeedFetchError extends Error {
  constructor(
    message: string,
    readonly kind: FetchErrorKind,
    readonly httpStatus: number | null = null,
  ) {
    super(message);
    this.name = "FeedFetchError";
  }
}

const HOST_RE = /(^|\.)airbnb\.[a-z]{2,}(\.[a-z]{2})?$/i;

/** Chỉ cho phép https tới tên miền Airbnb: chống SSRF (bắt máy chủ truy cập địa chỉ nội bộ/tùy ý). */
export function assertAllowedFeedUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new FeedFetchError("Liên kết không hợp lệ.", "blocked");
  }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443") || !HOST_RE.test(u.hostname)) {
    throw new FeedFetchError("Liên kết không thuộc Airbnb hoặc không an toàn.", "blocked");
  }
  return u;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface FetchOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
}

export async function fetchFeed(rawUrl: string, opts: FetchOptions = {}): Promise<{ status: number; text: string }> {
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((u, i) => fetch(u, i));
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const maxBytes = opts.maxBytes ?? MAX_ICAL_CHARS * 2;
  const maxRedirects = opts.maxRedirects ?? 3;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let url = assertAllowedFeedUrl(rawUrl);
    for (let hop = 0; hop <= maxRedirects; hop++) {
      let res: Response;
      try {
        res = await fetchImpl(url.toString(), {
          redirect: "manual",
          signal: controller.signal,
          headers: { Accept: "text/calendar", "User-Agent": "HousekeepingSync/1.0" },
        });
      } catch (e) {
        if (e instanceof FeedFetchError) throw e;
        if (controller.signal.aborted) throw new FeedFetchError("Hết thời gian chờ Airbnb.", "timeout");
        throw new FeedFetchError("Không kết nối được tới Airbnb.", "network");
      }
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new FeedFetchError("Airbnb chuyển hướng không hợp lệ.", "http", res.status);
        url = assertAllowedFeedUrl(new URL(loc, url).toString()); // kiểm tra lại từng bước chuyển hướng
        continue;
      }
      if (res.status !== 200) throw new FeedFetchError(`Airbnb trả lỗi HTTP ${res.status}.`, "http", res.status);
      return { status: res.status, text: await readLimited(res, maxBytes, controller.signal) };
    }
    throw new FeedFetchError("Airbnb chuyển hướng quá nhiều lần.", "http");
  } finally {
    clearTimeout(timer);
  }
}

async function readLimited(res: Response, maxBytes: number, signal: AbortSignal): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new FeedFetchError("Lịch Airbnb quá lớn.", "too_large");
      }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof FeedFetchError) throw e;
    throw new FeedFetchError(signal.aborted ? "Hết thời gian chờ Airbnb." : "Không đọc hết được lịch từ Airbnb.", signal.aborted ? "timeout" : "network");
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}
