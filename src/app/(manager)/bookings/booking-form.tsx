"use client";

import { useActionState } from "react";
import { groupRoomsByBuilding, type RoomOption } from "../../../domain/rooms";
import { createBookingAction, updateBookingAction, type ActionState } from "./actions";

export interface BookingFormDefaults {
  roomId: string;
  source: "direct" | "phone";
  checkIn: string;
  checkOut: string;
  checkInTime: string;
  checkOutTime: string;
  guestName: string;
  guestCount: string;
  notes: string;
}

const field =
  "h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base outline-none focus:border-slate-900 disabled:bg-slate-100";

export function BookingForm({
  mode,
  rooms,
  isAdmin,
  defaults,
  id,
  version,
  scheduleLocked = false,
}: {
  mode: "create" | "edit";
  rooms: RoomOption[];
  isAdmin: boolean;
  defaults: BookingFormDefaults;
  id?: string;
  version?: number;
  /** Booking Airbnb: phòng và ngày do đồng bộ quản lý. */
  scheduleLocked?: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    mode === "create" ? createBookingAction : updateBookingAction,
    {},
  );
  const groups = groupRoomsByBuilding(rooms.filter((r) => r.status !== "retired" || r.id === defaults.roomId));

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      {mode === "edit" && (
        <>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="expectedVersion" value={version} />
        </>
      )}
      {scheduleLocked && (
        <>
          {/* ô bị khóa không gửi giá trị, nên gửi lại bằng ô ẩn */}
          <input type="hidden" name="roomId" value={defaults.roomId} />
          <input type="hidden" name="checkIn" value={defaults.checkIn} />
          <input type="hidden" name="checkOut" value={defaults.checkOut} />
        </>
      )}
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Phòng</span>
        <select name={scheduleLocked ? undefined : "roomId"} defaultValue={defaults.roomId} required disabled={scheduleLocked} className={field}>
          <option value="" disabled>
            — Chọn phòng —
          </option>
          {groups.map((g) => (
            <optgroup key={g.buildingName} label={g.buildingName}>
              {g.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                  {r.status === "maintenance" ? " (đang bảo trì)" : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {mode === "create" ? (
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Nguồn</span>
          <select name="source" defaultValue={defaults.source} className={field}>
            <option value="direct">Khách đặt trực tiếp</option>
            <option value="phone">Khách gọi điện</option>
          </select>
        </label>
      ) : (
        <div />
      )}
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Ngày check-in</span>
        <input type="date" name={scheduleLocked ? undefined : "checkIn"} defaultValue={defaults.checkIn} required disabled={scheduleLocked} className={field} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Ngày check-out</span>
        <input type="date" name={scheduleLocked ? undefined : "checkOut"} defaultValue={defaults.checkOut} required disabled={scheduleLocked} className={field} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Giờ check-in (tùy chọn, chuẩn 14:00)</span>
        <input type="time" name="checkInTime" defaultValue={defaults.checkInTime} className={field} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Giờ check-out (tùy chọn, chuẩn 11:00)</span>
        <input type="time" name="checkOutTime" defaultValue={defaults.checkOutTime} className={field} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Tên khách (tùy chọn)</span>
        <input name="guestName" maxLength={100} defaultValue={defaults.guestName} className={field} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Số khách (tùy chọn)</span>
        <input name="guestCount" inputMode="numeric" maxLength={2} defaultValue={defaults.guestCount} className={field} />
      </label>
      <label className="block sm:col-span-2">
        <span className="mb-1 block text-sm font-medium">Ghi chú (tùy chọn)</span>
        <textarea name="notes" maxLength={1000} rows={3} defaultValue={defaults.notes} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-slate-900" />
      </label>
      {isAdmin && !scheduleLocked && (
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-sm font-medium">Lý do ghi đè khi trùng lịch (chỉ Quản trị viên, để trống nếu không cần)</span>
          <input name="overrideReason" maxLength={500} className={field} />
        </label>
      )}
      <div className="sm:col-span-2">
        {state.error && (
          <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            ✕ {state.error}
          </p>
        )}
        {state.ok && (
          <p role="status" className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
            ✔ {state.message}
          </p>
        )}
        <button type="submit" disabled={pending} className="h-12 rounded-lg bg-slate-900 px-6 font-semibold text-white disabled:opacity-60">
          {pending ? "Đang lưu…" : mode === "create" ? "Tạo booking" : "Lưu thay đổi"}
        </button>
      </div>
    </form>
  );
}
