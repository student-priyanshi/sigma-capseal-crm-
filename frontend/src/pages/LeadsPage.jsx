import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  CalendarClock,
  Cpu,
  Download,
  ExternalLink,
  Filter,
  Lock,
  Mail,
  MapPin,
  MessagesSquare,
  Phone,
  Plus,
  Search,
  User,
} from "lucide-react";
import { api, errorText } from "../api";
import DataTable from "../components/DataTable";
import { EmptyState, InfoNotice, PageSkeleton } from "../components/Feedback";
import { Drawer } from "../components/Modal";
import StatusBadge, { TimingBadge } from "../components/StatusBadge";
import { useCrm } from "../context/CrmData";
import {
  classifyStatus,
  downloadText,
  field,
  followUpTiming,
  formatDate,
  formatDateTime,
  formatMoney,
  leadsToCsv,
  moneyNumber,
  parseDate,
  salespersonName,
} from "../lib/leads";

const STAGES = [
  ["all", "All"],
  ["open", "Open"],
  ["qualified", "Qualified"],
  ["won", "Won"],
  ["lost", "Lost"],
];

export default function LeadsPage() {
  const { leads, users, me, isAdmin, initialLoading, error, focus, clearFocus, openRecord } = useCrm();
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState("all");
  const [status, setStatus] = useState("all");
  const [owner, setOwner] = useState("all");
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);

  async function openLead(lead) {
    const id = field(lead, "Lead ID");
    setDetail(lead);
    setDetailError("");
    setDetailLoading(true);
    try {
      const { data } = await api.get(`/leads/${encodeURIComponent(id)}/`);
      setDetail(data);
    } catch (err) {
      setDetailError(errorText(err));
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    if (focus?.page === "leads" && focus.id && leads) {
      const lead = leads.find((item) => field(item, "Lead ID") === focus.id);
      if (lead) openLead(lead);
      clearFocus();
    }
  }, [focus, leads, clearFocus]);

  const statuses = useMemo(() => {
    const values = new Set(leads?.map((lead) => field(lead, "Lead Status") || "No status"));
    return [...values].sort((a, b) => a.localeCompare(b));
  }, [leads]);

  const owners = useMemo(() => {
    if (!isAdmin) return [];
    const ids = new Set(leads?.map((lead) => field(lead, "Assigned Salesperson")).filter(Boolean));
    return [...ids]
      .map((id) => ({ id, name: salespersonName(id, users, me) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [isAdmin, leads, users, me]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (leads || []).filter((lead) => {
      const leadStatus = field(lead, "Lead Status") || "No status";
      if (stage !== "all" && classifyStatus(leadStatus) !== stage) return false;
      if (status !== "all" && leadStatus !== status) return false;
      if (isAdmin && owner !== "all" && field(lead, "Assigned Salesperson") !== owner) return false;
      if (!needle) return true;
      const haystack = [
        "Lead ID",
        "Company Name",
        "Contact Person",
        "Email",
        "Phone",
        "Location",
        "Machine Model",
        "Lead Status",
      ]
        .map((key) => field(lead, key))
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [leads, query, stage, status, owner, isAdmin]);

  if (initialLoading) return <PageSkeleton />;
  if (error && (!leads || leads.length === 0)) return null;

  const columns = [
    {
      key: "company",
      label: "Company",
      sortValue: (row) => field(row, "Company Name"),
      render: (row) => (
        <div className="min-w-36">
          <p className="font-semibold text-navy-900">{field(row, "Company Name") || "Untitled"}</p>
          <p className="font-mono text-[11px] text-slate-400">{field(row, "Lead ID")}</p>
        </div>
      ),
    },
    {
      key: "contact",
      label: "Contact Person",
      sortValue: (row) => field(row, "Contact Person"),
      render: (row) => <span className="font-medium text-slate-800">{field(row, "Contact Person") || "—"}</span>,
    },
    {
      key: "email",
      label: "Email",
      sortValue: (row) => field(row, "Email"),
      render: (row) => {
        const val = field(row, "Email");
        return val ? (
          <a
            href={`mailto:${val}`}
            onClick={(e) => e.stopPropagation()}
            className="text-teal-700 hover:underline"
          >
            {val}
          </a>
        ) : (
          "—"
        );
      },
    },
    {
      key: "phone",
      label: "Phone",
      sortValue: (row) => field(row, "Phone"),
      render: (row) => <span className="whitespace-nowrap tabular-nums">{field(row, "Phone") || "—"}</span>,
    },
    {
      key: "location",
      label: "Location",
      sortValue: (row) => field(row, "Location"),
      render: (row) => field(row, "Location") || "—",
    },
    {
      key: "model",
      label: "Machine Model",
      sortValue: (row) => field(row, "Machine Model"),
      render: (row) =>
        field(row, "Machine Model") ? (
          <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
            {field(row, "Machine Model")}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "amount",
      label: "Quotation",
      sortValue: (row) => moneyNumber(field(row, "Quotation Amount")),
      render: (row) => (
        <span className="font-semibold text-navy-900 tabular-nums">
          {formatMoney(field(row, "Quotation Amount"))}
        </span>
      ),
    },
    {
      key: "status",
      label: "Status",
      sortValue: (row) => field(row, "Lead Status"),
      render: (row) => <StatusBadge status={field(row, "Lead Status")} />,
    },
    ...(isAdmin
      ? [
          {
            key: "owner",
            label: "Salesperson",
            sortValue: (row) => salespersonName(field(row, "Assigned Salesperson"), users, me),
            render: (row) => (
              <span className="whitespace-nowrap text-slate-700">
                {salespersonName(field(row, "Assigned Salesperson"), users, me)}
              </span>
            ),
          },
        ]
      : []),
    {
      key: "updated",
      label: "Last Interaction",
      sortValue: (row) => parseDate(field(row, "Updated At")),
      render: (row) => <span className="whitespace-nowrap text-xs text-slate-500">{formatDateTime(field(row, "Updated At"))}</span>,
    },
    {
      key: "follow",
      label: "Next Follow-up",
      sortValue: (row) => parseDate(field(row, "Next Follow-up Date")),
      render: (row) => {
        const due = field(row, "Next Follow-up Date");
        const timing = followUpTiming(row);
        return due ? (
          <div className="space-y-0.5 whitespace-nowrap">
            <p className="text-xs font-medium text-navy-900 tabular-nums">{formatDate(due)}</p>
            {(timing === "overdue" || timing === "today") && <TimingBadge timing={timing} />}
          </div>
        ) : (
          <span className="text-slate-400">—</span>
        );
      },
    },
    {
      key: "view",
      label: "",
      render: (row) => (
        <button
          type="button"
          className="btn-ghost px-2.5 py-1 text-xs font-semibold"
          onClick={(event) => {
            event.stopPropagation();
            openLead(row);
          }}
        >
          Inspect
        </button>
      ),
    },
  ];

  const totalFilteredValue = filtered.reduce((sum, l) => sum + moneyNumber(field(l, "Quotation Amount")), 0);

  return (
    <div className="space-y-5">
      <InfoNotice
        title="Backend write endpoints pending for lead mutations"
        badge="Read-only API"
      >
        {isAdmin
          ? "Search, filter, sort, export, and inspect any lead via GET /api/leads/ and GET /api/leads/{id}/. Creating, editing, deleting, and assigning leads require backend write endpoints (POST/PATCH/DELETE /api/leads/)."
          : "View and inspect leads assigned to you. Updating lead fields requires a backend PATCH /api/leads/{id}/ endpoint."}
      </InfoNotice>

      {/* Top Toolbar */}
      <div className="card space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {STAGES.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setStage(id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  stage === id
                    ? "bg-navy-900 text-white shadow-xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-navy-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden rounded-lg bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200/80 sm:inline-block tabular-nums">
              {filtered.length} lead{filtered.length === 1 ? "" : "s"}
              {totalFilteredValue > 0 ? ` · ${formatMoney(totalFilteredValue)}` : ""}
            </span>
            <button
              type="button"
              className="btn-ghost px-3 py-1.5 text-xs font-semibold"
              disabled={!filtered.length}
              onClick={() => downloadText("sigma-capseal-leads.csv", leadsToCsv(filtered, users, me))}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            {isAdmin && (
              <button
                type="button"
                disabled
                title="Requires POST /api/leads/ backend endpoint"
                className="btn px-3 py-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Lead
                <Lock className="h-3 w-3 opacity-80" />
              </button>
            )}
          </div>
        </div>

        <div className={`grid gap-3 ${isAdmin ? "md:grid-cols-[1fr_13rem_13rem]" : "md:grid-cols-[1fr_14rem]"}`}>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input pl-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search company, contact person, email, phone, location, model…"
              aria-label="Search leads"
            />
          </div>

          <div className="relative">
            <Filter className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <select
              className="input pl-8"
              aria-label="Filter by status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="all">All statuses</option>
              {statuses.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          {isAdmin && (
            <div className="relative">
              <User className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <select
                className="input pl-8"
                aria-label="Filter by salesperson"
                value={owner}
                onChange={(event) => setOwner(event.target.value)}
              >
                <option value="all">All salespeople</option>
                {owners.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {leads.length === 0 ? (
        <div className="card">
          <EmptyState title={isAdmin ? "No leads found in CRM" : "No leads assigned to you"}>
            {isAdmin
              ? "Lead records stored in the Google Sheet will appear here automatically."
              : "Leads assigned to your account by an administrator will appear here."}
          </EmptyState>
        </div>
      ) : (
        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(row) => field(row, "Lead ID")}
          onRowClick={openLead}
          resetKey={`${query}|${stage}|${status}|${owner}`}
          emptyTitle="No matching leads"
          emptyText="Try clearing a filter or searching by another company, contact, or phone number."
        />
      )}

      {detail && (
        <Drawer
          title={field(detail, "Company Name") || "Lead Record"}
          subtitle={`Lead ID: ${field(detail, "Lead ID")}`}
          badge={<StatusBadge status={field(detail, "Lead Status")} />}
          onClose={() => setDetail(null)}
        >
          <div className="space-y-6">
            {detailLoading && (
              <p className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-teal-700 border-t-transparent" />
                Syncing latest record from server…
              </p>
            )}
            {detailError && (
              <p role="alert" className="rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 ring-1 ring-rose-200">
                {detailError}
              </p>
            )}

            {/* Quick Action Bar */}
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-4">
              {field(detail, "Email") && (
                <a href={`mailto:${field(detail, "Email")}`} className="btn-ghost px-3 py-1.5 text-xs font-semibold">
                  <Mail className="h-3.5 w-3.5 text-teal-700" />
                  Email Contact
                  <ExternalLink className="h-3 w-3 text-slate-400" />
                </a>
              )}
              {field(detail, "Phone") && (
                <a href={`tel:${field(detail, "Phone")}`} className="btn-ghost px-3 py-1.5 text-xs font-semibold">
                  <Phone className="h-3.5 w-3.5 text-teal-700" />
                  Call Contact
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  const id = field(detail, "Lead ID");
                  setDetail(null);
                  openRecord("conversations", id);
                }}
                className="btn-ghost px-3 py-1.5 text-xs font-semibold"
              >
                <MessagesSquare className="h-3.5 w-3.5 text-teal-700" />
                Open Conversations
              </button>
              <button
                type="button"
                disabled
                title="Requires PATCH /api/leads/{id}/ backend endpoint"
                className="btn-ghost ml-auto px-3 py-1.5 text-xs"
              >
                <Lock className="h-3 w-3" />
                Edit (Backend API Pending)
              </button>
            </div>

            {/* Commercials & Contact Grid */}
            <section className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">
                  <Building2 className="h-3.5 w-3.5 text-teal-700" />
                  Contact & Location
                </p>
                <dl className="mt-3 space-y-2.5 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Contact Person</dt>
                    <dd className="font-semibold text-navy-900">{field(detail, "Contact Person") || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Email</dt>
                    <dd className="break-all text-slate-800">{field(detail, "Email") || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Phone</dt>
                    <dd className="tabular-nums text-slate-800">{field(detail, "Phone") || "—"}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3 w-3" /> Location
                    </dt>
                    <dd className="text-slate-800">{field(detail, "Location") || "—"}</dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">
                  <Cpu className="h-3.5 w-3.5 text-teal-700" />
                  Deal Commercials
                </p>
                <dl className="mt-3 space-y-2.5 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Machine Model</dt>
                    <dd className="font-semibold text-navy-900">{field(detail, "Machine Model") || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Quotation Amount</dt>
                    <dd className="font-display text-base font-bold text-teal-700 tabular-nums">
                      {formatMoney(field(detail, "Quotation Amount"))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Expected PO Date</dt>
                    <dd className="text-slate-800">{formatDate(field(detail, "Expected PO Date"))}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Assigned Salesperson</dt>
                    <dd className="font-medium text-slate-800">
                      {salespersonName(field(detail, "Assigned Salesperson"), users, me)}
                    </dd>
                  </div>
                </dl>
              </div>
            </section>

            {/* Follow-up & Pipeline Context */}
            <section className="rounded-xl border border-slate-200/80 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">
                <CalendarClock className="h-3.5 w-3.5 text-teal-700" />
                Follow-up & Next Action
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-slate-500">Next Follow-up Date</p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-sm font-semibold text-navy-900">
                      {formatDate(field(detail, "Next Follow-up Date"))}
                    </span>
                    <TimingBadge timing={followUpTiming(detail)} />
                  </div>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Next Action</p>
                  <p className="mt-1 text-sm text-slate-800">{field(detail, "Next Action") || "No next action noted."}</p>
                </div>
              </div>
            </section>

            {/* Customer Context */}
            <section className="space-y-3">
              <div className="rounded-xl border border-slate-200/80 p-4">
                <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">Latest Customer Reply</p>
                <p className="mt-2 text-sm leading-6 text-slate-700">
                  {field(detail, "Latest Customer Reply") || "No customer reply stored on this lead."}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 p-4">
                <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase">Customer Objection</p>
                <p className="mt-2 text-sm leading-6 text-slate-700">
                  {field(detail, "Customer Objection") || "No objection recorded."}
                </p>
              </div>
            </section>

            {/* Audit Timestamps */}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-400">
              <span>Created: {formatDateTime(field(detail, "Created At"))}</span>
              <span>Last Updated: {formatDateTime(field(detail, "Updated At"))}</span>
            </footer>
          </div>
        </Drawer>
      )}
    </div>
  );
}
