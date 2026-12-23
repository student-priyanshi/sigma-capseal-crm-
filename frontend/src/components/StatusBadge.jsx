import { classifyStatus } from "../lib/leads";

const TONES = {
  open: {
    pill: "bg-slate-100 text-slate-700 ring-slate-200",
    dot: "bg-slate-500",
  },
  qualified: {
    pill: "bg-cyan-50 text-cyan-800 ring-cyan-200/80",
    dot: "bg-cyan-600",
  },
  won: {
    pill: "bg-teal-50 text-teal-800 ring-teal-200/80",
    dot: "bg-teal-600",
  },
  lost: {
    pill: "bg-rose-50 text-rose-700 ring-rose-200/80",
    dot: "bg-rose-500",
  },
};

export default function StatusBadge({ status }) {
  const label = String(status || "").trim() || "Open";
  const tone = TONES[classifyStatus(label)];
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 truncate rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${tone.pill}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} aria-hidden="true" />
      <span className="truncate">{label}</span>
    </span>
  );
}

export function TimingBadge({ timing }) {
  const config = {
    overdue: { label: "Overdue", cls: "bg-rose-50 text-rose-700 ring-rose-200", dot: "bg-rose-500" },
    today: { label: "Due today", cls: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
    upcoming: { label: "Upcoming", cls: "bg-teal-50 text-teal-800 ring-teal-200", dot: "bg-teal-600" },
    none: { label: "No date", cls: "bg-slate-100 text-slate-600 ring-slate-200", dot: "bg-slate-400" },
    closed: { label: "Closed", cls: "bg-slate-100 text-slate-500 ring-slate-200", dot: "bg-slate-400" },
  }[timing] || { label: "—", cls: "bg-slate-100 text-slate-600 ring-slate-200", dot: "bg-slate-400" };

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${config.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${config.dot}`} aria-hidden="true" />
      {config.label}
    </span>
  );
}

export function AccountBadge({ active }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        active ? "bg-teal-50 text-teal-800 ring-teal-200/80" : "bg-slate-100 text-slate-600 ring-slate-200"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-teal-600" : "bg-slate-400"}`} aria-hidden="true" />
      {active ? "Active" : "Disabled"}
    </span>
  );
}

export function RoleBadge({ role }) {
  const admin = role === "Admin";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        admin ? "bg-navy-900 text-white" : "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200"
      }`}
    >
      {role}
    </span>
  );
}
