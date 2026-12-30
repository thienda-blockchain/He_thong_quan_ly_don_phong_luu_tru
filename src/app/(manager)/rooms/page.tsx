import { groupRoomsByBuilding } from "../../../domain/rooms";
import { formatDateTimeVi } from "../../../lib/format";
import { requireAccess } from "../../../server/auth/session";
import { listRooms } from "../../../server/bookings/queries";
import { listRoomStatus } from "../../../server/cleaning/queries";
import { ActionForm } from "../../../components/booking/action-form";
import { CleaningChip, OccupancyChip } from "../../../components/cleaning/chips";
import { markRoomCleanAction, markUnknownRoomsCleanAction } from "./actions";

export default async function RoomsPage() {
  await requireAccess("/rooms");
  const [rooms, statuses] = await Promise.all([listRooms(), listRoomStatus()]);
  const byRoom = new Map(statuses.map((s) => [s.room_id, s]));
  const groups = groupRoomsByBuilding(rooms.filter((r) => r.status !== "retired"));
  const unknown = statuses.filter((s) => s.cleaning_status === "unknown" && s.operational_status !== "retired").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Trạng thái phòng</h1>
        <p className="mt-1 text-sm text-slate-600">
          Hai trạng thái tách biệt: <strong>có khách / trống</strong> và <strong>sạch / chưa dọn</strong>. Phòng trống chưa chắc đã sạch; “Chưa rõ” nghĩa là hệ thống chưa có ghi nhận dọn nào của phòng này.
        </p>
      </div>

      {unknown > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-semibold text-amber-900">{unknown} phòng chưa rõ đã sạch hay chưa</h2>
          <p className="mb-3 text-sm text-amber-900">
            Khi bắt đầu dùng hệ thống, hãy đi kiểm tra thực tế rồi xác lập các phòng hiện đã sạch. Nếu chưa làm, hệ thống sẽ coi các phòng này là chưa rõ và có thể tạo việc dọn trước khi khách đến.
          </p>
          <ActionForm action={markUnknownRoomsCleanAction} submitLabel={`Xác lập ${unknown} phòng là đã sạch`}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="confirm" className="mt-1 h-5 w-5" />
              Tôi đã kiểm tra thực tế và xác nhận các phòng này hiện đã sạch.
            </label>
          </ActionForm>
        </section>
      )}

      {groups.map((g) => (
        <section key={g.buildingName}>
          <h2 className="mb-2 text-lg font-semibold">{g.buildingName}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.rooms.map((r) => {
              const s = byRoom.get(r.id);
              return (
                <li key={r.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-bold">{r.code}</span>
                    {r.status === "maintenance" && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Bảo trì</span>}
                    <span className="ml-auto flex flex-wrap gap-1">
                      {s && <OccupancyChip occupancy={s.occupancy} />}
                      {s && <CleaningChip status={s.cleaning_status} />}
                    </span>
                  </div>
                  {s && (
                    <p className="text-xs text-slate-600">
                      Dọn lần cuối: {formatDateTimeVi(s.last_cleaned_at)} · Khách trả phòng gần nhất: {formatDateTimeVi(s.last_checkout_at)}
                      {s.open_jobs > 0 ? ` · ${s.open_jobs} việc đang mở` : ""}
                    </p>
                  )}
                  {s?.cleaning_status !== "occupied" && (
                    <details className="text-sm">
                      <summary className="cursor-pointer py-1 font-medium text-slate-700">Đánh dấu đã sạch</summary>
                      <ActionForm action={markRoomCleanAction} submitLabel="Phòng đã sạch">
                        <input type="hidden" name="roomId" value={r.id} />
                        <label className="block">
                          <span className="mb-1 block font-medium">Ghi chú (tùy chọn)</span>
                          <input name="note" maxLength={500} className="h-11 w-full rounded-lg border border-slate-300 px-3" />
                        </label>
                      </ActionForm>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
