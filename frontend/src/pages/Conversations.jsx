import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  CalendarClock,
  Clock,
  ExternalLink,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Phone,
  Search,
  Send,
  User,
} from "lucide-react";
import { EmptyState, InfoNotice, PageSkeleton } from "../components/Feedback";
import StatusBadge from "../components/StatusBadge";
import { useCrm } from "../context/CrmData";
import { api, errorText } from "../api";
import { useToast } from "../components/Toast";
import { field, formatDate, formatDateTime, formatMoney, initials, salespersonName } from "../lib/leads";

export default function Conversations() {
  const { leads, users, me, isAdmin, initialLoading, error, focus, clearFocus, openRecord } = useCrm();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [channel, setChannel] = useState("summary");
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [subject, setSubject] = useState("");
  const [sending, setSending] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!selectedId) return;
    api.get("/conversations/", { params: { lead_id: selectedId } }).then(({ data }) => setMessages(data))
      .catch((error) => toast(errorText(error), "error"));
  }, [selectedId, toast]);

  async function sendMessage(event) {
    event.preventDefault(); setSending(true);
    try {
      if (channel === "email") await api.post("/integrations/gmail/send/", { lead_id: selectedId, to: field(selected, "Email"), subject, body: draft });
      else await api.post("/integrations/whatsapp/send/", { lead_id: selectedId, template: draft, language: "en_US" });
      setDraft(""); setSubject("");
      const { data } = await api.get("/conversations/", { params: { lead_id: selectedId } }); setMessages(data);
      toast("Message sent.");
    } catch (error) { toast(errorText(error), "error"); }
    finally { setSending(false); }
  }

  useEffect(() => {
    if (focus?.page === "conversations" && focus.id) {
      setSelectedId(focus.id);
      clearFocus();
    }
  }, [focus, clearFocus]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (leads || []).filter((lead) => {
      if (!needle) return true;
      return ["Company Name", "Contact Person", "Email", "Phone", "Lead Status", "Latest Customer Reply"]
        .map((key) => field(lead, key))
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [leads, query]);

  const selected = (leads || []).find((lead) => field(lead, "Lead ID") === selectedId) || null;

  if (initialLoading) return <PageSkeleton />;
  if (error && (!leads || leads.length === 0)) return null;

  return (
    <div className="space-y-4">
      <InfoNotice title="Connected channel history" badge="Lead Context Active">
        Outbound email and WhatsApp template sends are recorded in the CRM conversation history. WhatsApp free-form sending is available after customer-service window tracking is configured.
      </InfoNotice>

      <section className="card grid min-h-[38rem] overflow-hidden lg:grid-cols-[21rem_1fr]">
        {/* Left Customer List */}
        <div className="flex flex-col border-b border-slate-200 bg-slate-50/40 lg:border-r lg:border-b-0">
          <div className="border-b border-slate-200 bg-white p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="input pl-10"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search customers or replies…"
                aria-label="Search conversations"
              />
            </div>
            <p className="mt-2 px-1 text-[11px] font-medium text-slate-400 tabular-nums">
              {matches.length} conversation{matches.length === 1 ? "" : "s"}
            </p>
          </div>

          <ul className="thin-scroll max-h-[34rem] flex-1 divide-y divide-slate-100 overflow-y-auto">
            {matches.length === 0 && (
              <li className="px-4 py-10 text-center text-sm text-slate-500">No customers match this search.</li>
            )}
            {matches.map((lead) => {
              const id = field(lead, "Lead ID");
              const active = id === selectedId;
              const company = field(lead, "Company Name") || "Untitled company";
              const contact = field(lead, "Contact Person") || "No contact";
              const reply = field(lead, "Latest Customer Reply");
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(id);
                      setChannel("summary");
                    }}
                    className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition ${
                      active ? "bg-teal-50/80 ring-1 ring-inset ring-teal-600/20" : "bg-white hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        active ? "bg-teal-700 text-white" : "bg-navy-900/10 text-navy-900"
                      }`}
                    >
                      {initials(company)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-navy-900">{company}</span>
                        <span className="shrink-0 text-[10px] font-medium text-slate-400">
                          {formatDate(field(lead, "Updated At"))}
                        </span>
                      </div>
                      <p className="truncate text-xs text-slate-500">{contact}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <span className={`truncate text-xs ${reply ? "text-slate-600" : "text-slate-400 italic"}`}>
                          {reply || "No reply recorded"}
                        </span>
                        <StatusBadge status={field(lead, "Lead Status")} />
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Right Conversation Workspace */}
        <div className="flex flex-col bg-white">
          {!selected ? (
            <div className="flex flex-1 items-center justify-center p-8">
              <EmptyState title="Select a customer conversation" icon={MessageSquareText}>
                Choose any customer on the left to view their contact details, conversation status, and latest reply on file.
              </EmptyState>
            </div>
          ) : (
            <div className="flex flex-1 flex-col">
              {/* Customer Header */}
              <header className="border-b border-slate-200 px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-sm font-bold text-white">
                      {initials(field(selected, "Company Name") || "C")}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-lg font-bold text-navy-900">
                          {field(selected, "Company Name") || "Untitled company"}
                        </h2>
                        <StatusBadge status={field(selected, "Lead Status")} />
                      </div>
                      <p className="text-xs text-slate-500">
                        {field(selected, "Contact Person") || "No contact name"} · {field(selected, "Lead ID")}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openRecord("leads", field(selected, "Lead ID"))}
                    className="btn-ghost px-3 py-1.5 text-xs font-semibold"
                  >
                    <Building2 className="h-3.5 w-3.5 text-teal-700" />
                    View Lead
                  </button>
                </div>

                {/* Structured Contact Details Strip */}
                <div className="mt-4 grid gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-3 lg:grid-cols-6">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 font-semibold text-slate-400 uppercase">
                      <Mail className="h-3 w-3" /> Email
                    </p>
                    <p className="mt-1 truncate font-medium text-navy-900">
                      {field(selected, "Email") ? (
                        <a className="text-teal-700 hover:underline" href={`mailto:${field(selected, "Email")}`}>
                          {field(selected, "Email")}
                        </a>
                      ) : (
                        "—"
                      )}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 font-semibold text-slate-400 uppercase">
                      <Phone className="h-3 w-3" /> Phone
                    </p>
                    <p className="mt-1 truncate font-medium text-navy-900 tabular-nums">
                      {field(selected, "Phone") ? (
                        <a className="text-teal-700 hover:underline" href={`tel:${field(selected, "Phone")}`}>
                          {field(selected, "Phone")}
                        </a>
                      ) : (
                        "—"
                      )}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 font-semibold text-slate-400 uppercase">
                      <MapPin className="h-3 w-3" /> Location
                    </p>
                    <p className="mt-1 truncate font-medium text-slate-700">{field(selected, "Location") || "—"}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 font-semibold text-slate-400 uppercase">
                      <User className="h-3 w-3" /> {isAdmin ? "Owner" : "Assigned"}
                    </p>
                    <p className="mt-1 truncate font-medium text-slate-700">
                      {salespersonName(field(selected, "Assigned Salesperson"), users, me)}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-400 uppercase">Quotation</p>
                    <p className="mt-1 truncate font-semibold text-navy-900 tabular-nums">
                      {formatMoney(field(selected, "Quotation Amount"))}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 font-semibold text-slate-400 uppercase">
                      <CalendarClock className="h-3 w-3" /> Follow-up
                    </p>
                    <p className="mt-1 truncate font-medium text-slate-700">
                      {formatDate(field(selected, "Next Follow-up Date"))}
                    </p>
                  </div>
                </div>

                {/* Channel Tabs */}
                <div className="mt-4 flex flex-wrap gap-2">
                  {[
                    ["summary", "Lead Context on File", MessageSquareText],
                    ["email", "Email History", Mail],
                    ["whatsapp", "WhatsApp History", MessageCircle],
                  ].map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setChannel(id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        channel === id
                          ? "bg-navy-900 text-white shadow-xs"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-navy-900"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </header>

              {/* Channel Body */}
              <div className="flex-1 space-y-4 bg-slate-50/40 p-5 sm:p-6">
                {channel === "summary" ? (
                  <>
                    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                          <MessageSquareText className="h-3.5 w-3.5" />
                          Latest Customer Reply (Stored on Lead)
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Clock className="h-3 w-3" />
                          Updated {formatDateTime(field(selected, "Updated At"))}
                        </span>
                      </div>
                      <p className="mt-3 text-sm leading-6 text-slate-800">
                        {field(selected, "Latest Customer Reply") || "No customer reply has been recorded on this lead yet."}
                      </p>
                    </article>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                        <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">Customer Objection</h3>
                        <p className="mt-2 text-sm leading-6 text-slate-700">
                          {field(selected, "Customer Objection") || "No objection noted."}
                        </p>
                      </article>
                      <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                        <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">Planned Next Action</h3>
                        <p className="mt-2 text-sm leading-6 text-slate-700">
                          {field(selected, "Next Action") || "No next action noted."}
                        </p>
                      </article>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    {messages.filter((message) => message.Channel === channel).map((message) => <article key={message["Message ID"]} className="rounded-xl border border-slate-200 bg-white p-4"><p className="whitespace-pre-wrap text-sm">{message.Message}</p><p className="mt-2 text-xs text-slate-400">{message.Direction} · {message.Status || "sent"} · {formatDateTime(message["Created At"])}</p></article>)}
                    {!messages.some((message) => message.Channel === channel) && <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">No messages stored for this lead yet.</p>}
                  <div className="flex h-full min-h-60 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
                      {channel === "email" ? <Mail className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-navy-900">
                      {channel === "email" ? "Gmail Email History" : "WhatsApp Message History"}
                    </h3>
                    <p className="mt-1.5 max-w-md text-sm leading-6 text-slate-500">
                      Sent message details and provider status are stored in the existing Conversations sheet.
                    </p>
                    {channel === "email" && field(selected, "Email") && (
                      <a href={`mailto:${field(selected, "Email")}`} className="btn-ghost mt-4 px-3.5 py-2 text-xs font-semibold">
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open in Mail App ({field(selected, "Email")})
                      </a>
                    )}
                  </div></div>
                )}
              </div>

              <footer className="border-t border-slate-200 bg-white px-5 py-3">
                {channel !== "summary" && <form onSubmit={sendMessage} className="flex flex-wrap gap-2">
                  {channel === "email" && <input className="input min-w-40 flex-1 text-xs" required placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} />}
                  <input className="input min-w-40 flex-1 text-xs" required placeholder={channel === "email" ? "Email message" : "Approved WhatsApp template name"} value={draft} onChange={(e) => setDraft(e.target.value)} />
                  <button className="btn shrink-0 px-3.5 py-2 text-xs" disabled={sending}><Send className="h-3.5 w-3.5" />{sending ? "Sending…" : "Send"}</button>
                </form>}
              </footer>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
