export default function Brand({ light = false, compact = false }) {
  return (
    <div className="flex items-center gap-3">
      <div
        className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-xs ${
          light
            ? "bg-gradient-to-br from-teal-500 to-teal-700 text-white ring-1 ring-white/20"
            : "bg-gradient-to-br from-navy-900 to-navy-700 text-white ring-1 ring-navy-900/10"
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M12 2.5 4.5 6v6.2c0 4.5 3.2 8.5 7.5 9.3 4.3-.8 7.5-4.8 7.5-9.3V6L12 2.5Z" strokeLinejoin="round" />
          <path d="m8.8 12.1 2.1 2.1 4.4-4.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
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
