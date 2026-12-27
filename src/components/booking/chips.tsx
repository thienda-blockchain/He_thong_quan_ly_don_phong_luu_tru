import {
  SOURCE_LABEL,
  STATUS_LABEL,
  type BookingSource,
  type BookingStatus,
} from "../../domain/booking-labels";

const STATUS_STYLE: Record<BookingStatus, { icon: string; cls: string }> = {
  confirmed: { icon: "●", cls: "bg-blue-100 text-blue-800" },
  checked_in: { icon: "▶", cls: "bg-violet-100 text-violet-800" },
  checked_out: { icon: "✔", cls: "bg-green-100 text-green-800" },
  cancelled: { icon: "⊘", cls: "bg-slate-200 text-slate-700" },
  no_show: { icon: "✕", cls: "bg-orange-100 text-orange-800" },
};

export function StatusChip({ status }: { status: BookingStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}>
      <span aria-hidden>{s.icon}</span>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function SourceChip({ source }: { source: BookingSource }) {
  return (
    <span className="inline-flex rounded-full border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700">
      {SOURCE_LABEL[source]}
    </span>
  );
}

export function ConflictBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">
      <span aria-hidden>⚠</span> Trùng lịch
    </span>
  );
}
