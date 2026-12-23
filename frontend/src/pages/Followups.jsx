import { useMemo, useState } from "react";
import { AlertCircle, CalendarCheck, CalendarClock, Clock } from "lucide-react";
import DataTable from "../components/DataTable";
import { EmptyState, InfoNotice, PageSkeleton } from "../components/Feedback";
import KpiCard from "../components/KpiCard";
import StatusBadge, { TimingBadge } from "../components/StatusBadge";
import { useCrm } from "../context/CrmData";
import {
  countFollowUpBuckets,
  field,
  followUpTiming,
  formatDate,
  parseDate,
  salespersonName,
} from "../lib/leads";

const FILTERS = [
  ["all", "All Scheduled"],
  ["overdue", "Overdue"],
  ["today", "Due Today"],
  ["upcoming", "Upcoming"],
  ["none", "Unscheduled"],
];

export default function Followups() {
  const { leads, users, me, isAdmin, initialLoading, error, openRecord } = useCrm();
  const [filter, setFilter] = useState("all");

  const counts = useMemo(() => countFollowUpBuckets(leads || []), [leads]);

  const rows = useMemo(() => {
    return (leads || []).filter((lead) => {
      const timing = followUpTiming(lead);
      if (filter === "all") return timing === "overdue" || timing === "today" || timing === "upcoming";
      if (filter === "none") return timing === "none";
      return timing === filter;
    });
  }, [leads, filter]);

  if (initialLoading) return <PageSkeleton />;
  if (error && (!leads || leads.length === 0)) return null;

  const columns = [
    {
      key: "company",
      label: "Company",
      sortValue: (row) => field(row, "Company Name"),
      render: (row) => <span className="font-semibold text-navy-900">{field(row, "Company Name") || "—"}</span>,
    },
    {
      key: "contact",
      label: "Contact Person",
      sortValue: (row) => field(row, "Contact Person"),
      render: (row) => field(row, "Contact Person") || "—",
    },
    ...(isAdmin
      ? [
          {
            key: "owner",
            label: "Salesperson",
            sortValue: (row) => salespersonName(field(row, "Assigned Salesperson"), users, me),
            render: (row) => salespersonName(field(row, "Assigned Salesperson"), users, me),
          },
        ]
      : []),
    {
      key: "action",
      label: "Next Action",
      sortValue: (row) => field(row, "Next Action"),
      render: (row) => <span className="text-slate-700">{field(row, "Next Action") || "No action noted"}</span>,
    },
    {
      key: "due",
      label: "Due Date",
      sortValue: (row) => parseDate(field(row, "Next Follow-up Date")),
      render: (row) => <span className="font-medium text-navy-900 tabular-nums">{formatDate(field(row, "Next Follow-up Date"))}</span>,
    },
    {
      key: "timing",
      label: "Priority",
      sortValue: (row) => followUpTiming(row),
      render: (row) => <TimingBadge timing={followUpTiming(row)} />,
    },
    {
      key: "status",
      label: "Lead Status",
      sortValue: (row) => field(row, "Lead Status"),
      render: (row) => <StatusBadge status={field(row, "Lead Status")} />,
    },
  ];

  return (
    <div className="space-y-5">
      <InfoNotice title="Follow-ups derived from live lead records" badge="Approval API Pending">
        Follow-up due dates and next actions reflect the live <code className="font-mono text-[11px]">Leads</code> sheet. Drafting, approving, and marking follow-ups complete requires the backend <code className="font-mono text-[11px]">/api/followups/</code> endpoints.
      </InfoNotice>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard icon={AlertCircle} label="Overdue" value={counts.overdue} hint="Past Next Follow-up Date" accent={counts.overdue > 0 ? "rose" : "navy"} />
        <KpiCard icon={Clock} label="Due Today" value={counts.today} hint="Scheduled for today" accent={counts.today > 0 ? "amber" : "navy"} />
        <KpiCard icon={CalendarCheck} label="Upcoming" value={counts.upcoming} hint="Scheduled future touches" accent="teal" />
        <KpiCard icon={CalendarClock} label="Unscheduled" value={counts.none} hint="Open leads missing a date" accent="navy" />
      </section>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              filter === id
                ? "bg-navy-900 text-white shadow-xs"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-navy-900"
            }`}
          >
            <span>{label}</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                filter === id ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
              }`}
            >
              {counts[id]}
            </span>
          </button>
        ))}
      </div>

      {leads.length === 0 ? (
        <div className="card">
          <EmptyState title="No leads to follow up">Follow-up tasks appear once leads are available in the CRM.</EmptyState>
        </div>
      ) : (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => field(row, "Lead ID")}
          onRowClick={(row) => openRecord("leads", field(row, "Lead ID"))}
          resetKey={filter}
          emptyTitle="No follow-ups in this bucket"
          emptyText="Switch to another timing filter or verify follow-up dates on open leads."
        />
      )}
    </div>
  );
}
