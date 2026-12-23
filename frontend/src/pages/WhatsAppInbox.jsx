import { useEffect, useMemo, useRef, useState } from "react";
import { Check, CheckCheck, Circle, Eraser, MessageCircle, Send } from "lucide-react";
import { api, errorText } from "../api";
import { auth } from "../firebase";
import { useCrm } from "../context/CrmData";

function wsUrl() {
  const base = new URL(api.defaults.baseURL);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = "/ws/whatsapp/";
  base.search = "";
  return base.toString();
}

export default function WhatsAppInbox() {
  const { leads = [] } = useCrm();
  const [connected, setConnected] = useState(false);
  const [socketState, setSocketState] = useState("connecting");
  const [chats, setChats] = useState({});
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState("");
  const [newNumber, setNewNumber] = useState("");
  const [error, setError] = useState("");
  const socketRef = useRef(null);
  const chatsRef = useRef(chats);
  chatsRef.current = chats;

  useEffect(() => {
    let active = true;
    let socket;
    (async () => {
      try {
        const { data } = await api.get("/integrations/whatsapp/status/");
        if (!active) return;
        setConnected(Boolean(data.connected));
        if (!data.connected) { setSocketState("disconnected"); return; }
        const token = await auth?.currentUser?.getIdToken();
        if (!token || !active) { setSocketState("disconnected"); return; }
        socket = new WebSocket(wsUrl());
        socketRef.current = socket;
        socket.onopen = () => socket.send(JSON.stringify({ type: "authenticate", token }));
        socket.onmessage = (event) => {
          let item;
          try { item = JSON.parse(event.data); } catch { return; }
          if (item.type === "ready") { setSocketState("live"); return; }
          if (item.type === "status") {
            setChats((old) => Object.fromEntries(Object.entries(old).map(([phone, chat]) => [phone, {
              ...chat, messages: chat.messages.map((message) => message.id === item.message_id
                ? { ...message, status: item.status } : message),
            }])));
            return;
          }
          if (item.type === "contact") {
            if (!item.customer_phone || item.action === "remove") return;
            setChats((old) => ({ ...old, [item.customer_phone]: {
              ...(old[item.customer_phone] || {}), phone: item.customer_phone,
              name: item.customer || old[item.customer_phone]?.name || item.customer_phone,
              messages: old[item.customer_phone]?.messages || [],
            } }));
            return;
          }
          if (item.type !== "message" || !item.customer_phone) return;
          setChats((old) => {
            const chat = old[item.customer_phone] || { phone: item.customer_phone, name: item.customer || item.customer_phone, messages: [] };
            if (item.message_id && chat.messages.some((message) => message.id === item.message_id)) return old;
            return { ...old, [item.customer_phone]: { ...chat, name: item.customer || chat.name,
              leadId: item.lead_id || chat.leadId,
              messages: [...chat.messages, { id: item.message_id || crypto.randomUUID(), direction: item.direction,
                text: item.text, status: item.status, timestamp: item.timestamp }] } };
          });
          setSelected((current) => current || item.customer_phone);
        };
        socket.onerror = () => { if (active) setSocketState("offline"); };
        socket.onclose = () => { if (active) setSocketState("offline"); };
      } catch (requestError) {
        if (active) { setError(errorText(requestError)); setSocketState("offline"); }
      }
    })();
    return () => {
      active = false;
      socket?.close(1000, "session ended");
      socketRef.current = null;
    };
  }, []);

  const leadChats = useMemo(() => (leads || []).filter((lead) => String(lead.Phone || "").replace(/\D/g, "").length >= 7)
    .map((lead) => ({ phone: String(lead.Phone).replace(/\D/g, ""), name: lead["Company Name"], leadId: lead["Lead ID"] })), [leads]);
  const chatList = Object.values(chats).sort((a, b) => (b.messages.at(-1)?.timestamp || 0) - (a.messages.at(-1)?.timestamp || 0));
  const activeChat = chats[selected];

  function clearSession() {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: "clear" }));
    }
    setChats({});
    setSelected("");
    setDraft("");
    setError("");
  }

  function startChat(phone, name, leadId = "") {
    const number = String(phone || "").replace(/\D/g, "");
    if (number.length < 7 || number.length > 15) { setError("Enter a valid international customer number."); return; }
    setChats((old) => ({ ...old, [number]: old[number] || { phone: number, name: name || number, leadId, messages: [] } }));
    setSelected(number);
    setNewNumber("");
    setError("");
  }

  async function sendMessage(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !activeChat) return;
    setError("");
    try {
      const { data } = await api.post("/integrations/whatsapp/send/", {
        lead_id: activeChat.leadId || "", customer_phone: activeChat.phone, text,
      });
      setChats((old) => {
        const chat = old[activeChat.phone];
        if (data.message_id && chat.messages.some((message) => message.id === data.message_id)) return old;
        return { ...old, [activeChat.phone]: { ...chat,
          messages: [...chat.messages, { id: data.message_id || crypto.randomUUID(), direction: "outbound",
            text, status: "sent", timestamp: data.timestamp }] } };
      });
      setDraft("");
    } catch (sendError) { setError(errorText(sendError)); }
  }

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal-50 text-teal-700"><MessageCircle className="h-5 w-5" /></span>
          <div><h2 className="font-display font-bold text-navy-900">WhatsApp Inbox</h2>
            <p className="text-xs text-slate-500">{connected ? `Your number · session ${socketState}` : "Connect your WhatsApp number in My Profile"}</p></div>
          <Circle className={`h-2.5 w-2.5 ${socketState === "live" ? "fill-teal-500 text-teal-500" : "fill-slate-300 text-slate-300"}`} />
        </div>
        <button type="button" onClick={clearSession} className="btn-ghost"><Eraser className="h-4 w-4" /> Clear session</button>
      </header>
      {error && <p role="alert" className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p>}
      <div className="grid min-h-[580px] md:grid-cols-[280px_1fr]">
        <aside className="border-b border-slate-100 md:border-b-0 md:border-r">
          <div className="space-y-2 border-b border-slate-100 p-3">
            <p className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Start chat</p>
            <div className="flex gap-2"><input className="input min-w-0" aria-label="Customer WhatsApp number" placeholder="International number" value={newNumber} onChange={(event) => setNewNumber(event.target.value)} />
              <button className="btn" type="button" onClick={() => startChat(newNumber, "")}>Add</button></div>
          </div>
          <div className="max-h-[460px] overflow-auto">
            {chatList.map((chat) => <button key={chat.phone} type="button" onClick={() => setSelected(chat.phone)}
              className={`w-full border-b border-slate-50 px-4 py-3 text-left hover:bg-slate-50 ${selected === chat.phone ? "bg-teal-50/70" : ""}`}>
              <span className="block truncate text-sm font-semibold text-navy-900">{chat.name || chat.phone}</span>
              <span className="mt-1 block truncate text-xs text-slate-500">{chat.messages.at(-1)?.text || chat.phone}</span>
            </button>)}
            {chatList.length === 0 && <p className="p-4 text-sm text-slate-500">Chats received during this CRM session appear here. Existing history is not loaded.</p>}
          </div>
          <div className="border-t border-slate-100 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">CRM leads</p>
            {leadChats.slice(0, 12).map((lead) => <button key={lead.leadId} type="button" className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-sm text-slate-600 hover:bg-slate-50" onClick={() => startChat(lead.phone, lead.name, lead.leadId)}>{lead.name} · {lead.phone}</button>)}
          </div>
        </aside>
        <div className="flex min-h-[580px] flex-col bg-slate-50/50">
          {activeChat ? <>
            <div className="border-b border-slate-100 bg-white px-4 py-3"><p className="font-semibold text-navy-900">{activeChat.name}</p><p className="text-xs text-slate-500">+{activeChat.phone}</p></div>
            <div className="flex-1 space-y-3 overflow-auto p-4">
              {activeChat.messages.map((message) => <div key={message.id} className={`flex ${message.direction === "outbound" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${message.direction === "outbound" ? "bg-teal-700 text-white" : "bg-white text-slate-800"}`}>
                  <p className="whitespace-pre-wrap break-words">{message.text}</p>
                  {message.direction === "outbound" && <span className="mt-1 flex justify-end text-[10px] opacity-75">{message.status === "read" ? <CheckCheck className="h-3.5 w-3.5" /> : message.status === "delivered" ? <CheckCheck className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}</span>}
                </div>
              </div>)}
            </div>
            <form onSubmit={sendMessage} className="flex gap-2 border-t border-slate-100 bg-white p-3">
              <input className="input min-w-0 flex-1" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Message (available within WhatsApp's customer service window)" maxLength={4096} />
              <button type="submit" className="btn" disabled={!draft.trim()}><Send className="h-4 w-4" /><span className="sr-only">Send message</span></button>
            </form>
          </> : <div className="grid flex-1 place-items-center p-8 text-center text-sm text-slate-500">Select or start a chat. Messages and contacts stay in this browser session only.</div>}
        </div>
      </div>
    </section>
  );
}
