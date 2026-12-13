// Adds the model study's results (SVM, Random Forest, XGBoost, LSTM, Ensemble) to a run from the analyzer, so the
// result pages show the same methods as the comparison pages. Source: src/data/calisma_deneyler.json, made by
// rootlens/tools/arayuz_verisi.py from the leave-one-experiment-out study (each experiment scored by models that
// never saw it). Alarm scores are doubled there, so above 1 is an alarm as everywhere else in the dashboard.
let cache = null;
const load = () => (cache ||= import("../data/calisma_deneyler.json").then((module) => module.default));

export async function withStudy(run) {
  if (!run?.result?.windows) return run;
  const data = await load();
  const study = data.runs[run.id];
  if (!study) return { ...run, inStudy: false };
  const index = new Map(study.cells.map(([s, m], i) => [`${study.services[s]}|${study.minutes[m]}`, i]));

  const windows = run.result.windows.map((window) => {
    const i = index.get(`${window.service}|${window.window_start}`);
    if (i == null) return window;
    const scores = { ...window.scores };
    for (const method of data.methods) scores[method] = study.scores[method][i][0];
    return { ...window, scores };
  });

  const time_buckets = (run.result.time_buckets || []).map((bucket) => {
    const rankings = { ...bucket.rankings };
    for (const method of data.methods) {
      const list = [];
      study.cells.forEach(([s, m], i) => {
        if (study.minutes[m] !== bucket.window_start) return;
        const [alarm, root] = study.scores[method][i];
        if (root == null) return;
        list.push({ service: study.services[s], score: alarm, rank_score: root, tie_strength: root, dependency_bonus: 0,
          dependency_penalty: 0, caller_services: [], downstream_trace_count: 0, upstream_trace_count: 0 });
      });
      list.sort((a, b) => b.rank_score - a.rank_score || a.service.localeCompare(b.service));
      rankings[method] = list.map((item, k) => ({ ...item, role: k === 0 ? "root_candidate" : (item.score ?? 0) > 1 ? "anomalous" : null }));
    }
    return { ...bucket, rankings };
  });

  const evaluation = { ...run.result.evaluation, methods: { ...run.result.evaluation?.methods, ...study.evaluation } };
  const threshold = run.result.model_matrix?.rows?.["Eşik kuralı"];
  const model_matrix = { ...run.result.model_matrix, rows: { ...(threshold ? { "Eşik kuralı": threshold } : {}), ...study.matrix } };
  return {
    ...run, inStudy: true,
    detection_seconds: { ...run.detection_seconds, ...study.detection },
    result: { ...run.result, windows, time_buckets, evaluation, model_matrix },
  };
}
