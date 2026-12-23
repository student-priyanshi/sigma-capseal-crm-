import { initializeApp } from "firebase/app";
import { getAuth, signOut } from "firebase/auth";

const env = import.meta.env;

// These web values are public identifiers, not secret keys.
export const auth = env.VITE_FIREBASE_API_KEY
  ? getAuth(
      initializeApp({
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        appId: env.VITE_FIREBASE_APP_ID,
      })
    )
  : null;

// Resolves once Firebase restores persisted auth state after page refresh or new tab.
export const authReady = auth ? auth.authStateReady() : Promise.resolve();

export async function safeSignOut() {
  if (!auth) return;
  try {
    await signOut(auth);
  } catch {
    // Allow callers to finish local session cleanup even if signOut fails.
  }
}
