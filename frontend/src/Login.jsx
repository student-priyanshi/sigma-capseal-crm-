import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from "firebase/auth";
import { auth, safeSignOut } from "./firebase";
import Brand from "./components/Brand";

const FIREBASE_ERRORS = {
  "auth/invalid-email": "Please enter a valid work email address.",
  "auth/user-disabled": "This account has been disabled. Contact your CRM administrator.",
  "auth/user-not-found": "No Firebase account was found for that email. Use Create Account if your admin added you.",
  "auth/wrong-password": "Incorrect email or password. Please try again or reset your password.",
  "auth/invalid-credential": "Incorrect email or password. Please try again or use Forgot password?",
  "auth/invalid-login-credentials": "Incorrect email or password. Please try again or use Forgot password?",
  "auth/too-many-requests": "Too many attempts. Please wait a few minutes before trying again.",
  "auth/weak-password": "Password is too weak. Please use at least 6 characters.",
  "auth/email-already-in-use": "This email is already registered. Please sign in with your password.",
  "auth/network-request-failed": "Network error. Please check your internet connection and try again.",
  "auth/missing-email": "Please enter your email address.",
  "auth/missing-password": "Please enter your password.",
  "auth/operation-not-allowed": "Email/password sign-in is not enabled in Firebase configuration.",
};

function friendly(error) {
  return FIREBASE_ERRORS[error?.code] || "Authentication could not be completed. Please try again.";
}

export default function Login() {
  const [mode, setMode] = useState("login"); // "login" | "register" | "reset"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [busy, setBusy] = useState(false);

  // Prevents duplicate submissions on rapid clicks and avoids repeated signUp calls for known existing emails.
  const inFlightRef = useRef(false);
  const knownRegisteredRef = useRef(new Set());

  function switchMode(nextMode, nextFeedback = null) {
    setMode(nextMode);
    setFeedback(nextFeedback);
  }

  async function handleAuthSubmit(isRegister) {
    if (inFlightRef.current || busy) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setFeedback({ tone: "error", title: "Email required", text: "Please enter your work email address." });
      return;
    }
    if (!password || password.length < 6) {
      setFeedback({ tone: "error", title: "Invalid password", text: "Password must be at least 6 characters." });
      return;
    }

    // Never repeatedly call Firebase signUp for an email already known to be registered.
    if (isRegister && knownRegisteredRef.current.has(cleanEmail)) {
      switchMode("login", {
        tone: "info",
        title: "Account already exists",
        text: "This email is already registered. Sign in with your password below, or click Forgot password? to reset it.",
      });
      return;
    }

    inFlightRef.current = true;
    setBusy(true);
    setFeedback(null);

    try {
      const action = isRegister ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
      const { user } = await action(auth, cleanEmail, password);
      knownRegisteredRef.current.add(cleanEmail);

      if (!user.emailVerified) {
        let verificationMessage =
          "A verification link has been sent to your inbox (check spam if needed). Open that link first, then sign in.";
        try {
          await sendEmailVerification(user);
        } catch (verifyErr) {
          if (verifyErr?.code === "auth/too-many-requests") {
            verificationMessage =
              "Your email is not verified yet, and a verification email was already sent recently. Check your inbox or spam folder, then sign in.";
          }
        } finally {
          await safeSignOut();
        }

        if (isRegister) {
          knownRegisteredRef.current.add(cleanEmail);
          switchMode("login", {
            tone: "success",
            title: "Verify your email to continue",
            text: verificationMessage,
          });
        } else {
          setFeedback({
            tone: "info",
            title: "Email verification required",
            text: verificationMessage,
          });
        }
      }
    } catch (error) {
      if (error?.code === "auth/email-already-in-use") {
        knownRegisteredRef.current.add(cleanEmail);
        switchMode("login", {
          tone: "info",
          title: "Email already registered",
          text: "An account for this email already exists. We switched you to Sign In — enter your password or use Forgot password? if needed.",
        });
      } else {
        if (error?.code === "auth/wrong-password" || error?.code === "auth/user-disabled") {
          knownRegisteredRef.current.add(cleanEmail);
        }
        setFeedback({
          tone: "error",
          title: isRegister ? "Could not create account" : "Sign in failed",
          text: friendly(error),
        });
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  async function resetPassword() {
    if (inFlightRef.current || busy) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setFeedback({ tone: "error", title: "Email required", text: "Enter your work email address first." });
      return;
    }

    inFlightRef.current = true;
    setBusy(true);
    setFeedback(null);

    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setFeedback({
        tone: "success",
        title: "Password reset email sent",
        text: "Check your inbox (and spam folder) for the reset link, set a new password, and return here to sign in.",
      });
    } catch (error) {
      setFeedback({ tone: "error", title: "Could not send reset email", text: friendly(error) });
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  const heading =
    mode === "reset"
      ? "Reset your password"
      : mode === "register"
        ? "Activate CRM account"
        : "Sign in to your workspace";

  const subheading =
    mode === "reset"
      ? "We will send a secure Firebase password reset link to your registered email."
      : mode === "register"
        ? "First-time setup for a new email provisioned by your CRM administrator."
        : "Enter your verified company credentials to access Sigma CapSeal CRM.";

  return (
    <main className="grid min-h-screen bg-slate-50 lg:grid-cols-12">
      {/* Left Enterprise Brand Panel */}
      <section className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 px-12 py-10 text-white lg:col-span-5 lg:flex xl:px-14">
        <div
          className="pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-teal-500/10 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-cyan-500/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <div className="h-32 w-64 overflow-hidden rounded-xl bg-white shadow-xs ring-1 ring-white/20 sm:h-36 sm:w-72">
            <img
              src="/sigma-capseal-logo.jpg"
              alt="Sigma CapSeal — Induction Cap Sealing Solutions"
              className="h-full w-full object-cover object-center"
            />
          </div>
        </div>

        <div className="relative z-10 my-auto max-w-md py-8">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/15 px-3 py-1 text-xs font-semibold text-teal-200 ring-1 ring-teal-400/25">
            <Sparkles className="h-3.5 w-3.5" />
            Enterprise Revenue Operations
          </span>
          <h1 className="font-display mt-5 text-3xl leading-tight font-bold tracking-tight text-white xl:text-4xl">
            Every cap-seal opportunity, tracked with precision.
          </h1>
          <p className="mt-4 text-sm leading-6 text-slate-300 xl:text-base">
            Built for Sigma CapSeal sales teams and leadership to monitor pipeline velocity, follow-ups, and customer context in real time.
          </p>

          <div className="mt-8 space-y-3">
            <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-xs">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-500/20 text-teal-300">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">Role-Scoped Workspace</p>
                <p className="mt-0.5 text-xs leading-5 text-slate-300">
                  Admins oversee company-wide revenue and team access; salespeople view only their assigned pipeline.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-xs">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-500/20 text-teal-300">
                <Users className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">Verified Firebase Access</p>
                <p className="mt-0.5 text-xs leading-5 text-slate-300">
                  Protected with Firebase token verification and email confirmation before workspace access is granted.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-5 text-xs text-slate-400">
          <span>Sigma CapSeal CRM · Phase 3</span>
          <span>Secure Enterprise Access</span>
        </div>
      </section>

      {/* Right Authentication Form */}
      <section className="flex flex-col items-center justify-center px-4 py-10 sm:px-8 lg:col-span-7">
        <div className="w-full max-w-md">
          <div className="mb-8 flex justify-center lg:hidden">
            <Brand />
          </div>

          <div className="card p-6 sm:p-8">
            {mode !== "reset" && (
              <div className="mb-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => switchMode("login")}
                  className={`rounded-lg py-2 text-xs font-semibold transition sm:text-sm ${
                    mode === "login"
                      ? "bg-white text-navy-900 shadow-xs"
                      : "text-slate-500 hover:text-navy-900"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => switchMode("register")}
                  className={`rounded-lg py-2 text-xs font-semibold transition sm:text-sm ${
                    mode === "register"
                      ? "bg-white text-navy-900 shadow-xs"
                      : "text-slate-500 hover:text-navy-900"
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            <h2 className="font-display text-2xl font-bold tracking-tight text-navy-900">{heading}</h2>
            <p className="mt-1.5 text-sm leading-5 text-slate-500">{subheading}</p>

            <form
              className="mt-6 space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (mode === "reset") resetPassword();
                else handleAuthSubmit(mode === "register");
              }}
            >
              <div>
                <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
                  Work Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="email"
                    className="input pl-10"
                    type="email"
                    required
                    disabled={busy}
                    autoComplete="email"
                    placeholder="name@sigmacapseal.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
              </div>

              {mode !== "reset" && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                      Password
                    </label>
                    {mode === "login" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => switchMode("reset")}
                        className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline disabled:opacity-50"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="password"
                      className="input pr-11 pl-10"
                      type={showPassword ? "text" : "password"}
                      required
                      disabled={busy}
                      minLength={6}
                      autoComplete={mode === "register" ? "new-password" : "current-password"}
                      placeholder="Minimum 6 characters"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              {feedback && (
                <div
                  role={feedback.tone === "error" ? "alert" : "status"}
                  className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm ${
                    feedback.tone === "error"
                      ? "border-rose-200 bg-rose-50 text-rose-900"
                      : feedback.tone === "info"
                        ? "border-amber-200 bg-amber-50 text-amber-950"
                        : "border-teal-200 bg-teal-50 text-teal-950"
                  }`}
                >
                  {feedback.tone === "error" ? (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  ) : feedback.tone === "info" ? (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
                  )}
                  <div>
                    <p className="font-semibold">{feedback.title}</p>
                    <p className="mt-0.5 text-xs leading-5 opacity-90">{feedback.text}</p>
                  </div>
                </div>
              )}

              <button type="submit" className="btn w-full py-2.5" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {busy
                  ? "Processing…"
                  : mode === "reset"
                    ? "Send password reset link"
                    : mode === "register"
                      ? "Create account & send verification"
                      : "Sign in to CRM"}
              </button>
            </form>

            {mode === "reset" && (
              <div className="mt-4 text-center">
                <button
                  type="button"
                  disabled={busy}
                  className="text-sm font-semibold text-teal-700 hover:text-teal-800 hover:underline"
                  onClick={() => switchMode("login")}
                >
                  Back to sign in
                </button>
              </div>
            )}

            <div className="mt-6 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
              <p>
                Already have a Firebase login? Stay on <strong>Sign In</strong>. New users must be added by an administrator and verify their email link before signing in.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
