import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { isActive, latestComplete, visibleRuns } from "../lib/derive";
import { presets } from "../lib/labels";

export const StudyContext = createContext(null);
export const useStudy = () => useContext(StudyContext);

const RUN_POLL_MS = 4000;
const DASHBOARD_POLL_MS = 15000;

// A finished run's detail no longer changes, unless the late-trace check is still adding spans.
const stable = (detail) => detail && (detail.phase === "cancelled"
  || (detail.phase === "complete" && detail.late_arrivals?.state !== "pending"));

const summaryOf = (run) => ({
  id: run.id, service: run.service, phase: run.phase, started_at: run.started_at, completed_at: run.completed_at,
  fault_variant: run.configuration?.fault_variant, load_profile: run.configuration?.load_profile,
});

function readModel() {
  try { return localStorage.getItem("rootlens-model") || "OneClassSVM"; } catch { return "OneClassSVM"; }
}

export function StudyProvider({ children }) {
  /* Source status (/dashboard) */
  const [dashboard, setDashboard] = useState(null);
  const [dashboardError, setDashboardError] = useState(false);
  const refreshDashboard = useCallback(async () => {
    try { setDashboard(await api.dashboard()); setDashboardError(false); } catch { setDashboardError(true); }
  }, []);
  useEffect(() => {
    refreshDashboard();
    const id = setInterval(refreshDashboard, DASHBOARD_POLL_MS);
    return () => clearInterval(id);
  }, [refreshDashboard]);
  const [collecting, setCollecting] = useState(false);
  const collectNow = useCallback(async () => {
    setCollecting(true);
    try { await api.collectNow(); } catch { /* the dashboard refresh below reports the state */ }
    await refreshDashboard();
    setCollecting(false);
  }, [refreshDashboard]);

  /* Experiments */
  const [runs, setRuns] = useState(null);
  const [details, setDetails] = useState({});
  const [selectedId, setSelectedId] = useState(null);
  const [lastLiveId, setLastLiveId] = useState(null);
  const [connectionIssue, setConnectionIssue] = useState("");
  const mutation = useRef(0);
  const detailsRef = useRef(details);
  detailsRef.current = details;

  const list = runs || [];
  const liveEntry = list.find((run) => isActive(run.phase)) || null;
  const resultId = selectedId || latestComplete(list)?.id || visibleRuns(list)[0]?.id || null;

  useEffect(() => { if (liveEntry) setLastLiveId(liveEntry.id); }, [liveEntry?.id]);

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function poll() {
      const version = mutation.current;
      try {
        const entries = await api.runs(controller.signal);
        const live = entries.find((run) => isActive(run.phase))?.id;
        const auto = selectedId || latestComplete(entries)?.id || visibleRuns(entries)[0]?.id;
        const wanted = [...new Set([live, auto, lastLiveId].filter(Boolean))]
          .filter((id) => !stable(detailsRef.current[id]));
        const fetched = await Promise.all(wanted.map((id) => api.run(id, controller.signal).catch(() => null)));
        if (controller.signal.aborted || version !== mutation.current) return;
        setRuns(entries);
        setDetails((current) => {
          const next = { ...current };
          fetched.forEach((detail) => { if (detail) next[detail.id] = detail; });
          return next;
        });
        setConnectionIssue("");
      } catch {
        if (!controller.signal.aborted) {
          setConnectionIssue("Analiz servisine ulaşılamıyor. Docker servislerini kontrol et; ekrandaki eski sonuçlar canlı veri sayılmaz.");
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, RUN_POLL_MS);
      }
    }
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [selectedId, lastLiveId]);

  /* What the result screens look at */
  const [model, setModelState] = useState(readModel);
  const setModel = useCallback((value) => {
    setModelState(value);
    try { localStorage.setItem("rootlens-model", value); } catch { /* private mode */ }
  }, []);
  const [windowStart, setWindowStart] = useState("");
  useEffect(() => { setWindowStart(""); }, [resultId]);

  /* New-experiment form, kept here so it survives navigation */
  const [service, setServiceState] = useState("payment");
  const [variant, setVariant] = useState(presets.payment.default);
  const [loadProfile, setLoadProfile] = useState("normal");
  const [note, setNote] = useState("");
  const setService = useCallback((value) => { setServiceState(value); setVariant(presets[value].default); }, []);

  const [diagnostic, setDiagnostic] = useState(null);
  const [checkedService, setCheckedService] = useState("");
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");

  const check = useCallback(async () => {
    const target = service;
    setChecking(true); setIssue("");
    try { const data = await api.check(target); setDiagnostic(data); setCheckedService(target); return data; }
    catch (error) { setIssue(error.message); return null; }
    finally { setChecking(false); }
  }, [service]);

  const remember = useCallback((updated) => {
    setDetails((current) => ({ ...current, [updated.id]: updated }));
    setRuns((items) => [summaryOf(updated), ...(items || []).filter((item) => item.id !== updated.id)]);
  }, []);

  const mutate = useCallback(async (task) => {
    mutation.current += 1;
    setBusy(true); setIssue("");
    try { return await task(); }
    catch (error) { setIssue(error.message); return null; }
    finally { mutation.current += 1; setBusy(false); }
  }, []);

  const start = useCallback(() => mutate(async () => {
    const created = await api.start({ service, fault_variant: variant, load_profile: loadProfile, operator_note: note });
    remember(created);
    setLastLiveId(created.id);
    return created;
  }), [mutate, remember, service, variant, loadProfile, note]);

  /** apply-fault | fault | stop on the given (live) run. */
  const act = useCallback((id, action) => mutate(async () => {
    const updated = await api.act(id, action);
    remember(updated);
    return updated;
  }), [mutate, remember]);

  const clearFinished = useCallback(() => {
    setLastLiveId(null); setDiagnostic(null); setCheckedService(""); setIssue("");
  }, []);

  const value = useMemo(() => ({
    dashboard, dashboardError, refreshDashboard, collectNow, collecting,
    runs, loadingRuns: runs === null, details, connectionIssue,
    liveEntry, liveRun: liveEntry ? details[liveEntry.id] || null : null,
    finishedRun: !liveEntry && lastLiveId ? details[lastLiveId] || null : null,
    clearFinished,
    resultId, resultRun: resultId ? details[resultId] || null : null,
    selectRun: setSelectedId, selectedId,
    completedCount: list.filter((run) => run.phase === "complete").length,
    model, setModel, windowStart, setWindowStart,
    form: { service, variant, loadProfile, note }, setService, setVariant, setLoadProfile, setNote,
    diagnostic, checkedService, checking, check,
    busy, issue, setIssue, start, act,
  }), [dashboard, dashboardError, refreshDashboard, collectNow, collecting, runs, details, connectionIssue, liveEntry,
    lastLiveId, clearFinished, resultId, model, setModel, windowStart, service, variant, loadProfile, note, setService,
    diagnostic, checkedService, checking, check, busy, issue, start, act, list]);

  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>;
}
