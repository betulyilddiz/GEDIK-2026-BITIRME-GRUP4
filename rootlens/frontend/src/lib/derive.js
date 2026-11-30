// Pure helpers that turn an API "run" object into what the screens show. No React here.
import { outsideAnalysis } from "./labels";

export const isActive = (phase) => ["baseline", "ready", "fault"].includes(phase);
export const visibleRuns = (runs) => runs.filter((run) => run.phase !== "cancelled");
export const latestComplete = (runs) => runs.find((run) => run.phase === "complete");
export const isNormalRun = (run) => run?.service === "normal";

export function stageCounts(run) {
  const counts = { reference: 0, control: 0, fault: 0, collected: 0, total: run?.windows?.length || 0 };
  for (const window of run?.windows || []) {
    counts[window.stage] = (counts[window.stage] || 0) + 1;
    if (window.collection) counts.collected += 1;
  }
  return counts;
}

/** Sum of collected records per data source across the run's measured minutes. */
export function sourceTotals(run) {
  const totals = {};
  for (const window of run?.windows || []) {
    for (const [source, count] of Object.entries(window.collection?.counts || {})) totals[source] = (totals[source] || 0) + count;
  }
  return totals;
}

export const buckets = (run) => [...(run?.result?.time_buckets || [])].sort((a, b) => a.window_start.localeCompare(b.window_start));

export function pickBucket(run, windowStart) {
  const list = run?.result?.time_buckets || [];
  return list.find((item) => item.window_start === windowStart) || list.at(-1) || null;
}

export function isTied(candidates) {
  return candidates.length > 1 && candidates[0].rank_score === candidates[1].rank_score
    && candidates[0].tie_strength === candidates[1].tie_strength;
}

/** The headline answer for one minute: who is the most likely source, and was that the injected fault? */
export function answerFor(run, model, windowStart) {
  const bucket = pickBucket(run, windowStart);
  const candidates = bucket?.rankings?.[model] || [];
  const lead = candidates[0] || null;
  const tied = isTied(candidates);
  const expected = !isNormalRun(run) ? bucket?.expected_root || null : null;
  // An equal score is never counted as finding the right service.
  const verdict = !lead || !expected ? null : tied ? "tied" : lead.service === expected ? "right" : "wrong";
  return { bucket, candidates, lead, tied, expected, verdict };
}

export function scoreOf(run, service, windowStart, model) {
  const window = run?.result?.windows?.find((item) => item.service === service && item.window_start === windowStart);
  return { window, score: window ? window.scores?.[model] ?? null : undefined };
}

/** normal | anomaly | missing (no score) | absent (not measured), plus whether it disagrees with the label. */
export function windowState(window, model) {
  if (!window) return { state: "absent", mismatch: null };
  const score = window.scores?.[model];
  const state = score == null ? "missing" : score > 1 ? "anomaly" : "normal";
  const mismatch = state === "anomaly" && window.expected === "normal" ? "false_alarm"
    : state === "normal" && window.expected === "anomaly" ? "missed" : null;
  return { state, mismatch, score };
}

/** Rows (services) x columns (minutes) for the timeline heat map. */
export function heatData(run, model) {
  const cols = buckets(run);
  const faultStart = run?.fault_start;
  const byService = new Map();
  for (const window of run?.result?.windows || []) {
    if (!byService.has(window.service)) byService.set(window.service, new Map());
    byService.get(window.service).set(window.window_start, window);
  }
  const anomalies = (service) => [...byService.get(service).values()].filter((w) => (w.scores?.[model] ?? 0) > 1).length;
  const services = [...byService.keys()].filter((name) => !outsideAnalysis.has(name));
  services.sort((a, b) => (b === run.service) - (a === run.service) || anomalies(b) - anomalies(a) || a.localeCompare(b));
  return {
    cols: cols.map((bucket) => ({ ...bucket, fault: !!faultStart && bucket.window_start >= faultStart })),
    rows: services.map((service) => ({ service, anomalies: anomalies(service), cells: byService.get(service) })),
  };
}

/** The four-step story strip of a run. */
export function story(run, model, answer) {
  const counts = stageCounts(run);
  const normal = isNormalRun(run);
  const evaluation = run?.result?.evaluation?.methods?.[model];
  const seconds = run?.detection_seconds?.[model];
  return [
    { key: "learn", done: counts.reference > 0 && run.phase !== "baseline", value: `${counts.reference} dakika` },
    { key: "fault", done: !!run.fault_marked_at, value: normal ? "Arıza açılmadı" : run.fault_marked_at ? "Açıldı" : "Henüz açılmadı" },
    normal
      ? { key: "seen", done: run.phase === "complete", value: evaluation ? (evaluation.fp ? `${evaluation.fp} yanlış alarm` : "Yanlış alarm yok") : "—" }
      : { key: "seen", done: seconds != null, value: seconds == null ? (run.fault_marked_at ? "Görülmedi" : "—") : `${Math.max(1, Math.round(seconds / 60))} dk sonra` },
    { key: "found", done: !!answer.lead, value: answer.lead?.service || null, verdict: answer.verdict },
  ];
}

export function alarmSlices(r) {
  if (!r) return [];
  return [
    { key: "tp", label: "Doğru alarm", value: r.tp, color: "var(--good)", text: "Arıza vardı, alarm verdi" },
    { key: "fn", label: "Kaçırdı", value: r.fn, color: "var(--bad)", text: "Arıza vardı, fark etmedi" },
    { key: "fp", label: "Yanlış alarm", value: r.fp, color: "var(--serious)", text: "Sorun yoktu, alarm verdi" },
    { key: "tn", label: "Doğru sessiz", value: r.tn, color: "var(--series-1)", text: "Sorun yoktu, sessiz kaldı" },
  ];
}

/** Nodes and edges for the service map of one minute (at most 9 services and 12 calls). */
export function mapData(run, bucket, model) {
  if (!bucket) return { nodes: [], edges: [] };
  const edges = [...(bucket.edges || [])].sort((a, b) => b.traces - a.traces).slice(0, 12);
  const ranking = bucket.rankings?.[model] || [];
  const names = [];
  const add = (name) => { if (name && !names.includes(name) && names.length < 9) names.push(name); };
  ranking.slice(0, 3).forEach((item) => add(item.service));
  edges.forEach((edge) => { add(edge.caller); add(edge.callee); });
  // Only an untied first place is drawn as "the source"; other root candidates are shown as anomalies.
  const tied = isTied(ranking);
  const roleOf = Object.fromEntries(ranking.map((item, index) => [item.service,
    index === 0 && !tied ? "root_candidate" : item.role === "root_candidate" ? "anomalous" : item.role]));
  const nodes = names.map((name) => {
    const { window } = scoreOf(run, name, bucket.window_start, model);
    const { state } = windowState(window, model);
    // What data arrived for this service in this minute, and which of it looked strange.
    const sources = ["Prometheus", "OpenSearch", "Jaeger"].map((key) => {
      const evidence = window?.evidence?.[key];
      return {
        key, present: !!window?.sources_present?.includes(key),
        strange: (evidence?.score ?? 0) > 1, evidence: evidence || null,
      };
    });
    const top = sources.filter((s) => s.strange).sort((a, b) => b.evidence.score - a.evidence.score)[0]?.evidence || null;
    return { id: name, state, role: roleOf[name] || null, sources, top };
  });
  return { nodes, edges: edges.filter((edge) => names.includes(edge.caller) && names.includes(edge.callee)) };
}
