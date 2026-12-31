export default function Brand({ light = false, compact = false }) {
  return (
    <div className="flex items-center gap-3">
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-xs ring-1 ${
          light ? "ring-white/25" : "ring-navy-900/10"
        }`}
      >
        <img src="/sigma-capseal-mark.png" alt="" className="h-full w-full rounded-lg object-contain" />
      </div>
      {!compact && (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className={`font-display truncate text-base font-bold tracking-tight ${light ? "text-white" : "text-navy-900"}`}>
              Sigma CapSeal
            </p>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${
                light ? "bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/30" : "bg-teal-50 text-teal-800 ring-1 ring-teal-700/15"
              }`}
            >
              CRM
            </span>
          </div>
          <p className={`truncate text-[11px] font-medium ${light ? "text-slate-400" : "text-slate-500"}`}>
            AI Revenue Platform · Phase 3
          </p>
        </div>
      )}
    </div>
  );
}
