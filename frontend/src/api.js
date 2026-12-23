import axios from "axios";
import { auth, authReady } from "./firebase";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://127.0.0.1:8000/api",
  timeout: 20000,
});

const REFRESH_COOLDOWN_MS = 10000;
let refreshPromise = null;
let lastForcedRefresh = { uid: null, token: null, at: 0 };

function setAuthHeader(config, token) {
  config.headers = config.headers || {};
  if (typeof config.headers.set === "function") {
    config.headers.set("Authorization", `Bearer ${token}`);
  } else {
    config.headers.Authorization = `Bearer ${token}`;
  }
}

function getAuthHeader(config) {
  if (!config?.headers) return "";
  if (typeof config.headers.get === "function") {
    return config.headers.get("Authorization") || "";
  }
  return config.headers.Authorization || "";
}

async function refreshIdTokenSingleFlight(user) {
  if (!refreshPromise) {
    refreshPromise = user
      .getIdToken(true)
      .then((freshToken) => {
        if (typeof freshToken === "string" && freshToken.trim()) {
          lastForcedRefresh = { uid: user.uid, token: freshToken, at: Date.now() };
          return freshToken;
        }
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.request.use(async (config) => {
  if (config._skipAuthToken) {
    return config;
  }
  await authReady;
  const user = auth?.currentUser;
  if (user) {
    const token = await user.getIdToken();
    if (typeof token === "string" && token.trim()) {
      setAuthHeader(config, token);
    }
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error?.config;
    const status = error?.response?.status;
    const user = auth?.currentUser;

    if (status === 401 && original && !original._retried && user) {
      const sentHeader = getAuthHeader(original);
      const sentToken = sentHeader.startsWith("Bearer ") ? sentHeader.slice(7).trim() : "";
      const recentlyForcedSameToken =
        lastForcedRefresh.uid === user.uid &&
        lastForcedRefresh.token === sentToken &&
        Date.now() - lastForcedRefresh.at < REFRESH_COOLDOWN_MS;

      if (recentlyForcedSameToken) {
        return Promise.reject(error);
      }

      original._retried = true;
      original._skipAuthToken = true;
      try {
        const freshToken = await refreshIdTokenSingleFlight(user);
        if (freshToken) {
          setAuthHeader(original, freshToken);
          return api(original);
        }
      } catch {
        // Fall through and surface the 401 error if token refresh fails.
      }
    }
    return Promise.reject(error);
  }
);

export function errorText(error) {
  const detail = error?.response?.data?.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail) && detail.length) return detail.map(String).join(" ");
  if (error?.response?.status === 401) return "Login expired or invalid. Please log in again.";
  return "Cannot reach the server. Please try again.";
}
