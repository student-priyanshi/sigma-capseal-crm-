import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { api, errorText } from "./api";
import { auth, authReady, safeSignOut } from "./firebase";
import AuthScreen from "./components/AuthScreen";
import { ErrorBanner, PageSkeleton } from "./components/Feedback";
import Header from "./components/Header";
import Sidebar, { NAV, pageMeta } from "./components/Sidebar";
import { ToastProvider } from "./components/Toast";
import { CrmProvider, useCrm } from "./context/CrmData";
import Login from "./Login.jsx";

const PAGES = {
  dashboard: lazy(() => import("./pages/Dashboard.jsx")),
  leads: lazy(() => import("./pages/LeadsPage.jsx")),
  team: lazy(() => import("./pages/SalesTeam.jsx")),
  conversations: lazy(() => import("./pages/Conversations.jsx")),
  whatsapp: lazy(() => import("./pages/WhatsAppInbox.jsx")),
  followups: lazy(() => import("./pages/Followups.jsx")),
  ai: lazy(() => import("./pages/AiIntelligence.jsx")),
  reports: lazy(() => import("./pages/Reports.jsx")),
  settings: lazy(() => import("./pages/Settings.jsx")),
  profile: lazy(() => import("./pages/Profile.jsx")),
};

function readPage() {
  const id = window.location.hash.replace(/^#/, "");
  return PAGES[id] ? id : "dashboard";
}

function Workspace({ me, onLogout }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(readPage);
  const { error, load } = useCrm();
  const isAdmin = me.role === "Admin";
  const allowed = NAV.some((item) => item.id === page && (!item.admin || isAdmin));
  const current = allowed ? page : "dashboard";
  const meta = pageMeta(current, isAdmin);
  const Page = PAGES[current];

  useEffect(() => {
    document.title = `${meta.title} · Sigma CapSeal CRM`;
  }, [meta.title]);

  useEffect(() => {
    function sync() {
      setPage(readPage());
    }
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function navigate(id) {
    window.location.hash = id;
    setPage(id);
    setOpen(false);
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        page={current}
        isAdmin={isAdmin}
        me={me}
        open={open}
        onNavigate={navigate}
        onClose={() => setOpen(false)}
        onLogout={onLogout}
      />
      <div className="lg:pl-64">
        <Header
          title={meta.title}
          subtitle={meta.subtitle}
          onMenu={() => setOpen(true)}
          onNavigate={navigate}
        />
        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
          {error && <ErrorBanner message={error} onRetry={load} />}
          <Suspense fallback={<PageSkeleton />}>
            <Page />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function Shell({ me, onLogout }) {
  return (
    <CrmProvider me={me}>
      <Workspace me={me} onLogout={onLogout} />
    </CrmProvider>
  );
}

export default function App() {
  const [session, setSession] = useState({ status: "loading" });
  const seqRef = useRef(0);
  const inFlightRef = useRef(null);
  const verifiedUidRef = useRef(null);

  const handleLogout = useCallback(async () => {
    seqRef.current += 1;
    inFlightRef.current = null;
    verifiedUidRef.current = null;
    setSession((prev) => (prev.status === "out" ? prev : { status: "out" }));
    await safeSignOut();
  }, []);

  const restoreSession = useCallback(async (user, { force = false } = {}) => {
    if (!user?.emailVerified) {
      seqRef.current += 1;
      inFlightRef.current = null;
      verifiedUidRef.current = null;
      setSession((prev) => (prev.status === "out" ? prev : { status: "out" }));
      return;
    }

    if (!force && verifiedUidRef.current === user.uid) {
      return;
    }
    if (!force && inFlightRef.current?.uid === user.uid) {
      return inFlightRef.current.promise;
    }

    const seq = ++seqRef.current;
    setSession((prev) => (prev.status === "in" && verifiedUidRef.current === user.uid ? prev : { status: "loading" }));

    const promise = (async () => {
      try {
        const token = await user.getIdToken();
        const { data } = await api.get("/auth/me/", {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          _skipAuthToken: Boolean(token),
        });
        if (seq !== seqRef.current) return;
        verifiedUidRef.current = user.uid;
        setSession({ status: "in", me: data });
      } catch (err) {
        if (seq !== seqRef.current) return;
        verifiedUidRef.current = null;
        const httpStatus = err?.response?.status;
        const retryable = !err?.response || httpStatus >= 500;
        setSession({ status: "denied", message: errorText(err), retryable });
      } finally {
        if (inFlightRef.current?.promise === promise) {
          inFlightRef.current = null;
        }
      }
    })();

    inFlightRef.current = { uid: user.uid, promise };
    return promise;
  }, []);

  useEffect(() => {
    if (!auth) {
      setSession({ status: "setup" });
      return undefined;
    }
    let active = true;
    let unsubscribe = () => {};

    authReady.then(() => {
      if (!active) return;
      unsubscribe = onAuthStateChanged(auth, (user) => {
        restoreSession(user);
      });
    });

    return () => {
      active = false;
      seqRef.current += 1;
      inFlightRef.current = null;
      unsubscribe();
    };
  }, [restoreSession]);

  const { status, me, message, retryable } = session;

  return (
    <ToastProvider>
      {status === "loading" && (
        <AuthScreen>
          <div className="flex items-center gap-3 text-sm text-slate-600">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-teal-700 border-t-transparent" />
            <span>Verifying your Sigma CapSeal CRM session…</span>
          </div>
        </AuthScreen>
      )}
      {status === "setup" && (
        <AuthScreen>
          <p className="rounded-lg bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">
            Add your Firebase configuration values to <code className="font-mono text-xs">frontend/.env</code> and restart the dev server.
          </p>
        </AuthScreen>
      )}
      {status === "out" && <Login />}
      {status === "denied" && (
        <AuthScreen>
          <p role="alert" className="rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800 ring-1 ring-rose-200">
            {message}
          </p>
          <div className="mt-4 flex flex-col gap-2">
            {retryable && (
              <button
                type="button"
                className="btn w-full"
                onClick={() => restoreSession(auth?.currentUser, { force: true })}
              >
                Retry connection
              </button>
            )}
            <button
              type="button"
              className={retryable ? "btn-ghost w-full" : "btn w-full"}
              onClick={handleLogout}
            >
              Log out and switch account
            </button>
          </div>
        </AuthScreen>
      )}
      {status === "in" && <Shell me={me} onLogout={handleLogout} />}
    </ToastProvider>
  );
}
