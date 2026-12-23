import { useState } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { Activity, CheckCircle2, KeyRound, LogOut, Server, ShieldCheck, User, XCircle } from "lucide-react";
import { api, errorText } from "../api";
import { auth, safeSignOut } from "../firebase";
import { RoleBadge } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { useCrm } from "../context/CrmData";
import { initials } from "../lib/leads";

const INTEGRATIONS = [
  { name: "Firebase Authentication", status: "Connected", ok: true },
  { name: "Google Sheets CRM Repository", status: "Connected", ok: true },
  { name: "Leads & User Management APIs", status: "Active (Read / Team Admin)", ok: true },
  { name: "Gmail & WhatsApp Connections", status: "User-specific status in My Profile", ok: true },
  { name: "AI Agents Suite", status: "Backend Endpoint Pending", ok: false },
];

export default function Settings() {
  const { me } = useCrm();
  const toast = useToast();
  const [health, setHealth] = useState(null);
  const [checking, setChecking] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);

  async function check() {
    setChecking(true);
    try {
      const { data } = await api.get("/health/");
      setHealth({ ok: true, text: `${data.service || "sigma-crm-api"} responded (${data.status || "ok"}).` });
    } catch (err) {
      setHealth({ ok: false, text: errorText(err) });
    }
    setChecking(false);
  }

  async function handleResetEmail() {
    if (!auth || !me.email) return;
    setSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, me.email);
      toast(`Password reset link sent to ${me.email}.`);
    } catch (err) {
      toast(err.message || "Could not send reset email.", "error");
    }
    setSendingReset(false);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {/* Account Card */}
      <section className="card p-6">
        <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-sm font-bold text-white">
            {initials(me.name)}
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-navy-900">Account Profile</h2>
            <p className="text-xs text-slate-500">Managed centrally via CRM user records</p>
          </div>
        </div>

        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-400 uppercase">
              <User className="h-3.5 w-3.5" /> Name
            </dt>
            <dd className="mt-1 font-semibold text-navy-900">{me.name}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Role</dt>
            <dd className="mt-1">
              <RoleBadge role={me.role} />
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Email</dt>
            <dd className="mt-1 break-all text-slate-700">{me.email}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold tracking-wide text-slate-400 uppercase">User ID</dt>
            <dd className="mt-1 font-mono text-xs text-slate-600">{me.id}</dd>
          </div>
        </dl>

        <p className="mt-5 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-5 text-slate-500">
          Display name and role permissions are controlled by your administrator in the Sales Team directory.
        </p>
      </section>

      {/* Security Card */}
      <section className="card flex flex-col justify-between p-6">
        <div>
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-navy-900">Authentication & Security</h2>
              <p className="text-xs text-slate-500">Firebase verified session & password recovery</p>
            </div>
          </div>

          <p className="mt-4 text-sm leading-6 text-slate-600">
            Your session is authenticated with Firebase ID tokens verified by the Django API on every request.
          </p>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            className="btn-ghost"
            onClick={handleResetEmail}
            disabled={sendingReset}
          >
            <KeyRound className="h-4 w-4 text-teal-700" />
            {sendingReset ? "Sending…" : "Send password reset email"}
          </button>
          <button type="button" className="btn-navy" onClick={safeSignOut}>
            <LogOut className="h-4 w-4" />
            Log out
          </button>
        </div>
      </section>

      {/* API Diagnostics & Integration Readiness */}
      <section className="card p-6 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-navy-900">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-navy-900">API Connection & Module Status</h2>
              <p className="text-xs text-slate-500">
                Endpoint base: <code className="font-mono text-[11px]">{api.defaults.baseURL}</code>
              </p>
            </div>
          </div>

          <button type="button" className="btn-ghost" onClick={check} disabled={checking}>
            <Activity className={`h-4 w-4 text-teal-700 ${checking ? "animate-pulse" : ""}`} />
            {checking ? "Testing /api/health/…" : "Test API Connection"}
          </button>
        </div>

        {health && (
          <div
            role={health.ok ? "status" : "alert"}
            className={`mt-4 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm ${
              health.ok
                ? "border-teal-200 bg-teal-50 text-teal-900"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            {health.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span className="font-medium">{health.text}</span>
          </div>
        )}

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {INTEGRATIONS.map((item) => (
            <div
              key={item.name}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-4 py-3"
            >
              <span className="text-xs font-semibold text-navy-900">{item.name}</span>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  item.ok
                    ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200"
                    : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                }`}
              >
                {item.status}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
