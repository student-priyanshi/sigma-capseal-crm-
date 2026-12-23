import { useEffect, useState } from "react";
import { Menu, RefreshCw, Search, ShieldCheck, UserCheck } from "lucide-react";
import { useCrm } from "../context/CrmData";
import { initials } from "../lib/leads";
import QuickSearchModal from "./QuickSearchModal";

export default function Header({ title, subtitle, onMenu, onNavigate }) {
  const { load, refreshing, lastSyncedAt, isAdmin, me } = useCrm();
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const syncLabel = lastSyncedAt
    ? lastSyncedAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <button
            type="button"
            className="rounded-lg p-2 text-navy-900 hover:bg-slate-100 lg:hidden"
            onClick={onMenu}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1">
            <h1 className="font-display truncate text-lg font-bold tracking-tight text-navy-900 sm:text-xl">
              {title}
            </h1>
            <p className="truncate text-xs text-slate-500 sm:text-sm">{subtitle}</p>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-500 transition hover:border-slate-300 hover:bg-white hover:text-navy-900 md:inline-flex"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span className="text-xs font-medium">Quick search…</span>
              <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 ring-1 ring-slate-200">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="btn-ghost p-2 md:hidden"
              aria-label="Quick search"
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              type="button"
              className="btn-ghost px-3 py-1.5 text-xs sm:text-sm"
              onClick={load}
              disabled={refreshing}
              title={syncLabel ? `Last synced at ${syncLabel}` : "Refresh CRM data"}
            >
              <RefreshCw className={`h-3.5 w-3.5 text-teal-700 ${refreshing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">{refreshing ? "Syncing…" : syncLabel ? `Synced ${syncLabel}` : "Sync"}</span>
            </button>

            <div className="hidden items-center gap-2 rounded-lg border border-slate-200/90 bg-slate-50/80 py-1 pr-2.5 pl-1.5 xl:flex">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-navy-900 text-[11px] font-bold text-white">
                {initials(me.name)}
              </span>
              <span className="flex items-center gap-1 text-xs font-semibold text-navy-900">
                {isAdmin ? <ShieldCheck className="h-3.5 w-3.5 text-teal-700" /> : <UserCheck className="h-3.5 w-3.5 text-teal-700" />}
                {isAdmin ? "Admin" : "Sales"}
              </span>
            </div>
          </div>
        </div>
      </header>

      {searchOpen && (
        <QuickSearchModal
          onClose={() => setSearchOpen(false)}
          onNavigate={onNavigate}
        />
      )}
    </>
  );
}
