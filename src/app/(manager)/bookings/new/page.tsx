import Link from "next/link";
import { assertDate, addDays } from "../../../../domain/time";
import { requireAccess } from "../../../../server/auth/session";
import { listRooms } from "../../../../server/bookings/queries";
import { BookingForm } from "../booking-form";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function NewBookingPage({ searchParams }: { searchParams: SP }) {
  const me = await requireAccess("/bookings");
  const sp = await searchParams;
  const rooms = await listRooms();

  const roomId = rooms.find((r) => r.id === one(sp.room))?.id ?? "";
  let checkIn = "";
  let checkOut = "";
  const ci = one(sp.checkIn);
  if (ci) {
    try {
      assertDate(ci);
      checkIn = ci;
      checkOut = addDays(ci, 1);
    } catch {
      /* bỏ qua giá trị sai */
    }
  }

  return (
    <div className="space-y-6">
      <Link href="/bookings" className="text-sm text-slate-600 underline">
        ← Danh sách booking
      </Link>
      <h1 className="text-2xl font-bold">Thêm booking</h1>
      <p className="text-sm text-slate-600">
        Booking Airbnb được đồng bộ tự động (Giai đoạn sau). Booking khách đặt trực tiếp/gọi điện nhập ở đây.{" "}
        <strong>Nhớ chặn lịch tương ứng trên Airbnb</strong> để tránh khách khác đặt trùng.
      </p>
      <BookingForm
        mode="create"
        rooms={rooms}
        isAdmin={me.role === "admin"}
        defaults={{ roomId, source: "direct", checkIn, checkOut, checkInTime: "", checkOutTime: "", guestName: "", guestCount: "", notes: "" }}
      />
    </div>
  );
}
