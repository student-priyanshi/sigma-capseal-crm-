import {
  BarChart3,
  CalendarClock,
  Contact,
  LayoutDashboard,
  LogOut,
  MessagesSquare,
  Settings,
  Sparkles,
  Users,
  UserRound,
  MessageCircle,
  X,
} from "lucide-react";
import Brand from "./Brand";
import { computeKpis, initials } from "../lib/leads";
import { useCrm } from "../context/CrmData";

export const NAV = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, group: "Overview" },
  { id: "leads", label: "Leads", icon: Contact, group: "Pipeline" },
  { id: "conversations", label: "Conversations", icon: MessagesSquare, group: "Pipeline" },
  { id: "whatsapp", label: "WhatsApp Inbox", icon: MessageCircle, group: "Pipeline" },
  { id: "followups", label: "Follow-ups", icon: CalendarClock, group: "Pipeline" },
  { id: "ai", label: "AI Intelligence", icon: Sparkles, group: "Intelligence" },
  { id: "reports", label: "Reports & Analytics", icon: BarChart3, group: "Intelligence" },
  { id: "team", label: "Sales Team", icon: Users, admin: true, group: "Workspace" },
  { id: "profile", label: "My Profile", icon: UserRound, group: "Workspace" },
  { id: "settings", label: "Settings", icon: Settings, group: "Workspace" },
];

const GROUPS = ["Overview", "Pipeline", "Intelligence", "Workspace"];

export function pageMeta(id, isAdmin) {
  const copy = {
    dashboard: [
      isAdmin ? "Executive Dashboard" : "My Sales Dashboard",
      isAdmin
        ? "Company-wide pipeline, team conversion, and live deal momentum."
        : "Your assigned leads, follow-up priorities, and conversion metrics.",
    ],
    leads: [
      "Leads Management",
      isAdmin ? "Search, filter, and inspect every lead record in the CRM." : "Manage and inspect leads assigned to you.",
    ],
    team: ["Sales Team", "Provision team access, roles, and active account status."],
    profile: ["My Profile", "Manage your contact details and connected communication accounts."],
    conversations: ["Customer Conversations", "Unified customer context, contact details, and reply history."],
    whatsapp: ["WhatsApp Inbox", "Live WhatsApp conversations for your connected number. Chats are cleared when this session ends."],
    followups: ["Follow-ups", "Prioritized schedule of overdue, today, and upcoming actions."],
    ai: ["AI Intelligence", "AI-powered sales assistants and pipeline intelligence readiness."],
    reports: [
      "Reports & Analytics",
      isAdmin ? "Revenue pipeline breakdown, stage distribution, and CSV export." : "Performance analytics from your assigned pipeline.",
    ],
    settings: ["Settings", "Account profile, authentication security, and API diagnostics."],
  };
  const [title, subtitle] = copy[id] || copy.dashboard;
  return { title, subtitle };
}

export default function Sidebar({ page, isAdmin, me, open, onNavigate, onClose, onLogout }) {
  const { leads } = useCrm();
  const kpis = leads ? computeKpis(leads) : null;
  const visibleNav = NAV.filter((item) => !item.admin || isAdmin);

  function badgeFor(id) {
    if (!kpis) return null;
    if (id === "leads" && kpis.total > 0) return { text: String(kpis.total), tone: "neutral" };
    if (id === "followups" && kpis.pending > 0) return { text: String(kpis.pending), tone: "alert" };
    return null;
  }

  return (
    <>
      {open && (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-navy-950/60 backdrop-blur-[1px] lg:hidden"
          aria-label="Close menu"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/10 bg-gradient-to-b from-navy-950 via-navy-900 to-navy-950 text-slate-200 transition-transform duration-200 lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4.5">
          <Brand light />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="sidebar-scroll flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="Primary">
          {GROUPS.map((group) => {
            const items = visibleNav.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-slate-400/80 uppercase">
                  {group}
                </p>
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = page === item.id;
                    const badge = badgeFor(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onNavigate(item.id)}
                        aria-current={active ? "page" : undefined}
                        className={`group relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${
                          active
                            ? "bg-white/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                            : "text-slate-300 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        {active && (
                          <span
                            className="absolute top-1.5 bottom-1.5 left-0 w-1 rounded-r-full bg-teal-400"
                            aria-hidden="true"
                          />
                        )}
                        <Icon
                          className={`h-4 w-4 shrink-0 transition ${
                            active ? "text-teal-300" : "text-slate-400 group-hover:text-slate-200"
                          }`}
                        />
                        <span className="flex-1 truncate">{item.label}</span>
                        {badge && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                              badge.tone === "alert"
                                ? "bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/30"
                                : "bg-white/10 text-slate-300"
                            }`}
                          >
                            {badge.text}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-white/10 bg-navy-950/60 p-4">
          <div className="flex items-center gap-3">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-600/25 text-xs font-bold text-teal-200 ring-1 ring-teal-400/30">
              {initials(me.name)}
              <span
                className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full bg-teal-400 ring-2 ring-navy-950"
                aria-hidden="true"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{me.name}</p>
              <p className="truncate text-xs text-slate-400">{me.email}</p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="inline-flex rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-teal-200">
              {me.role}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
