import { useEffect, useRef, useState } from "react";
import { AtSign, CheckCircle2, Mail, Phone, Send, UserRound, XCircle } from "lucide-react";
import { api, errorText } from "../api";
import FormField from "../components/FormField";
import { PageSkeleton } from "../components/Feedback";
import { useToast } from "../components/Toast";

const META_APP_ID = import.meta.env.VITE_META_APP_ID || "";
const META_CONFIG_ID = import.meta.env.VITE_META_CONFIG_ID || "";
const META_SOLUTION_ID = import.meta.env.VITE_META_SOLUTION_ID || "";
const META_GRAPH_API_VERSION = import.meta.env.VITE_META_GRAPH_API_VERSION || "v27.0";
const META_COEXISTENCE_ENABLED = import.meta.env.VITE_META_COEXISTENCE_ENABLED === "true";
const META_READY = Boolean(META_APP_ID && META_CONFIG_ID);

function displayDate(value) {
  const parsed = value ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed.toLocaleString() : "Not yet received";
}

function ConnectionStatus({ title, connected, description, icon: Icon, connectLabel, connectedLabel = "Connected", status, onConnect, onDisconnect, busy, disabled = false }) {
  const statusText = connected ? connectedLabel
    : busy ? "Connecting"
      : status === "REAUTHORIZATION_REQUIRED" ? "Reauthorization Required" : "Not Connected";
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-navy-900">{title}</h2>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
              connected ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200" : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"
            }`}>
              {connected ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
              {statusText}
            </span>
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
          {connected && onDisconnect && <button type="button" className="btn-ghost mt-4" onClick={onDisconnect}>Disconnect</button>}
          {!connected && connectLabel && (
            <button type="button" className="btn-ghost mt-4" onClick={onConnect} disabled={busy || disabled}>
              {busy ? "Opening authorization…" : connectLabel}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export default function Profile() {
  const toast = useToast();
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({ contact_email: "", contact_number: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [connectingWhatsApp, setConnectingWhatsApp] = useState(false);
  const [whatsappSignupReady, setWhatsAppSignupReady] = useState(false);
  const [emailForm, setEmailForm] = useState({ to: "", subject: "", body: "" });
  const [loadError, setLoadError] = useState("");
  const whatsappCodeRef = useRef("");
  const whatsappSignupRef = useRef(null);
  const whatsappFinalizingRef = useRef(false);
  const whatsappRegistrationPinRef = useRef("");
  const whatsappSignupStateRef = useRef("");
  const finishWhatsAppRef = useRef(null);

  async function loadProfile() {
    setLoading(true);
    setLoadError("");
    try {
      const { data } = await api.get("/profile/");
      setProfile(data);
      setForm({ contact_email: data.contact_email || "", contact_number: data.contact_number || "" });
    } catch (error) {
      setLoadError(errorText(error));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, []);

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("gmail");
    if (!result) return;
    const reason = new URLSearchParams(window.location.search).get("gmail_reason");
    const errorMessages = {
      server_config: "The CRM Gmail OAuth server configuration is incomplete. Check the backend OAuth settings.",
      oauth_state_invalid: "The Gmail authorization expired or could not be verified. Start Connect Gmail again.",
      credential_storage: "The backend could not securely store Gmail credentials. Check encryption key and Sheets access.",
      scope_not_granted: "Google did not grant Gmail send access. Reconnect and approve the requested permission.",
      email_not_verified: "Google did not return a verified Gmail account. Reconnect with a verified account.",
      offline_access_missing: "Google did not grant offline access. Reconnect and approve access again.",
      google_exchange_failed: "Google could not exchange the authorization code. Check the OAuth client and redirect URI.",
      invalid_google_response: "Google returned an incomplete OAuth response. Please reconnect Gmail.",
      server_error: "The backend could not finish Gmail setup. Check Django logs and try again.",
    };
    if (result === "connected") toast("Gmail Connected.");
    else if (result === "denied") toast("Gmail connection was cancelled.", "error");
    else toast(errorMessages[reason] || "Gmail could not be connected. Check Django logs and try again.", "error");
    window.history.replaceState({}, "", `${window.location.pathname}#profile`);
  }, [toast]);

  useEffect(() => {
    if (!META_READY) return undefined;

    async function refreshWhatsAppSignupState() {
      whatsappSignupStateRef.current = "";
      setWhatsAppSignupReady(false);
      try {
        const { data } = await api.post("/integrations/whatsapp/embedded-signup/init/");
        whatsappSignupStateRef.current = data.state || "";
        setWhatsAppSignupReady(Boolean(data.state));
      } catch {
        setWhatsAppSignupReady(false);
      }
    }
    refreshWhatsAppSignupState();

    const initializeFacebook = () => {
      if (!window.FB) return;
      window.FB.init({ appId: META_APP_ID, autoLogAppEvents: true, xfbml: false, version: META_GRAPH_API_VERSION });
    };
    if (window.FB) initializeFacebook();
    else window.fbAsyncInit = initializeFacebook;

    if (!document.getElementById("facebook-jssdk")) {
      const script = document.createElement("script");
      script.id = "facebook-jssdk";
      script.src = "https://connect.facebook.net/en_US/sdk.js";
      script.async = true;
      script.defer = true;
      script.crossOrigin = "anonymous";
      document.body.appendChild(script);
    }

    finishWhatsAppRef.current = async () => {
      if (!whatsappCodeRef.current || !whatsappSignupRef.current || whatsappFinalizingRef.current) return;
      whatsappFinalizingRef.current = true;
      try {
        await api.post("/integrations/whatsapp/connect/", {
          code: whatsappCodeRef.current,
          waba_id: whatsappSignupRef.current.waba_id,
          phone_number_id: whatsappSignupRef.current.phone_number_id,
          business_portfolio_id: whatsappSignupRef.current.business_portfolio_id,
          coexistence_requested: whatsappSignupRef.current.coexistence_requested,
          registration_pin: whatsappRegistrationPinRef.current,
          state: whatsappSignupStateRef.current,
        });
        const { data } = await api.get("/profile/");
        setProfile(data);
        setForm({ contact_email: data.contact_email || "", contact_number: data.contact_number || "" });
        toast("WhatsApp Business Connected.");
      } catch (error) {
        toast(errorText(error), "error");
      } finally {
        whatsappCodeRef.current = "";
        whatsappSignupRef.current = null;
        whatsappRegistrationPinRef.current = "";
        whatsappFinalizingRef.current = false;
        setConnectingWhatsApp(false);
        refreshWhatsAppSignupState();
      }
    };

    function reportSignupSession(payload) {
      const data = payload?.data && typeof payload.data === "object" ? payload.data : {};
      const safeData = {
        event: payload.event,
        session_id: typeof data.session_id === "string" ? data.session_id.slice(0, 128) : "",
        current_step: typeof data.current_step === "string" ? data.current_step.slice(0, 80) : "",
        error_code: Number.isInteger(data.error_code) ? data.error_code : null,
      };
      return api.post("/integrations/whatsapp/session-log/", safeData);
    }

    function onMetaMessage(event) {
      let hostname = "";
      try { hostname = new URL(event.origin).hostname; } catch { return; }
      if (hostname !== "facebook.com" && !hostname.endsWith(".facebook.com")) return;
      if (typeof event.data !== "string") return;
      let payload;
      try { payload = JSON.parse(event.data); } catch { return; }
      if (payload?.type !== "WA_EMBEDDED_SIGNUP") return;
      if (payload.event === "FINISH" || payload.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING") {
        const wabaId = String(payload.data?.waba_id || "");
        const phoneNumberId = String(payload.data?.phone_number_id || "");
        reportSignupSession(payload).then(() => {
          if (wabaId && phoneNumberId) {
            whatsappSignupRef.current = { waba_id: wabaId, phone_number_id: phoneNumberId,
              business_portfolio_id: String(payload.data?.business_id || ""),
              coexistence_requested: payload.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" };
            finishWhatsAppRef.current?.();
          }
        }).catch(() => {
          whatsappCodeRef.current = "";
          whatsappSignupRef.current = null;
          whatsappRegistrationPinRef.current = "";
          setConnectingWhatsApp(false);
          refreshWhatsAppSignupState();
          toast("Meta signup session could not be recorded by the CRM. Please retry the connection.", "error");
        });
      } else if (payload.event === "CANCEL") {
        reportSignupSession(payload).catch(() => {});
        whatsappCodeRef.current = "";
        whatsappSignupRef.current = null;
        whatsappRegistrationPinRef.current = "";
        setConnectingWhatsApp(false);
        refreshWhatsAppSignupState();
        toast("WhatsApp onboarding was cancelled.", "error");
      } else if (payload.event === "ERROR") {
        reportSignupSession(payload).catch(() => {});
        whatsappCodeRef.current = "";
        whatsappSignupRef.current = null;
        whatsappRegistrationPinRef.current = "";
        setConnectingWhatsApp(false);
        refreshWhatsAppSignupState();
        toast("Meta could not complete WhatsApp onboarding. Please check the Meta app setup.", "error");
      }
    }

    window.addEventListener("message", onMetaMessage);
    return () => {
      window.removeEventListener("message", onMetaMessage);
      finishWhatsAppRef.current = null;
      whatsappSignupStateRef.current = "";
    };
  }, [toast]);

  async function saveProfile(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put("/profile/", {
        contact_email: form.contact_email.trim(),
        contact_number: form.contact_number.trim(),
      });
      setProfile(data);
      setForm({ contact_email: data.contact_email || "", contact_number: data.contact_number || "" });
      toast("Profile details saved.");
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      setSaving(false);
    }
  }

  async function connectGmail() {
    setConnectingGmail(true);
    try {
      const { data } = await api.post("/integrations/gmail/connect/");
      window.location.assign(data.authorization_url);
    } catch (error) {
      toast(errorText(error), "error");
      setConnectingGmail(false);
    }
  }

  async function disconnectProvider(provider) {
    try { await api.post(`/integrations/${provider}/disconnect/`); await loadProfile(); toast(`${provider === "gmail" ? "Gmail" : "WhatsApp"} disconnected.`); }
    catch (error) { toast(errorText(error), "error"); }
  }

  async function sendEmail(event) {
    event.preventDefault();
    setSendingEmail(true);
    try {
      await api.post("/integrations/gmail/send/", emailForm);
      setEmailForm({ to: "", subject: "", body: "" });
      toast("Email sent from your connected Gmail account.");
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      setSendingEmail(false);
    }
  }

  function connectWhatsApp() {
    if (!META_READY || !window.FB) {
      toast("Configure Meta App ID and Embedded Signup Configuration ID on the frontend, and use an HTTPS origin.", "error");
      return;
    }
    if (!whatsappSignupStateRef.current) {
      toast("WhatsApp signup security state is still being prepared. Try again in a moment.", "error");
      return;
    }
    const pin = window.prompt("Choose a six-digit WhatsApp Cloud API registration PIN. Keep it private; Meta may ask for it again later.");
    if (pin === null) return;
    if (!/^[0-9]{6}$/.test(pin.trim())) {
      toast("Enter exactly six digits for the WhatsApp registration PIN.", "error");
      return;
    }
    whatsappRegistrationPinRef.current = pin.trim();
    whatsappCodeRef.current = "";
    whatsappSignupRef.current = null;
    whatsappFinalizingRef.current = false;
    setConnectingWhatsApp(true);
    const extras = META_COEXISTENCE_ENABLED
      ? { featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3",
        ...(META_SOLUTION_ID ? { setup: { solutionID: META_SOLUTION_ID } } : {}) }
      : (META_SOLUTION_ID ? { setup: { solutionID: META_SOLUTION_ID } } : {});
    window.FB.login((response) => {
      const code = response?.authResponse?.code;
      if (!code) {
        whatsappRegistrationPinRef.current = "";
        setConnectingWhatsApp(false);
        toast("Meta did not return an authorization code. Complete the Embedded Signup flow and try again.", "error");
        return;
      }
      whatsappCodeRef.current = code;
      finishWhatsAppRef.current?.();
    }, {
      config_id: META_CONFIG_ID,
      auth_type: "rerequest",
      response_type: "code",
      override_default_response_type: true,
      extras,
    });
  }

  if (loading) return <PageSkeleton />;
  if (loadError) {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
        <p className="font-medium">{loadError}</p>
        <button type="button" className="btn-ghost mt-3" onClick={loadProfile}>Retry</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="card p-5 sm:p-6">
        <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-navy-900 text-white">
            <UserRound className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-navy-900">Personal Information</h2>
            <p className="text-xs text-slate-500">Your CRM identity is managed by your administrator.</p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-400 uppercase">
              <UserRound className="h-3.5 w-3.5" /> Name
            </p>
            <div className="input bg-slate-50">{profile.name}</div>
          </div>
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-400 uppercase">
              <AtSign className="h-3.5 w-3.5" /> Login Email
            </p>
            <div className="input break-all bg-slate-50">{profile.login_email}</div>
          </div>
        </div>

        <form className="mt-5 space-y-4" onSubmit={saveProfile}>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="contact-email" label="Personal Email" hint="Optional address for customer correspondence.">
              <input
                id="contact-email"
                className="input"
                type="email"
                autoComplete="email"
                maxLength={254}
                value={form.contact_email}
                onChange={(event) => setForm((current) => ({ ...current, contact_email: event.target.value }))}
                placeholder="you@example.com"
              />
            </FormField>
            <FormField id="contact-number" label="Contact / Mobile Number" hint="Enter 7–15 digits; an optional leading + is accepted.">
              <input
                id="contact-number"
                className="input"
                type="tel"
                autoComplete="tel"
                maxLength={24}
                value={form.contact_number}
                onChange={(event) => setForm((current) => ({ ...current, contact_number: event.target.value }))}
                placeholder="+91 98765 43210"
              />
            </FormField>
          </div>
          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button className="btn" disabled={saving}>
              {saving ? "Saving…" : "Save Profile"}
            </button>
          </div>
        </form>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <ConnectionStatus
          title="Gmail Connection"
          connected={profile.gmail_connected}
          connectedLabel="Gmail Connected"
          description={profile.gmail_connected
            ? `Gmail authorization is connected${profile.gmail_account_email ? ` as ${profile.gmail_account_email}` : ""}.`
            : "Authorize Gmail to send email from your own account. An email address alone does not connect Gmail."}
          icon={Mail}
          connectLabel="Connect Gmail"
          onConnect={connectGmail}
          onDisconnect={() => disconnectProvider("gmail")}
          busy={connectingGmail}
        />
        <ConnectionStatus
          title="WhatsApp Connection"
          connected={profile.whatsapp_connected}
          status={profile.whatsapp_connection_status}
          connectedLabel="WhatsApp Connected"
          description={profile.whatsapp_connected
            ? `WhatsApp Business onboarding is connected${profile.whatsapp_phone_number ? ` as ${profile.whatsapp_phone_number}` : ""}. Connected ${displayDate(profile.whatsapp_connected_at)}. Last webhook activity: ${displayDate(profile.whatsapp_last_webhook_activity)}.`
            : META_READY
              ? "Complete Meta WhatsApp Business onboarding to connect. Entering a phone number alone does not connect WhatsApp."
              : "Meta Embedded Signup is not configured yet. Set the Meta App ID and Configuration ID, and use an HTTPS origin. A contact number alone does not connect WhatsApp."}
          icon={Phone}
          connectLabel={profile.whatsapp_connection_status === "REAUTHORIZATION_REQUIRED" ? "Reconnect WhatsApp" : "Connect My WhatsApp"}
          onConnect={connectWhatsApp}
          onDisconnect={() => disconnectProvider("whatsapp")}
          busy={connectingWhatsApp}
          disabled={!META_READY || !whatsappSignupReady}
        />
      </div>

      {profile.gmail_connected && (
        <section className="card p-5 sm:p-6">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
            <Send className="h-4 w-4 text-teal-700" />
            <h2 className="font-display text-base font-bold text-navy-900">Send Email with Gmail</h2>
          </div>
          <form className="mt-5 space-y-4" onSubmit={sendEmail}>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="gmail-to" label="To" required>
                <input id="gmail-to" className="input" type="email" required maxLength={254}
                  value={emailForm.to} onChange={(event) => setEmailForm((current) => ({ ...current, to: event.target.value }))}
                  placeholder="customer@example.com" />
              </FormField>
              <FormField id="gmail-subject" label="Subject" required>
                <input id="gmail-subject" className="input" required maxLength={200}
                  value={emailForm.subject} onChange={(event) => setEmailForm((current) => ({ ...current, subject: event.target.value }))}
                  placeholder="Follow-up" />
              </FormField>
            </div>
            <FormField id="gmail-body" label="Message" required>
              <textarea id="gmail-body" className="input min-h-32 resize-y" required maxLength={20000}
                value={emailForm.body} onChange={(event) => setEmailForm((current) => ({ ...current, body: event.target.value }))}
                placeholder="Write your email…" />
            </FormField>
            <div className="flex justify-end">
              <button className="btn" disabled={sendingEmail}>
                <Send className="h-4 w-4" />
                {sendingEmail ? "Sending…" : "Send Email"}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
