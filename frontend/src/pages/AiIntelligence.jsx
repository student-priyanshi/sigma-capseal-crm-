import { useMemo, useState } from "react";
import {
  Bot,
  Compass,
  Database,
  LineChart,
  ListChecks,
  Lock,
  MessageSquareText,
  PenLine,
  RotateCcw,
  Search,
  Sparkles,
} from "lucide-react";
import { InfoNotice, PageSkeleton } from "../components/Feedback";
import KpiCard from "../components/KpiCard";
import StatusBadge from "../components/StatusBadge";
import { useCrm } from "../context/CrmData";
import { classifyStatus, field, formatDate, formatMoney } from "../lib/leads";

const MODULES = [
  {
    id: "conversation_analyzer",
    title: "AI Conversation Analyzer",
    backendModule: "backend/ai_agents/conversation_analyzer",
    icon: MessageSquareText,
    dataSource: "Latest Customer Reply & Conversations tab",
    detail: "Analyzes stored email and WhatsApp threads to extract buyer intent, sentiment shifts, and key objections.",
  },
  {
    id: "followup_agent",
    title: "AI Follow-up Suggestions",
    backendModule: "backend/ai_agents/followup_agent",
    icon: ListChecks,
    dataSource: "Next Follow-up Date, Next Action & reply context",
    detail: "Proposes prioritized next touchpoints and timing recommendations based on engagement history.",
  },
  {
    id: "proposal_writer",
    title: "AI Message Generator",
    backendModule: "backend/ai_agents/proposal_writer",
    icon: PenLine,
    dataSource: "Machine Model, Quotation Amount & Customer Objection",
    detail: "Drafts tailored Email or WhatsApp follow-up messages for salesperson review prior to sending.",
  },
  {
    id: "sales_coach",
    title: "AI Sales Coach",
    backendModule: "backend/ai_agents/sales_coach",
    icon: Compass,
    dataSource: "Customer Objection, Lead Status & Quotation",
    detail: "Surfaces objection-handling guidance and negotiation prep tailored to the active deal.",
  },
  {
    id: "researcher",
    title: "AI Lead Research",
    backendModule: "backend/ai_agents/researcher",
    icon: Search,
    dataSource: "Company Name, Location & Machine Model",
    detail: "Enriches company profiles with packaging line context, industry footprint, and account notes.",
  },
  {
    id: "winback_agent",
    title: "AI Win-back Suggestions",
    backendModule: "backend/ai_agents/winback_agent",
    icon: RotateCcw,
    dataSource: "Lost deals & historical Customer Objection",
    detail: "Identifies re-engagement angles and timing triggers for closed-lost opportunities.",
  },
  {
    id: "forecaster",
    title: "AI Sales Forecasting",
    backendModule: "backend/ai_agents/forecaster",
    icon: LineChart,
    dataSource: "Pipeline stage, Quotation Amount & Expected PO Date",
    detail: "Projects expected monthly closures and weighted pipeline value from historical conversion patterns.",
  },
];

export default function AiIntelligence() {
  const { leads, initialLoading, error } = useCrm();
  const [selectedId, setSelectedId] = useState("");

  const stats = useMemo(() => {
    const list = leads || [];
    return {
      total: list.length,
      withReplyOrObjection: list.filter(
        (l) => field(l, "Latest Customer Reply") || field(l, "Customer Objection")
      ).length,
      lostDeals: list.filter((l) => classifyStatus(field(l, "Lead Status")) === "lost").length,
      withForecastFields: list.filter(
        (l) => field(l, "Quotation Amount") && field(l, "Expected PO Date")
      ).length,
    };
  }, [leads]);

  const selectedLead = useMemo(() => {
    const list = leads || [];
    if (!list.length) return null;
    return list.find((l) => field(l, "Lead ID") === selectedId) || list[0];
  }, [leads, selectedId]);

  if (initialLoading) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <InfoNotice title="AI Intelligence backend endpoints are not connected yet" badge="Backend Pending" tone="amber">
        The backend repository includes module folders under <code className="font-mono text-[11px]">backend/ai_agents/</code>, but no REST endpoints currently return AI insights, scores, or drafts. No synthetic AI recommendations are displayed here.
      </InfoNotice>

      {/* Real Data Readiness Metrics */}
      {!error && (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            icon={Database}
            label="Total Indexed Leads"
            value={stats.total}
            hint="Available records for AI processing"
            accent="navy"
          />
          <KpiCard
            icon={MessageSquareText}
            label="With Reply / Objection"
            value={stats.withReplyOrObjection}
            hint="Ready for Analyzer & Sales Coach"
            accent="teal"
          />
          <KpiCard
            icon={LineChart}
            label="Forecast-Ready Deals"
            value={stats.withForecastFields}
            hint="Have Quotation & Expected PO Date"
            accent="cyan"
          />
          <KpiCard
            icon={RotateCcw}
            label="Closed-Lost Pool"
            value={stats.lostDeals}
            hint="Eligible for Win-back analysis"
            accent="rose"
          />
        </section>
      )}

      {/* AI Modules Grid */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display flex items-center gap-2 text-base font-bold text-navy-900">
            <Sparkles className="h-4 w-4 text-teal-700" />
            AI Agent Suite
          </h2>
          <span className="text-xs text-slate-500">7 specialized sales intelligence agents</span>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {MODULES.map((item) => {
            const Icon = item.icon;
            return (
              <article
                key={item.id}
                className="card flex flex-col justify-between p-5 transition hover:border-slate-300"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-600/15">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                      <Lock className="h-3 w-3" />
                      Endpoint Pending
                    </span>
                  </div>
                  <h3 className="font-display mt-4 text-base font-bold text-navy-900">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-slate-600">{item.detail}</p>
                </div>

                <div className="mt-5 space-y-2 border-t border-slate-100 pt-3.5 text-xs">
                  <p className="text-slate-500">
                    <span className="font-semibold text-slate-700">CRM Input:</span> {item.dataSource}
                  </p>
                  <p className="truncate font-mono text-[11px] text-slate-400">{item.backendModule}</p>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Live Lead Context Preview for Future AI Runs */}
      {selectedLead && (
        <section className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-900 text-teal-300">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-navy-900">Lead Context Preview</h2>
                <p className="text-xs text-slate-500">
                  Inspect live fields on a lead that will be sent to AI agents once connected.
                </p>
              </div>
            </div>

            <select
              aria-label="Select lead for context preview"
              className="input w-full sm:w-72"
              value={field(selectedLead, "Lead ID")}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {leads.map((lead) => (
                <option key={field(lead, "Lead ID")} value={field(lead, "Lead ID")}>
                  {field(lead, "Company Name") || field(lead, "Lead ID")}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500 uppercase">Selected Opportunity</span>
                <StatusBadge status={field(selectedLead, "Lead Status")} />
              </div>
              <p className="mt-2 font-semibold text-navy-900">
                {field(selectedLead, "Company Name") || "Untitled"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Model: {field(selectedLead, "Machine Model") || "—"} · Quotation:{" "}
                {formatMoney(field(selectedLead, "Quotation Amount"))}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Expected PO: {formatDate(field(selectedLead, "Expected PO Date"))}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
              <span className="text-xs font-semibold text-slate-500 uppercase">Latest Customer Reply</span>
              <p className="mt-2 text-xs leading-5 text-slate-700">
                {field(selectedLead, "Latest Customer Reply") || "No reply recorded yet."}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
              <span className="text-xs font-semibold text-slate-500 uppercase">Objection & Next Action</span>
              <p className="mt-2 text-xs leading-5 text-slate-700">
                <span className="font-semibold text-navy-900">Objection:</span>{" "}
                {field(selectedLead, "Customer Objection") || "None"}
              </p>
              <p className="mt-1.5 text-xs leading-5 text-slate-700">
                <span className="font-semibold text-navy-900">Next Action:</span>{" "}
                {field(selectedLead, "Next Action") || "None"}
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
