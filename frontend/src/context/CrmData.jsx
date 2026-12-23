import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";

const CrmContext = createContext(null);

export function useCrm() {
  const value = useContext(CrmContext);
  if (!value) throw new Error("useCrm must be used inside CrmProvider");
  return value;
}

export function CrmProvider({ me, children }) {
  const isAdmin = me.role === "Admin";
  const [leads, setLeads] = useState(null);
  const [users, setUsers] = useState(isAdmin ? null : []);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [focus, setFocus] = useState(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const requests = [api.get("/leads/")];
      if (isAdmin) requests.push(api.get("/users/"));
      const [leadRes, userRes] = await Promise.all(requests);
      setLeads(Array.isArray(leadRes.data) ? leadRes.data : []);
      if (isAdmin) setUsers(Array.isArray(userRes.data) ? userRes.data : []);
      setLastSyncedAt(new Date());
    } catch (err) {
      setError(errorText(err));
      setLeads((current) => current ?? []);
      if (isAdmin) setUsers((current) => current ?? []);
    } finally {
      setRefreshing(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const openRecord = useCallback((page, id) => {
    setFocus({ page, id });
    window.location.hash = page;
  }, []);

  const clearFocus = useCallback(() => setFocus(null), []);

  const value = useMemo(
    () => ({
      me,
      isAdmin,
      leads,
      users,
      error,
      refreshing,
      lastSyncedAt,
      initialLoading: leads === null || (isAdmin && users === null),
      load,
      focus,
      openRecord,
      clearFocus,
    }),
    [me, isAdmin, leads, users, error, refreshing, lastSyncedAt, load, focus, openRecord, clearFocus]
  );

  return <CrmContext.Provider value={value}>{children}</CrmContext.Provider>;
}
