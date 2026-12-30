"use client";

import { useActionState } from "react";
import { groupRoomsByBuilding, type RoomOption } from "../../../domain/rooms";
import { createManualJobAction, type ActionState } from "./actions";

const field = "h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base outline-none focus:border-slate-900";

export function CreateJobForm({ rooms, defaultDate }: { rooms: RoomOption[]; defaultDate: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createManualJobAction, {});
  const groups = groupRoomsByBuilding(rooms.filter((r) => r.status !== "retired"));
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Phòng</span>
        <select name="roomId" required defaultValue="" className={field}>
          <option value="" disabled>— Chọn phòng —</option>
          {groups.map((g) => (
            <optgroup key={g.buildingName} label={g.buildingName}>
              {g.rooms.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Loại việc</span>
        <select name="jobType" defaultValue="stayover" className={field}>
          <option value="stayover">Dọn giữa kỳ (khách đang ở yêu cầu)</option>
          <option value="vacant_refresh">Dọn phòng trống</option>
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Ngày dọn</span>
        <input type="date" name="serviceDate" required defaultValue={defaultDate} className={field} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Thời lượng (phút, để trống = mặc định của phòng)</span>
        <input name="minutes" inputMode="numeric" maxLength={3} className={field} />
      </label>
      <label className="block sm:col-span-2">
        <span className="mb-1 block text-sm font-medium">Ghi chú yêu cầu đặc biệt (tùy chọn)</span>
        <textarea name="notes" rows={2} maxLength={1000} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base outline-none focus:border-slate-900" />
      </label>
      <div className="sm:col-span-2">
        {state.error && <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">✕ {state.error}</p>}
        {state.ok && <p role="status" className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">✔ {state.message}</p>}
        <button type="submit" disabled={pending} className="h-12 rounded-lg bg-slate-900 px-6 font-semibold text-white disabled:opacity-60">
          {pending ? "Đang tạo…" : "Tạo việc dọn"}
        </button>
      </div>
    </form>
  );
}
