import { CalendarClock, Cpu, User } from "lucide-react";
import { field, followUpTiming, formatDate, formatMoney, pipelineGroups, salespersonName, stageValueTotals } from "../lib/leads";
import { useCrm } from "../context/CrmData";
import StatusBadge from "./StatusBadge";

const STAGES = [
  { key: "open", label: "Open", accent: "border-t-slate-400", pill: "bg-slate-200/70 text-slate-700" },
  { key: "qualified", label: "Qualified", accent: "border-t-cyan-600", pill: "bg-cyan-100/80 text-cyan-900" },
  { key: "won", label: "Won", accent: "border-t-teal-600", pill: "bg-teal-100/80 text-teal-900" },
  { key: "lost", label: "Lost", accent: "border-t-rose-500", pill: "bg-rose-100/80 text-rose-800" },
];

export default function Pipeline({ leads, onOpen }) {
  const { users, me, isAdmin } = useCrm();
  const groups = pipelineGroups(leads);
  const totals = stageValueTotals(leads);

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {STAGES.map(({ key, label, accent, pill }) => {
        const items = groups[key];
        const stageAmount = totals[key];
        return (
          <section key={key} className={`flex flex-col rounded-xl border border-slate-200/90 border-t-4 ${accent} bg-slate-50/70 p-3`}>
            <header className="mb-3 flex items-start justify-between gap-2 px-1 pt-0.5">
              <div>
                <h3 className="font-display text-sm font-bold text-navy-900">{label}</h3>
                <p className="text-[11px] font-medium text-slate-500 tabular-nums">
                  {stageAmount > 0 ? formatMoney(stageAmount) : "No quoted value"}
                </p>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${pill}`}>
                {items.length}
              </span>
            </header>

            <ul className="thin-scroll max-h-[26rem] space-y-2.5 overflow-y-auto pr-0.5">
              {items.length === 0 && (
                <li className="rounded-lg border border-dashed border-slate-200 bg-white/50 px-3 py-8 text-center text-xs text-slate-400">
                  No {label.toLowerCase()} leads
                </li>
              )}
              {items.map((lead) => {
                const timing = followUpTiming(lead);
                const model = field(lead, "Machine Model");
                const due = field(lead, "Next Follow-up Date");
                const owner = field(lead, "Assigned Salesperson");
                return (
                  <li key={field(lead, "Lead ID")}>
                    <button
                      type="button"
                      onClick={() => onOpen?.(lead)}
                      className="group w-full rounded-xl border border-slate-200/90 bg-white p-3.5 text-left shadow-xs transition hover:border-teal-600 hover:shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-navy-900 group-hover:text-teal-800">
                          {field(lead, "Company Name") || "Untitled company"}
                        </p>
                        <span className="shrink-0 text-xs font-bold text-navy-900 tabular-nums">
                          {formatMoney(field(lead, "Quotation Amount"))}
                        </span>
                      </div>

                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {field(lead, "Contact Person") || "No contact"}
                      </p>

                      {model && (
                        <p className="mt-2 inline-flex max-w-full items-center gap-1 truncate rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          <Cpu className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="truncate">{model}</span>
                        </p>
                      )}

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                        <StatusBadge status={field(lead, "Lead Status")} />
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                          {due && (
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                timing === "overdue"
                                  ? "text-rose-700"
                                  : timing === "today"
                                    ? "text-amber-700"
                                    : "text-slate-500"
                              }`}
                            >
                              <CalendarClock className="h-3 w-3" />
                              {formatDate(due)}
                            </span>
                          )}
                          {isAdmin && owner && (
                            <span className="inline-flex items-center gap-1 truncate" title={salespersonName(owner, users, me)}>
                              <User className="h-3 w-3 text-slate-400" />
                              <span className="max-w-16 truncate">{salespersonName(owner, users, me)}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
