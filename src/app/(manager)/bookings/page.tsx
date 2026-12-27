import Link from "next/link";
import { findConflictingIds } from "../../../domain/booking";
import { BOOKING_STATUSES, holdsRoom, STATUS_LABEL } from "../../../domain/booking-labels";
import { addDays, assertDate, diffDays, formatDateVi, toBusinessDate } from "../../../domain/time";
import { requireAccess } from "../../../server/auth/session";
import { listBookings, listRooms } from "../../../server/bookings/queries";
import { ConflictBadge, SourceChip, StatusChip } from "../../../components/booking/chips";

type SP = Promise<Record<string, string | string[] | undefined>>;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}
function validDate(v: string | undefined, fallback: string): string {
  if (!v) return fallback;
  try {
    assertDate(v);
    return v;
  } catch {
    return fallback;
  }
}

export default async function BookingsPage({ searchParams }: { searchParams: SP }) {
  await requireAccess("/bookings");
  const sp = await searchParams;
  const today = toBusinessDate(new Date());
  const from = validDate(one(sp.from), addDays(today, -7));
  const to = validDate(one(sp.to), addDays(today, 60));
  const statusParam = one(sp.status);
  const status = BOOKING_STATUSES.find((s) => s === statusParam);
  const roomParam = one(sp.room);

  const [rooms, bookings] = await Promise.all([
    listRooms(),
    listBookings({ from, to, status, roomId: roomParam }),
  ]);
  const roomLabel = new Map(rooms.map((r) => [r.id, r.label]));
  const conflicts = findConflictingIds(
    bookings.map((b) => ({ id: b.id, roomId: b.room_id, checkIn: b.check_in, checkOut: b.check_out, holdsRoom: holdsRoom(b.status) })),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold">Booking</h1>
        <Link href="/bookings/timeline" className="rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium">
          Xem theo phòng
        </Link>
        <Link href="/bookings/new" className="rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white">
          + Thêm booking
        </Link>
      </div>

      <form className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-5" method="get">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Từ ngày</span>
          <input type="date" name="from" defaultValue={from} className="h-11 w-full rounded-lg border border-slate-300 px-2" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Đến ngày</span>
          <input type="date" name="to" defaultValue={to} className="h-11 w-full rounded-lg border border-slate-300 px-2" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Trạng thái</span>
          <select name="status" defaultValue={status ?? ""} className="h-11 w-full rounded-lg border border-slate-300 px-2">
            <option value="">Tất cả</option>
            {BOOKING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Phòng</span>
          <select name="room" defaultValue={roomParam ?? ""} className="h-11 w-full rounded-lg border border-slate-300 px-2">
            <option value="">Tất cả</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-11 self-end rounded-lg border border-slate-300 bg-white font-medium">
          Lọc
        </button>
      </form>

      {conflicts.size > 0 && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
          ⚠ Có {conflicts.size} booking đang trùng lịch trong khoảng này. Hãy xử lý các booking có nhãn “Trùng lịch”.
        </p>
      )}

      {bookings.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-600">
          Không có booking nào trong khoảng này.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {bookings.map((b) => (
            <li key={b.id}>
              <Link href={`/bookings/${b.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4 hover:bg-slate-50">
                <span className="w-28 font-semibold">{roomLabel.get(b.room_id) ?? "Phòng ?"}</span>
                <span className="text-sm">
                  {formatDateVi(b.check_in)} → {formatDateVi(b.check_out)}{" "}
                  <span className="text-slate-500">({diffDays(b.check_in, b.check_out)} đêm)</span>
                </span>
                <span className="min-w-0 flex-1 truncate text-sm text-slate-600">
                  {b.guest_name ?? "(chưa có tên khách)"}
                  {b.guest_count ? ` · ${b.guest_count} khách` : ""}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  {conflicts.has(b.id) && <ConflictBadge />}
                  <SourceChip source={b.source} />
                  <StatusChip status={b.status} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
