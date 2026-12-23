import { useMemo, useState } from "react";
import { Calendar, CircleDollarSign, Download, Percent, Target, TrendingUp } from "lucide-react";
import { BarChart, ChartCard, DonutChart, HorizontalBarChart, LineChart } from "../components/Charts";
import DataTable from "../components/DataTable";
import { EmptyState, PageSkeleton } from "../components/Feedback";
import KpiCard from "../components/KpiCard";
import { useCrm } from "../context/CrmData";
import {
  bucketOverview,
  classifyStatus,
  computeKpis,
  downloadText,
  field,
  formatMoney,
  formatPercent,
  leadsToCsv,
  moneyNumber,
  monthlyTrend,
  parseDate,
  pipelineValueSummary,
  salespersonBars,
  salespersonName,
  statusDistribution,
} from "../lib/leads";

export default function Reports() {
  const { leads, users, me, isAdmin, initialLoading, error } = useCrm();
  const [month, setMonth] = useState("all");
  const trend = useMemo(() => monthlyTrend(leads || []), [leads]);

  const filtered = useMemo(() => {
    if (month === "all") return leads || [];
    return (leads || []).filter((lead) => {
      const date = parseDate(field(lead, "Created At"));
      if (!date) return false;
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      return key === month;
    });
  }, [leads, month]);

  if (initialLoading) return <PageSkeleton />;
  if (error && (!leads || leads.length === 0)) return null;

  const kpis = computeKpis(filtered);
  const values = pipelineValueSummary(filtered);

  const rows = ["open", "qualified", "won", "lost"].map((bucket) => {
    const items = filtered.filter((lead) => classifyStatus(field(lead, "Lead Status")) === bucket);
    const amount = items.reduce((sum, lead) => sum + moneyNumber(field(lead, "Quotation Amount")), 0);
    return { bucket, count: items.length, amount };
  });

  const teamRows = isAdmin
    ? salespersonBars(filtered, users, me).map((item) => ({ ...item, name: item.label }))
    : [];

  return (
    <div className="space-y-6">
      {/* Filter & Export Bar */}
      <div className="card flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Calendar className="h-4 w-4 text-teal-700" />
          <label htmlFor="report-month" className="text-sm font-medium text-slate-700">
            Created Month
          </label>
          <select
            id="report-month"
            className="input w-auto min-w-44"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          >
            <option value="all">All months</option>
            {trend.points.map((point) => (
              <option key={point.key} value={point.key}>
                {point.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          className="btn"
          disabled={!filtered.length}
          onClick={() => downloadText(`sigma-capseal-leads-${month}.csv`, leadsToCsv(filtered, users, me))}
        >
          <Download className="h-4 w-4" />
          Export CSV ({filtered.length})
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState title="No leads in this period">
            {leads.length ? "Select another month filter to view analytics." : "Analytics populate once leads exist in the CRM."}
          </EmptyState>
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard icon={Target} label="Leads in Period" value={kpis.total} hint="Matching selected period" accent="navy" />
            <KpiCard
              icon={CircleDollarSign}
              label="Total Quoted Value"
              value={values.totalValue > 0 ? formatMoney(values.totalValue) : "—"}
              hint="Sum of Quotation Amount"
              accent="cyan"
            />
            <KpiCard
              icon={TrendingUp}
              label="Won Revenue"
              value={values.won > 0 ? formatMoney(values.won) : "—"}
              hint={`${kpis.won} closed-won deal${kpis.won === 1 ? "" : "s"}`}
              accent="teal"
            />
            <KpiCard
              icon={Percent}
              label="Period Win Rate"
              value={formatPercent(kpis.conversion)}
              hint="Won divided by leads in period"
              accent="teal"
            />
          </section>

          <section className="grid gap-4 xl:grid-cols-2">
            <ChartCard title="Leads Overview" subtitle="Pipeline stage breakdown for the selected period.">
              <BarChart data={bucketOverview(filtered)} />
            </ChartCard>
            <ChartCard title="Status Distribution" subtitle="Exact Lead Status values across selected leads.">
              <DonutChart data={statusDistribution(filtered)} />
            </ChartCard>
            {month === "all" && trend.points.length > 0 && (
              <ChartCard title="Monthly Conversion Trends" subtitle="Monthly lead volume vs closed-won deals.">
                <LineChart points={trend.points} />
              </ChartCard>
            )}
            {isAdmin && (
              <ChartCard title="Salesperson Performance" subtitle="Conversion percentage by assigned salesperson.">
                {teamRows.length ? (
                  <HorizontalBarChart data={teamRows} suffix="%" />
                ) : (
                  <p className="py-6 text-sm text-slate-500">No salesperson assignments in this period.</p>
                )}
              </ChartCard>
            )}
          </section>

          <section className="space-y-4">
            <h2 className="font-display text-base font-bold text-navy-900">Pipeline Stage Summary</h2>
            <DataTable
              columns={[
                {
                  key: "bucket",
                  label: "Pipeline Stage",
                  sortValue: (row) => row.bucket,
                  render: (row) => <span className="font-semibold text-navy-900 capitalize">{row.bucket}</span>,
                },
                {
                  key: "count",
                  label: "Lead Count",
                  sortValue: (row) => row.count,
                  render: (row) => <span className="font-semibold tabular-nums">{row.count}</span>,
                },
                {
                  key: "amount",
                  label: "Total Quotation Value",
                  sortValue: (row) => row.amount,
                  render: (row) => <span className="font-semibold text-navy-900 tabular-nums">{formatMoney(row.amount)}</span>,
                },
                {
                  key: "share",
                  label: "Pipeline Share",
                  sortValue: (row) => row.count,
                  render: (row) => (
                    <span className="tabular-nums">
                      {formatPercent(filtered.length ? (row.count / filtered.length) * 100 : null)}
                    </span>
                  ),
                },
              ]}
              rows={rows}
              rowKey={(row) => row.bucket}
              pageSize={4}
            />
          </section>

          {isAdmin && teamRows.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-display text-base font-bold text-navy-900">Salesperson Breakdown</h2>
              <DataTable
                columns={[
                  {
                    key: "name",
                    label: "Salesperson",
                    sortValue: (row) => row.label,
                    render: (row) => <span className="font-semibold text-navy-900">{row.label}</span>,
                  },
                  {
                    key: "rate",
                    label: "Conversion Rate",
                    sortValue: (row) => row.value,
                    render: (row) => <span className="font-semibold text-teal-800 tabular-nums">{row.value.toFixed(1)}%</span>,
                  },
                  {
                    key: "hint",
                    label: "Deals Won / Assigned",
                    sortValue: (row) => row.hint,
                    render: (row) => <span className="tabular-nums text-slate-600">{row.hint}</span>,
                  },
                ]}
                rows={teamRows}
                rowKey={(row) => row.label}
                emptyTitle="No team results"
                emptyText="Assignments will appear here."
              />
            </section>
          )}

          {!isAdmin && (
            <p className="text-xs text-slate-500">
              Scope: Figures reflect only leads assigned to {salespersonName(me.id, users, me)}.
            </p>
          )}
        </>
      )}
    </div>
  );
}
