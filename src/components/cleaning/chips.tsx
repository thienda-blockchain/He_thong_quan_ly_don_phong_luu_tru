import { CLEANING_STATUS_LABEL, JOB_STATUS_LABEL, OCCUPANCY_LABEL, type CleaningStatus, type Occupancy } from "../../domain/cleaning/labels";
import type { JobStatus } from "../../domain/cleaning/generate";

const CLEANING_STYLE: Record<CleaningStatus, { icon: string; cls: string }> = {
  clean: { icon: "✔", cls: "bg-green-100 text-green-800" },
  dirty: { icon: "⚠", cls: "bg-orange-100 text-orange-800" },
  unknown: { icon: "?", cls: "border border-dashed border-slate-400 bg-white text-slate-700" },
  in_progress: { icon: "▶", cls: "bg-violet-100 text-violet-800" },
  occupied: { icon: "●", cls: "bg-slate-100 text-slate-700" },
};
const OCC_STYLE: Record<Occupancy, string> = {
  occupied: "bg-blue-100 text-blue-800",
  vacant: "bg-slate-100 text-slate-700",
  blocked: "bg-slate-300 text-slate-800",
};
const JOB_STYLE: Record<JobStatus, { icon: string; cls: string }> = {
  pending_assignment: { icon: "⚠", cls: "bg-orange-100 text-orange-800" },
  assigned: { icon: "✎", cls: "bg-sky-100 text-sky-800" },
  sent: { icon: "➤", cls: "bg-blue-100 text-blue-800" },
  accepted: { icon: "✓", cls: "bg-emerald-100 text-emerald-800" },
  rejected: { icon: "✕", cls: "bg-red-100 text-red-800" },
  in_progress: { icon: "▶", cls: "bg-violet-100 text-violet-800" },
  completed: { icon: "✔", cls: "bg-green-100 text-green-800" },
  cancelled: { icon: "⊘", cls: "bg-slate-200 text-slate-700" },
};
const base = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium";

export function CleaningChip({ status }: { status: CleaningStatus }) {
  const s = CLEANING_STYLE[status];
  return (
    <span className={`${base} ${s.cls}`}>
      <span aria-hidden>{s.icon}</span>
      {CLEANING_STATUS_LABEL[status]}
    </span>
  );
}
export function OccupancyChip({ occupancy }: { occupancy: Occupancy }) {
  return <span className={`${base} ${OCC_STYLE[occupancy]}`}>{OCCUPANCY_LABEL[occupancy]}</span>;
}
export function JobStatusChip({ status }: { status: JobStatus }) {
  const s = JOB_STYLE[status];
  return (
    <span className={`${base} ${s.cls}`}>
      <span aria-hidden>{s.icon}</span>
      {JOB_STATUS_LABEL[status]}
    </span>
  );
}
