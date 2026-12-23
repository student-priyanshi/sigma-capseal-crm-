const ACCENTS = {
  teal: "bg-teal-50 text-teal-700 ring-teal-600/15",
  navy: "bg-slate-100 text-navy-900 ring-navy-900/10",
  cyan: "bg-cyan-50 text-cyan-700 ring-cyan-600/15",
  amber: "bg-amber-50 text-amber-700 ring-amber-600/15",
  rose: "bg-rose-50 text-rose-700 ring-rose-600/15",
};

export default function KpiCard({ icon: Icon, label, value, hint, badge, accent = "teal" }) {
  const iconTone = ACCENTS[accent] || ACCENTS.teal;
  return (
    <article className="card group p-5 transition hover:border-slate-300/90 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</p>
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${iconTone}`}>
          <Icon className="h-4.5 w-4.5" aria-hidden="true" />
        </div>
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <p className="font-display text-2xl font-bold tracking-tight text-navy-900 tabular-nums sm:text-[26px]">
          {value}
        </p>
        {badge ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
            {badge}
          </span>
        ) : null}
      </div>
      {hint ? <p className="mt-1.5 text-xs leading-5 text-slate-500">{hint}</p> : null}
    </article>
  );
}
