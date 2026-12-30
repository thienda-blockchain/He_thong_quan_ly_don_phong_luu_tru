import Link from "next/link";
import { JOB_TYPE_LABEL } from "../../../domain/cleaning/labels";
import { groupRoomsByBuilding } from "../../../domain/rooms";
import { addDays, assertDate, formatDateVi, toBusinessDate, weekdayShortVi } from "../../../domain/time";
import { formatTimeVi } from "../../../lib/format";
import { requireAccess } from "../../../server/auth/session";
import { listRooms } from "../../../server/bookings/queries";
import { listJobsForDate, listOverdueJobs, type JobRow } from "../../../server/cleaning/queries";
import { ActionForm } from "../../../components/booking/action-form";
import { JobStatusChip } from "../../../components/cleaning/chips";
import { cancelJobAction, completeJobAction, regenerateAction } from "./actions";
import { CreateJobForm } from "./create-job-form";

type SP = Promise<Record<string, string | string[] | undefined>>;

function JobCard({ job, roomLabel, now }: { job: JobRow; roomLabel: string; now: Date }) {
  const open = job.status === "pending_assignment" || job.status === "assigned";
  const start = job.earliest_start_at ? new Date(job.earliest_start_at) : null;
  const today = toBusinessDate(now) === job.service_date;
  const ready = start !== null && now >= start;
  const hidden = (
    <>
      <input type="hidden" name="id" value={job.id} />
      <input type="hidden" name="expectedVersion" value={job.version} />
    </>
  );
  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-28 font-semibold">{roomLabel}</span>
        <span className="text-sm">{JOB_TYPE_LABEL[job.job_type]}</span>
        <span className="text-xs text-slate-500">· {job.estimated_minutes} phút</span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {job.same_day_turnover && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">⚠ Khách mới đến trong ngày</span>}
          {job.is_late_addition && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">＋ Bổ sung muộn</span>}
          {job.origin === "manual" && <span className="rounded-full border border-slate-300 px-2 py-0.5 text-xs text-slate-700">Tạo tay</span>}
          <JobStatusChip status={job.status} />
        </span>
      </div>
      <p className="text-sm text-slate-600">
        {start && (today && ready ? <span className="font-medium text-green-700">Dọn ngay được (từ {formatTimeVi(start)})</span> : <span>Bắt đầu từ {formatTimeVi(start)}{today ? " — chờ khách trả phòng" : ""}</span>)}
        {job.deadline_at && <span className="font-medium text-red-700"> · Phải xong trước {formatTimeVi(job.deadline_at)}</span>}
        {job.source_booking_id && (
          <>
            {" · "}
            <Link href={`/bookings/${job.source_booking_id}`} className="underline">Xem booking</Link>
          </>
        )}
      </p>
      {job.special_notes && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm">📝 {job.special_notes}</p>}
      {open && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1 font-medium text-slate-700">Thao tác</summary>
          <div className="grid gap-4 pt-2 sm:grid-cols-2">
            <ActionForm action={completeJobAction} submitLabel="Đã dọn xong">
              {hidden}
              <label className="block">
                <span className="mb-1 block font-medium">Ghi chú (tùy chọn)</span>
                <input name="note" maxLength={500} className="h-11 w-full rounded-lg border border-slate-300 px-3" />
              </label>
            </ActionForm>
            <ActionForm action={cancelJobAction} submitLabel="Hủy việc" tone="danger">
              {hidden}
              <label className="block">
                <span className="mb-1 block font-medium">Lý do hủy</span>
                <input name="reason" required minLength={3} maxLength={500} className="h-11 w-full rounded-lg border border-slate-300 px-3" />
              </label>
            </ActionForm>
          </div>
        </details>
      )}
    </li>
  );
}

export default async function JobsPage({ searchParams }: { searchParams: SP }) {
  await requireAccess("/jobs");
  const now = new Date();
  const today = toBusinessDate(now);
  const raw = (await searchParams).date;
  const asked = Array.isArray(raw) ? raw[0] : raw;
  let date = today;
  if (asked) {
    try {
      assertDate(asked);
      date = asked;
    } catch {
      /* dùng hôm nay */
    }
  }

  const [rooms, jobs, overdue] = await Promise.all([listRooms(), listJobsForDate(date), date === today ? listOverdueJobs(today) : Promise.resolve([])]);
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const groups = groupRoomsByBuilding(rooms).map((g) => ({ ...g, jobs: jobs.filter((j) => g.rooms.some((r) => r.id === j.room_id)) })).filter((g) => g.jobs.length > 0);
  const unassigned = jobs.filter((j) => j.status === "pending_assignment").length;
  const turnovers = jobs.filter((j) => j.same_day_turnover).length;
  const minutes = jobs.reduce((sum, j) => sum + j.estimated_minutes, 0);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold">Lịch dọn</h1>
        <Link href={`/jobs?date=${addDays(date, -1)}`} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">◀</Link>
        <form method="get" className="flex items-center gap-2">
          <input type="date" name="date" defaultValue={date} className="h-10 rounded-lg border border-slate-300 px-2" />
          <button type="submit" className="h-10 rounded-lg border border-slate-300 px-3 text-sm">Xem</button>
        </form>
        <Link href={`/jobs?date=${addDays(date, 1)}`} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">▶</Link>
        <Link href="/jobs" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Hôm nay</Link>
      </div>

      <section className="space-y-2">
        <p className="text-lg font-semibold">
          {weekdayShortVi(date)}, {formatDateVi(date)}: {jobs.length} việc · {unassigned} chưa giao · {turnovers} phòng có khách mới trong ngày · ≈ {minutes} phút dọn
        </p>
        <p className="text-sm text-slate-600">Công suất 2 nhân viên: 480 phút (chưa tính thời gian di chuyển giữa tòa). Việc phân công cho nhân viên làm ở giai đoạn sau.</p>
        <ActionForm action={regenerateAction} submitLabel="Tính lại lịch dọn" />
        <p className="text-xs text-slate-500">Lịch dọn tự cập nhật khi booking đổi; nút này dùng khi cần chắc chắn.</p>
      </section>

      {overdue.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold text-red-800">⚠ Việc các ngày trước chưa hoàn thành ({overdue.length})</h2>
          <ul className="divide-y divide-red-200 rounded-xl border border-red-300 bg-white">
            {overdue.map((j) => (
              <div key={j.id}>
                <p className="px-4 pt-3 text-xs font-medium text-red-800">Ngày {formatDateVi(j.service_date)}</p>
                <JobCard job={j} roomLabel={roomById.get(j.room_id)?.label ?? "Phòng ?"} now={now} />
              </div>
            ))}
          </ul>
        </section>
      )}

      {groups.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-600">Không có việc dọn nào trong ngày này.</p>
      ) : (
        groups.map((g) => (
          <section key={g.buildingName}>
            <h2 className="mb-2 text-lg font-semibold">{g.buildingName}</h2>
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
              {g.jobs.map((j) => <JobCard key={j.id} job={j} roomLabel={roomById.get(j.room_id)?.label ?? "Phòng ?"} now={now} />)}
            </ul>
          </section>
        ))
      )}

      <section>
        <h2 className="mb-1 text-xl font-bold">Tạo việc dọn tay</h2>
        <p className="mb-3 text-sm text-slate-600">Dùng cho khách ở dài ngày yêu cầu dọn giữa kỳ, hoặc cần dọn một phòng trống bất kỳ lúc nào. Việc dọn sau trả phòng do hệ thống tự tạo.</p>
        <CreateJobForm rooms={rooms} defaultDate={date < today ? today : date} />
      </section>
    </div>
  );
}
