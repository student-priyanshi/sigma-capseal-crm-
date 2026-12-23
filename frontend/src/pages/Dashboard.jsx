import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  CircleDollarSign,
  MessagesSquare,
  Percent,
  Target,
  TimerReset,
  UserRound,
  Users,
  XCircle,
} from "lucide-react";
import KpiCard from "../components/KpiCard";
import Pipeline from "../components/Pipeline";
import { BarChart, ChartCard, DonutChart, HorizontalBarChart, LineChart } from "../components/Charts";
import { EmptyState, PageSkeleton } from "../components/Feedback";
import StatusBadge, { TimingBadge } from "../components/StatusBadge";
import { useCrm } from "../context/CrmData";
import {
  bucketOverview,
  computeKpis,
  field,
  followUpTiming,
  formatDate,
  formatMoney,
  formatPercent,
  monthlyTrend,
  parseDate,
  pipelineValueSummary,
  recentLeads,
  salesPerformance,
  salespersonBars,
  salespersonName,
  statusDistribution,
} from "../lib/leads";

export default function Dashboard() {
  const { leads, users, me, isAdmin, initialLoading, error, openRecord } = useCrm();
  if (initialLoading) return <PageSkeleton />;
  if (error && leads.length === 0) return null;

  const kpis = computeKpis(leads);
  const values = pipelineValueSummary(leads);
  const salespeople = isAdmin ? users.filter((user) => user.role === "Salesperson") : [];
  const activeSalespeople = salespeople.filter((user) => user.active).length;
  const prefix = isAdmin ? "" : "My ";

  const cards = [
    {
      icon: Target,
      label: `${prefix}Total Leads`,
      value: kpis.total,
      badge: values.totalValue > 0 ? formatMoney(values.totalValue) : null,
      hint: isAdmin ? "All active & closed records" : "Assigned to your pipeline",
      accent: "navy",
    },
    {
      icon: UserRound,
      label: `${prefix}Open Leads`,
      value: kpis.open,
      badge: values.open > 0 ? formatMoney(values.open) : null,
      hint: "Awaiting qualification",
      accent: "navy",
    },
    {
      icon: BadgeCheck,
      label: `${prefix}Qualified Leads`,
      value: kpis.qualified,
      badge: values.qualified > 0 ? formatMoney(values.qualified) : null,
      hint: "Qualified opportunities",
      accent: "cyan",
    },
    {
      icon: CircleDollarSign,
      label: `${prefix}Won Deals`,
      value: kpis.won,
      badge: values.won > 0 ? formatMoney(values.won) : null,
      hint: "Closed won revenue",
      accent: "teal",
    },
    {
      icon: XCircle,
      label: `${prefix}Lost Deals`,
      value: kpis.lost,
      badge: values.lost > 0 ? formatMoney(values.lost) : null,
      hint: "Closed lost opportunities",
      accent: "rose",
    },
    ...(isAdmin
      ? [
          {
            icon: Users,
            label: "Total Salespeople",
            value: salespeople.length,
            badge: `${activeSalespeople} active`,
            hint: "Provisioned sales team seats",
            accent: "navy",
          },
        ]
      : []),
    {
      icon: TimerReset,
      label: "Pending Follow-ups",
      value: kpis.pending,
      hint: "Due today or overdue",
      accent: kpis.pending > 0 ? "amber" : "teal",
    },
    {
      icon: Percent,
      label: `${prefix}Conversion Rate`,
      value: formatPercent(kpis.conversion),
      hint: kpis.total ? `${kpis.won} won out of ${kpis.total} leads` : "No leads yet",
      accent: "teal",
    },
  ];

  const upcoming = leads
    .filter((lead) => ["overdue", "today", "upcoming"].includes(followUpTiming(lead)))
    .sort(
      (a, b) =>
        (parseDate(field(a, "Next Follow-up Date"))?.getTime() || 0) -
        (parseDate(field(b, "Next Follow-up Date"))?.getTime() || 0)
    );
  const trend = monthlyTrend(leads);
  const performance = salesPerformance(leads, users, me, isAdmin);
  const distribution = statusDistribution(leads);
  const team = isAdmin ? salespersonBars(leads, users, me) : [];
  const replies = recentLeads(leads.filter((lead) => field(lead, "Latest Customer Reply")), 4);
  const recent = recentLeads(leads, 5);

  return (
    <div className="space-y-6">
      {/* Executive Welcome & Pipeline Value Summary Bar */}
      <section className="card flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-white via-white to-teal-50/40 px-5 py-4">
        <div>
          <p className="text-xs font-semibold tracking-wider text-teal-700 uppercase">
            {isAdmin ? "Executive Overview" : "Personal Pipeline"}
          </p>
          <h2 className="font-display mt-0.5 text-lg font-bold text-navy-900">
            Welcome back, {me.name}
          </h2>
          <p className="text-xs text-slate-500">
            {isAdmin
              ? `Monitoring ${kpis.total} total leads across ${salespeople.length} salesperson account${salespeople.length === 1 ? "" : "s"}.`
              : `Tracking ${kpis.total} lead${kpis.total === 1 ? "" : "s"} assigned to you with ${kpis.pending} pending follow-up${kpis.pending === 1 ? "" : "s"}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3 sm:border-t-0 sm:pt-0">
          <div>
            <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Active Pipeline</p>
            <p className="font-display text-base font-bold text-navy-900 tabular-nums">
              {values.activeValue > 0 ? formatMoney(values.activeValue) : "—"}
            </p>
          </div>
          <div className="h-8 w-px bg-slate-200" aria-hidden="true" />
          <div>
            <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Won Revenue</p>
            <p className="font-display text-base font-bold text-teal-700 tabular-nums">
              {values.won > 0 ? formatMoney(values.won) : "—"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              window.location.hash = "leads";
            }}
            className="btn-ghost px-3 py-1.5 text-xs font-semibold"
          >
            View all leads
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* KPI Grid */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <KpiCard key={card.label} {...card} />
        ))}
      </section>

      {leads.length === 0 ? (
        <div className="card">
          <EmptyState title={isAdmin ? "No leads in the CRM yet" : "No leads assigned to you yet"}>
            {isAdmin
              ? "Live KPIs, charts, and pipeline views populate automatically once lead rows are present in the connected Google Sheet."
              : "Leads assigned to your user ID by an administrator will appear here automatically."}
          </EmptyState>
        </div>
      ) : (
        <>
          {/* Analytics Charts */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-navy-900">
                {isAdmin ? "Pipeline & Performance Analytics" : "My Performance Analytics"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  window.location.hash = "reports";
                }}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline"
              >
                Open full reports
              </button>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <ChartCard title="Leads Overview" subtitle="Count of leads across Open, Qualified, Won, and Lost stages.">
                <BarChart data={bucketOverview(leads)} />
              </ChartCard>
              <ChartCard title="Sales Performance" subtitle={performance.subtitle}>
                <BarChart data={performance.data} />
              </ChartCard>
              <ChartCard title="Lead Status Distribution" subtitle="Exact distribution of Lead Status values.">
                <DonutChart data={distribution} />
              </ChartCard>
              <ChartCard
                title="Monthly Conversion Trends"
                subtitle={
                  trend.points.length
                    ? "Monthly lead intake compared against deals currently marked Won."
                    : "Created At timestamps are missing, so monthly trends cannot be plotted."
                }
              >
                {trend.points.length ? (
                  <LineChart points={trend.points} />
                ) : (
                  <p className="py-8 text-center text-sm text-slate-500">
                    {trend.undated} lead{trend.undated === 1 ? "" : "s"} lack a Created At date.
                  </p>
                )}
                {trend.points.length > 0 && trend.undated > 0 && (
                  <p className="mt-2 text-xs text-slate-500">
                    Note: {trend.undated} lead{trend.undated === 1 ? "" : "s"} without a Created At date are excluded.
                  </p>
                )}
              </ChartCard>
            </div>
          </section>

          {isAdmin && (
            <ChartCard
              title="Salesperson Performance"
              subtitle="Win rate percentage (won deals divided by assigned leads per salesperson)."
            >
              {team.length ? (
                <HorizontalBarChart data={team} suffix="%" />
              ) : (
                <p className="py-4 text-sm text-slate-500">No leads have been assigned to salespeople yet.</p>
              )}
            </ChartCard>
          )}

          {/* Pipeline Board */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-navy-900">
                {isAdmin ? "Lead Pipeline" : "My Lead Pipeline"}
              </h2>
              <span className="text-xs text-slate-500">Click any deal card to inspect details</span>
            </div>
            <Pipeline leads={leads} onOpen={(lead) => openRecord("leads", field(lead, "Lead ID"))} />
          </section>

          {/* Operational Activity Feed */}
          <section className="grid gap-4 xl:grid-cols-3">
            <article className="card flex flex-col p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-navy-900">
                  {isAdmin ? "Recent Lead Updates" : "My Recent Activities"}
                </h2>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                  From lead records
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">Latest records ordered by Updated At timestamp.</p>
              <ul className="mt-4 divide-y divide-slate-100">
                {recent.map((lead) => (
                  <li key={field(lead, "Lead ID")}>
                    <button
                      type="button"
                      className="group flex w-full items-start justify-between gap-3 py-3 text-left"
                      onClick={() => openRecord("leads", field(lead, "Lead ID"))}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-navy-900 group-hover:text-teal-700">
                          {field(lead, "Company Name") || "Untitled company"}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {field(lead, "Next Action") || "No next action noted"}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] font-medium text-slate-400 tabular-nums">
                        {formatDate(field(lead, "Updated At"))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </article>

            <article className="card flex flex-col p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-navy-900">
                  {isAdmin ? "Recent Customer Replies" : "My Customer Conversations"}
                </h2>
                <MessagesSquare className="h-4 w-4 text-teal-700" />
              </div>
              <p className="mt-1 text-xs text-slate-500">Latest replies captured on visible lead records.</p>
              {replies.length === 0 ? (
                <p className="mt-6 text-sm text-slate-500">No customer replies stored on leads yet.</p>
              ) : (
                <ul className="mt-4 space-y-2.5">
                  {replies.map((lead) => (
                    <li key={field(lead, "Lead ID")}>
                      <button
                        type="button"
                        className="w-full rounded-xl border border-slate-200/90 bg-slate-50/50 p-3 text-left transition hover:border-teal-600 hover:bg-white"
                        onClick={() => openRecord("conversations", field(lead, "Lead ID"))}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-navy-900">
                            {field(lead, "Company Name") || "Untitled company"}
                          </span>
                          <StatusBadge status={field(lead, "Lead Status")} />
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-slate-600">
                          {field(lead, "Latest Customer Reply")}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>

            <article className="card flex flex-col p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-navy-900">Upcoming Follow-ups</h2>
                <CalendarClock className="h-4 w-4 text-teal-700" />
              </div>
              <p className="mt-1 text-xs text-slate-500">Open leads ordered by Next Follow-up Date.</p>
              {upcoming.length === 0 ? (
                <p className="mt-6 text-sm text-slate-500">No scheduled follow-up dates on open leads.</p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-100">
                  {upcoming.slice(0, 5).map((lead) => {
                    const timing = followUpTiming(lead);
                    return (
                      <li key={field(lead, "Lead ID")}>
                        <button
                          type="button"
                          onClick={() => openRecord("leads", field(lead, "Lead ID"))}
                          className="group flex w-full items-start justify-between gap-3 py-3 text-left"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-navy-900 group-hover:text-teal-700">
                              {field(lead, "Company Name") || "Untitled"}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {field(lead, "Next Action") || "No action noted"}
                              {isAdmin ? ` · ${salespersonName(field(lead, "Assigned Salesperson"), users, me)}` : ""}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="mb-1 text-xs font-semibold text-navy-900 tabular-nums">
                              {formatDate(field(lead, "Next Follow-up Date"))}
                            </p>
                            <TimingBadge timing={timing} />
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </article>
          </section>
        </>
      )}
    </div>
  );
}
