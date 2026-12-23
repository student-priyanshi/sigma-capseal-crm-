import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Building2, Search, X } from "lucide-react";
import { useCrm } from "../context/CrmData";
import { field, formatMoney } from "../lib/leads";
import { NAV } from "./Sidebar";
import StatusBadge from "./StatusBadge";

export default function QuickSearchModal({ onClose, onNavigate }) {
  const { leads, isAdmin, openRecord } = useCrm();
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const allowedPages = useMemo(
    () =>
      NAV.filter((item) => !item.admin || isAdmin).filter((item) =>
        !query.trim() ? true : item.label.toLowerCase().includes(query.trim().toLowerCase())
      ),
    [isAdmin, query]
  );

  const matchingLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = leads || [];
    if (!q) return list.slice(0, 5);
    return list
      .filter((lead) =>
        ["Lead ID", "Company Name", "Contact Person", "Email", "Phone", "Machine Model", "Location"]
          .map((k) => field(lead, k))
          .join(" ")
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 8);
  }, [leads, query]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 sm:pt-24">
      <button type="button" className="absolute inset-0 bg-navy-950/50 backdrop-blur-[2px]" aria-label="Close search" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick search"
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            className="w-full bg-transparent text-sm text-navy-900 outline-none placeholder:text-slate-400"
            placeholder="Jump to a lead, company, contact, or CRM section…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
          <div className="p-3">
            <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              {query.trim() ? "Matching Leads" : "Recent Visible Leads"}
            </p>
            {matchingLeads.length === 0 ? (
              <p className="px-2 py-3 text-sm text-slate-500">No leads match “{query}”.</p>
            ) : (
              <ul className="space-y-1">
                {matchingLeads.map((lead) => {
                  const id = field(lead, "Lead ID");
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => {
                          openRecord("leads", id);
                          onClose();
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-50"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                            <Building2 className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-navy-900">
                              {field(lead, "Company Name") || "Untitled company"}
                            </p>
                            <p className="truncate text-xs text-slate-500">
                              {field(lead, "Contact Person") || "No contact"}
                              {field(lead, "Machine Model") ? ` · ${field(lead, "Machine Model")}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="hidden text-xs font-medium text-slate-600 tabular-nums sm:inline">
                            {formatMoney(field(lead, "Quotation Amount"))}
                          </span>
                          <StatusBadge status={field(lead, "Lead Status")} />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {allowedPages.length > 0 && (
            <div className="p-3">
              <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Navigate To
              </p>
              <ul className="grid gap-1 sm:grid-cols-2">
                {allowedPages.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (onNavigate) onNavigate(item.id);
                          else window.location.hash = item.id;
                          onClose();
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-teal-50/70 hover:text-teal-900"
                      >
                        <span className="flex items-center gap-2">
                          <Icon className="h-4 w-4 text-teal-700" />
                          {item.label}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
