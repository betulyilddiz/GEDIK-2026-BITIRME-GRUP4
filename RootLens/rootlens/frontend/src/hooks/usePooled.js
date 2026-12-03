import { useEffect, useState } from "react";
import { api } from "../api";

// The pooled report and source matrix are expensive on the server and only change when another
// experiment completes. Keep one copy per "number of completed runs" for the whole session.
const cache = { report: new Map(), sources: new Map(), sourceModels: new Map() };

function usePooled(name, load, version) {
  const hit = cache[name].get(version);
  const [state, setState] = useState(hit || { data: null, error: null, loading: true });
  useEffect(() => {
    if (version == null) return undefined;
    const cached = cache[name].get(version);
    if (cached) { setState(cached); return undefined; }
    let alive = true;
    setState((current) => ({ ...current, loading: true }));
    load()
      .then((data) => {
        const next = { data, error: null, loading: false };
        cache[name].set(version, next);
        if (alive) setState(next);
      })
      .catch((error) => { if (alive) setState({ data: null, error, loading: false }); });
    return () => { alive = false; };
  }, [name, load, version]);
  return state;
}

/** `version` should change whenever a run completes (e.g. the count of completed runs). */
export const useReport = (version) => usePooled("report", api.report, version);
export const useSources = (version) => usePooled("sources", api.sources, version);
/** Per-source models (offline study, fixed file): loaded once per session. */
export const useSourceModels = () => usePooled("sourceModels", api.sourceModels, 1);
