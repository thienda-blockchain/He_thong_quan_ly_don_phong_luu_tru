import Link from "next/link";
import { notFound } from "next/navigation";
import { SOURCE_LABEL } from "../../../../domain/booking-labels";
import { diffDays, formatDateVi } from "../../../../domain/time";
import { requireAccess } from "../../../../server/auth/session";
import { getBooking, listRooms } from "../../../../server/bookings/queries";
import { ActionForm } from "../../../../components/booking/action-form";
import { SourceChip, StatusChip } from "../../../../components/booking/chips";
import { BookingForm } from "../booking-form";
import { cancelBookingAction, checkInAction, checkOutAction, lateCheckoutAction } from "../actions";

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "");
const timeVi = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }).format(new Date(iso))
    : null;

export default async function BookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAccess("/bookings");
  const { id } = await params;
  const [booking, rooms] = await Promise.all([getBooking(id), listRooms()]);
  if (!booking) notFound();

  const room = rooms.find((r) => r.id === booking.room_id);
  const active = booking.status === "confirmed" || booking.status === "checked_in";
  const hidden = (
    <>
      <input type="hidden" name="id" value={booking.id} />
      <input type="hidden" name="expectedVersion" value={booking.version} />
    </>
  );

  return (
    <div className="space-y-8">
      <Link href="/bookings" className="text-sm text-slate-600 underline">
        ← Danh sách booking
      </Link>

      <header className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold">{room?.label ?? "Phòng ?"}</h1>
        <SourceChip source={booking.source} />
        <StatusChip status={booking.status} />
      </header>

      <dl className="grid gap-x-8 gap-y-3 rounded-xl border border-slate-200 bg-white p-5 text-sm sm:grid-cols-2">
        <div><dt className="text-slate-500">Check-in</dt><dd className="font-medium">{formatDateVi(booking.check_in)}{booking.check_in_time ? ` · ${hhmm(booking.check_in_time)}` : ""}</dd></div>
        <div><dt className="text-slate-500">Check-out</dt><dd className="font-medium">{formatDateVi(booking.check_out)}{booking.check_out_time ? ` · ${hhmm(booking.check_out_time)}` : ""} ({diffDays(booking.check_in, booking.check_out)} đêm)</dd></div>
        <div><dt className="text-slate-500">Khách</dt><dd className="font-medium">{booking.guest_name ?? "—"}{booking.guest_count ? ` · ${booking.guest_count} người` : ""}</dd></div>
        <div><dt className="text-slate-500">Nguồn</dt><dd className="font-medium">{SOURCE_LABEL[booking.source]}</dd></div>
        {booking.actual_checkout_at && <div><dt className="text-slate-500">Khách đã trả phòng lúc</dt><dd className="font-medium">{timeVi(booking.actual_checkout_at)}</dd></div>}
        {booking.late_checkout_until && <div><dt className="text-slate-500">Được trả muộn đến</dt><dd className="font-medium">{timeVi(booking.late_checkout_until)}</dd></div>}
        {booking.external_ref && <div><dt className="text-slate-500">Mã đặt chỗ Airbnb</dt><dd className="font-medium">{booking.external_ref}</dd></div>}
        {booking.notes && <div className="sm:col-span-2"><dt className="text-slate-500">Ghi chú</dt><dd className="whitespace-pre-wrap">{booking.notes}</dd></div>}
        {booking.cancel_reason && <div className="sm:col-span-2"><dt className="text-slate-500">Lý do hủy</dt><dd>{booking.cancel_reason}</dd></div>}
        {booking.conflict_override_reason && <div className="sm:col-span-2"><dt className="text-red-700">⚠ Quản trị viên đã ghi đè trùng lịch, lý do</dt><dd>{booking.conflict_override_reason}</dd></div>}
      </dl>

      {booking.source === "airbnb" && booking.missing_count > 0 && active && (
        <p role="alert" className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ⚠ Booking này không thấy trên lịch Airbnb ở {booking.missing_count} lần đồng bộ gần nhất. Nếu vắng thêm một lần nữa, hệ thống sẽ tự đánh dấu hủy. Hãy kiểm tra trên Airbnb.
        </p>
      )}

      {active ? (
        <section className="space-y-6">
          <h2 className="text-xl font-bold">Thao tác</h2>
          <div className="grid gap-6 sm:grid-cols-2">
            {booking.status === "confirmed" && (
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="mb-3 text-sm text-slate-600">Khách đã đến và nhận phòng.</p>
                <ActionForm action={checkInAction} submitLabel="Khách đã nhận phòng">{hidden}</ActionForm>
              </div>
            )}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="mb-3 text-sm text-slate-600">
                Ghi nhận giờ khách thực sự trả phòng (giờ hiện tại). Nhân viên dọn sẽ biết có thể vào dọn ngay.
              </p>
              <ActionForm action={checkOutAction} submitLabel="Khách đã trả phòng">{hidden}</ActionForm>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="mb-3 text-sm text-slate-600">
                Cho khách trả muộn trong ngày check-out ({formatDateVi(booking.check_out)}). Để trống rồi lưu để xóa.
              </p>
              <ActionForm action={lateCheckoutAction} submitLabel="Lưu giờ trả muộn">
                {hidden}
                <input type="hidden" name="checkOutDate" value={booking.check_out} />
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Cho trả muộn đến</span>
                  <input type="time" name="time" className="h-11 w-full rounded-lg border border-slate-300 px-3" />
                </label>
              </ActionForm>
            </div>
            {booking.status === "confirmed" && (
              <div className="rounded-xl border border-red-200 bg-white p-4">
                <p className="mb-3 text-sm text-slate-600">Hủy booking (bắt buộc ghi lý do). Việc hủy được lưu lịch sử, không xóa dữ liệu.</p>
                <ActionForm action={cancelBookingAction} submitLabel="Hủy booking" tone="danger">
                  {hidden}
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium">Lý do hủy</span>
                    <input name="reason" required minLength={3} maxLength={500} className="h-11 w-full rounded-lg border border-slate-300 px-3" />
                  </label>
                </ActionForm>
              </div>
            )}
          </div>

          <div>
            <h2 className="mb-1 text-xl font-bold">Sửa thông tin</h2>
            {booking.source === "airbnb" && (
              <p className="mb-3 text-sm text-slate-600">
                Phòng và ngày của booking Airbnb do đồng bộ quản lý nên không sửa tay; bạn vẫn sửa được ghi chú và thông tin khách.
              </p>
            )}
            <BookingForm
              mode="edit"
              id={booking.id}
              version={booking.version}
              rooms={rooms}
              isAdmin={me.role === "admin"}
              scheduleLocked={booking.source === "airbnb"}
              defaults={{
                roomId: booking.room_id,
                source: booking.source === "phone" ? "phone" : "direct",
                checkIn: booking.check_in,
                checkOut: booking.check_out,
                checkInTime: hhmm(booking.check_in_time),
                checkOutTime: hhmm(booking.check_out_time),
                guestName: booking.guest_name ?? "",
                guestCount: booking.guest_count ? String(booking.guest_count) : "",
                notes: booking.notes ?? "",
              }}
            />
          </div>
        </section>
      ) : (
        <p className="text-sm text-slate-600">Booking này không còn hiệu lực nên không thể thao tác thêm.</p>
      )}
    </div>
  );
}
