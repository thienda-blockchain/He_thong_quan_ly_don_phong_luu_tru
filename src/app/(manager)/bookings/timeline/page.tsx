import Link from "next/link";
import { Fragment } from "react";
import { findConflictingIds } from "../../../../domain/booking";
import { holdsRoom } from "../../../../domain/booking-labels";
import { groupRoomsByBuilding } from "../../../../domain/rooms";
import { addDays, assertDate, dateRange, toBusinessDate, weekdayShortVi } from "../../../../domain/time";
import { requireAccess } from "../../../../server/auth/session";
import { listBlocks, listBookings, listRooms, type BookingRow } from "../../../../server/bookings/queries";

type SP = Promise<Record<string, string | string[] | undefined>>;
const DAYS = 14;

function parseFrom(v: string | string[] | undefined, fallback: string): string {
  const s = Array.isArray(v) ? v[0] : v;
  if (!s) return fallback;
  try {
    assertDate(s);
    return s;
  } catch {
    return fallback;
  }
}

const CELL: Record<BookingRow["status"], string> = {
  confirmed: "bg-blue-200 text-blue-900",
  checked_in: "bg-violet-300 text-violet-950",
  checked_out: "bg-green-200 text-green-900",
  cancelled: "",
  no_show: "",
};

export default async function TimelinePage({ searchParams }: { searchParams: SP }) {
  await requireAccess("/bookings");
  const today = toBusinessDate(new Date());
  const from = parseFrom((await searchParams).from, today);
  const days = dateRange(from, DAYS);
  const last = days[days.length - 1]!;

  const [rooms, bookings, blocks] = await Promise.all([listRooms(), listBookings({ from, to: last }), listBlocks(from, last)]);
  const active = bookings.filter((b) => holdsRoom(b.status));
  const conflicts = findConflictingIds(
    active.map((b) => ({ id: b.id, roomId: b.room_id, checkIn: b.check_in, checkOut: b.check_out, holdsRoom: true })),
  );
  const groups = groupRoomsByBuilding(rooms.filter((r) => r.status !== "retired"));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/bookings" className="text-sm text-slate-600 underline">← Danh sách</Link>
        <h1 className="mr-auto text-2xl font-bold">Lịch theo phòng</h1>
        <Link href={`/bookings/timeline?from=${addDays(from, -DAYS)}`} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">◀ Trước</Link>
        <Link href="/bookings/timeline" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Hôm nay</Link>
        <Link href={`/bookings/timeline?from=${addDays(from, DAYS)}`} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Sau ▶</Link>
      </div>
      <p className="text-sm text-slate-600">
        Ô màu = phòng có khách trong đêm đó. Bấm ô màu để xem booking, bấm ô trống để tạo booking mới. “↗” = ngày khách trả phòng. Viền đỏ = trùng lịch. “⛔” = chủ nhà chặn lịch trên Airbnb.
      </p>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-max border-collapse text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-white px-3 py-2 text-left">Phòng</th>
              {days.map((d) => (
                <th key={d} className={`px-1 py-2 text-center font-medium ${d === today ? "bg-yellow-100" : ""}`}>
                  <div>{weekdayShortVi(d)}</div>
                  <div className="text-slate-500">{d.slice(8)}/{d.slice(5, 7)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.buildingName}>
                <tr>
                  <td colSpan={DAYS + 1} className="bg-slate-100 px-3 py-1 font-semibold">{g.buildingName}</td>
                </tr>
                {g.rooms.map((r) => {
                  const mine = active.filter((b) => b.room_id === r.id);
                  const myBlocks = blocks.filter((k) => k.roomId === r.id);
                  return (
                    <tr key={r.id} className="border-t border-slate-100">
                      <th className="sticky left-0 z-10 whitespace-nowrap bg-white px-3 py-1 text-left font-medium">{r.code}</th>
                      {days.map((d) => {
                        const covering = mine.filter((b) => b.check_in <= d && d < b.check_out);
                        const leaving = mine.find((b) => b.check_out === d);
                        const first = covering[0];
                        const bad = covering.some((b) => conflicts.has(b.id));
                        const isStart = first && (first.check_in === d || d === from);
                        const box = "block h-9 w-11 overflow-hidden text-ellipsis whitespace-nowrap px-1 leading-9";
                        if (first) {
                          return (
                            <td key={d} className="p-0.5">
                              <Link
                                href={`/bookings/${first.id}`}
                                className={`${box} rounded ${CELL[first.status]} ${bad ? "ring-2 ring-red-600" : ""}`}
                                title={first.guest_name ?? undefined}
                              >
                                {isStart ? (first.guest_name ?? "●").slice(0, 5) : ""}
                              </Link>
                            </td>
                          );
                        }
                        if (myBlocks.some((k) => k.startDate <= d && d < k.endDate)) {
                          return (
                            <td key={d} className="p-0.5">
                              <span className={`${box} cursor-not-allowed rounded bg-slate-300 text-center text-slate-600`} title="Chủ nhà chặn lịch trên Airbnb">⛔</span>
                            </td>
                          );
                        }
                        return (
                          <td key={d} className="p-0.5">
                            <Link href={`/bookings/new?room=${r.id}&checkIn=${d}`} className={`${box} rounded border border-dashed border-slate-200 text-center text-slate-400 hover:bg-slate-50`}>
                              {leaving ? "↗" : ""}
                            </Link>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
