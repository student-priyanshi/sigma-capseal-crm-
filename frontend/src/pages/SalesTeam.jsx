import { useMemo, useState } from "react";
import { Plus, Search, Shield, UserCheck, UserX, Users } from "lucide-react";
import { api, errorText } from "../api";
import DataTable from "../components/DataTable";
import { EmptyState, InfoNotice, PageSkeleton } from "../components/Feedback";
import FormField from "../components/FormField";
import KpiCard from "../components/KpiCard";
import Modal from "../components/Modal";
import { AccountBadge, RoleBadge } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { useCrm } from "../context/CrmData";
import { formatPercent, initials, personPerformance } from "../lib/leads";

const EMPTY = { name: "", email: "", role: "Salesperson" };

export default function SalesTeam() {
  const { users, leads, me, isAdmin, initialLoading, load } = useCrm();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [form, setForm] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState(null);

  const filteredUsers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (users || []).filter((user) => {
      if (roleFilter !== "all" && user.role !== roleFilter) return false;
      if (!needle) return true;
      return `${user.name} ${user.email} ${user.role}`.toLowerCase().includes(needle);
    });
  }, [users, query, roleFilter]);

  if (!isAdmin) {
    return (
      <div className="card">
        <EmptyState title="Sales Team is restricted to Administrators" icon={Shield}>
          Team provisioning and company-wide performance records are not accessible on a salesperson account.
        </EmptyState>
      </div>
    );
  }
  if (initialLoading) return <PageSkeleton />;

  const activeCount = users.filter((u) => u.active).length;
  const disabledCount = users.length - activeCount;
  const salespeopleCount = users.filter((u) => u.role === "Salesperson").length;

  async function addUser(event) {
    event.preventDefault();
    setBusy(true);
    setFormError("");
    try {
      await api.post("/users/", { name: form.name.trim(), email: form.email.trim(), role: form.role });
      setForm(EMPTY);
      setOpen(false);
      toast("Team member added. They can now register via Create Account and verify their email.");
      await load();
    } catch (err) {
      setFormError(errorText(err));
    }
    setBusy(false);
  }

  async function confirmToggle() {
    if (!pending) return;
    setBusy(true);
    try {
      await api.patch(`/users/${pending.id}/`, { active: !pending.active });
      toast(pending.active ? `${pending.name}'s account has been disabled.` : `${pending.name}'s account has been enabled.`);
      setPending(null);
      await load();
    } catch (err) {
      toast(errorText(err), "error");
    }
    setBusy(false);
  }

  const columns = [
    {
      key: "name",
      label: "Team Member",
      sortValue: (row) => row.name,
      render: (row) => (
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900/10 text-xs font-bold text-navy-900">
            {initials(row.name)}
          </span>
          <div>
            <p className="font-semibold text-navy-900">
              {row.name}
              {row.id === me.id ? <span className="ml-1.5 text-xs font-normal text-teal-700">(you)</span> : null}
            </p>
            <p className="font-mono text-[11px] text-slate-400">{row.id}</p>
          </div>
        </div>
      ),
    },
    {
      key: "email",
      label: "Login Email",
      sortValue: (row) => row.email,
      render: (row) => <span className="text-slate-700">{row.email}</span>,
    },
    {
      key: "contactEmail",
      label: "Contact Email",
      sortValue: (row) => row.contact_email || "",
      render: (row) => <span className="text-slate-700">{row.contact_email || "—"}</span>,
    },
    {
      key: "contactNumber",
      label: "Contact Number",
      sortValue: (row) => row.contact_number || "",
      render: (row) => <span className="whitespace-nowrap text-slate-700">{row.contact_number || "—"}</span>,
    },
    {
      key: "role",
      label: "Role",
      sortValue: (row) => row.role,
      render: (row) => <RoleBadge role={row.role} />,
    },
    {
      key: "status",
      label: "Account Status",
      sortValue: (row) => (row.active ? 1 : 0),
      render: (row) => <AccountBadge active={row.active} />,
    },
    {
      key: "assigned",
      label: "Assigned Leads",
      sortValue: (row) => personPerformance(row.id, leads).assigned,
      render: (row) => (
        <span className="font-semibold text-navy-900 tabular-nums">
          {personPerformance(row.id, leads).assigned}
        </span>
      ),
    },
    {
      key: "performance",
      label: "Performance",
      sortValue: (row) => personPerformance(row.id, leads).conversion ?? -1,
      render: (row) => {
        const stats = personPerformance(row.id, leads);
        return (
          <div className="tabular-nums">
            <span className="font-semibold text-teal-800">{formatPercent(stats.conversion)}</span>
            <span className="ml-1.5 text-xs text-slate-500">({stats.won} won)</span>
          </div>
        );
      },
    },
    {
      key: "action",
      label: "Access Control",
      render: (row) =>
        row.id === me.id ? (
          <span className="text-xs font-medium text-slate-400">Current session</span>
        ) : (
          <button
            type="button"
            className={`btn-ghost px-3 py-1.5 text-xs font-semibold ${
              row.active ? "hover:border-rose-200 hover:bg-rose-50 hover:text-rose-800" : "hover:border-teal-200 hover:bg-teal-50 hover:text-teal-800"
            }`}
            onClick={(event) => {
              event.stopPropagation();
              setPending(row);
            }}
          >
            {row.active ? "Disable" : "Enable"}
          </button>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <InfoNotice title="Onboarding workflow for new team members" badge="Firebase + Sheets Sync">
        Add the user's name, email, and role below. They can then click <strong>Create Account</strong> on the sign-in screen using the same email and confirm their verification link to link their Firebase login.
      </InfoNotice>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard icon={Users} label="Total Team Members" value={users.length} hint="All provisioned CRM accounts" accent="navy" />
        <KpiCard icon={UserCheck} label="Active Accounts" value={activeCount} hint="Can sign in and access CRM" accent="teal" />
        <KpiCard icon={UserX} label="Disabled Accounts" value={disabledCount} hint="Blocked from API access" accent={disabledCount > 0 ? "rose" : "navy"} />
        <KpiCard icon={Shield} label="Salespeople" value={salespeopleCount} hint="Role-scoped pipeline seats" accent="cyan" />
      </section>

      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative min-w-60 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input pl-10"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or email…"
              aria-label="Search team members"
            />
          </div>
          <select
            className="input w-auto min-w-36"
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="all">All roles</option>
            <option value="Salesperson">Salesperson</option>
            <option value="Admin">Admin</option>
          </select>
        </div>

        <button
          type="button"
          className="btn"
          onClick={() => {
            setFormError("");
            setOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Add Team Member
        </button>
      </div>

      {users.length === 0 ? (
        <div className="card">
          <EmptyState title="No team members yet">Add an administrator or salesperson to begin.</EmptyState>
        </div>
      ) : (
        <DataTable
          columns={columns}
          rows={filteredUsers}
          rowKey={(row) => row.id}
          resetKey={`${query}|${roleFilter}`}
          emptyTitle="No matching team members"
          emptyText="Adjust your search or role filter."
        />
      )}

      {open && (
        <Modal
          title="Add Team Member"
          subtitle="Provision a new Admin or Salesperson seat in the CRM."
          onClose={() => setOpen(false)}
        >
          <form className="space-y-4" onSubmit={addUser}>
            <FormField id="member-name" label="Full Name" required>
              <input
                id="member-name"
                className="input"
                required
                maxLength={100}
                placeholder="e.g. Asha Patel"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </FormField>
            <FormField id="member-email" label="Work Email" required hint="Must match the email they use to sign in via Firebase.">
              <input
                id="member-email"
                className="input"
                type="email"
                required
                placeholder="name@example.com"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
              />
            </FormField>
            <FormField id="member-role" label="Role" required>
              <select
                id="member-role"
                className="input"
                value={form.role}
                onChange={(event) => setForm({ ...form, role: event.target.value })}
              >
                <option value="Salesperson">Salesperson (assigned leads only)</option>
                <option value="Admin">Admin (full CRM & team management)</option>
              </select>
            </FormField>
            {formError && (
              <p role="alert" className="rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 ring-1 ring-rose-200">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn" disabled={busy}>
                {busy ? "Provisioning…" : "Add Team Member"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {pending && (
        <Modal
          title={pending.active ? "Disable Account" : "Enable Account"}
          subtitle={pending.email}
          onClose={() => setPending(null)}
        >
          <p className="text-sm leading-6 text-slate-600">
            {pending.active
              ? `Disabling ${pending.name} immediately revokes their access to all CRM endpoints until re-enabled.`
              : `Enabling ${pending.name} restores their CRM access with their verified Firebase account.`}
          </p>
          <div className="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" className="btn-ghost" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button type="button" className="btn" disabled={busy} onClick={confirmToggle}>
              {busy ? "Saving…" : pending.active ? "Disable Account" : "Enable Account"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
