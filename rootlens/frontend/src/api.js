export const isPreview = import.meta.env.MODE === "preview";
export const isLab = import.meta.env.MODE === "lab";
// Preview and lab builds are served by the analyzer itself, so they use relative paths.
export const API = isPreview || isLab ? "" : import.meta.env.VITE_ANALYZER_URL || "http://localhost:8002";

function timeoutFor(path) {
  if (path.endsWith("/assistant/chat")) return 30000;
  if (path.includes("/system/check")) return 55000;
  return 20000;
}

export async function request(path, options = {}) {
  const timeout = AbortSignal.timeout(timeoutFor(path));
  let response;
  try {
    response = await fetch(API + path, {
      ...options,
      signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted && path.endsWith("/assistant/chat")) {
      throw new Error("AI isteği 30 saniyede tamamlanmadı. Analiz servisi bağlantısını kontrol et; deney sonuçların korunuyor.");
    }
    if (timeout.aborted) {
      throw new Error("İstek zamanında tamamlanmadı. Ekranı yenileyerek işlemin durumunu kontrol et; deney kaydın silinmedi.");
    }
    throw new Error("RootLens analiz servisine ulaşılamadı. Docker terminalinin açık olduğundan emin ol.");
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => ({}))).detail;
    const error = new Error(typeof detail === "string" ? detail : "RootLens isteği tamamlayamadı.");
    error.status = response.status;
    throw error;
  }
  return response.json();
}

const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

function query(params) {
  return new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null && v !== false)).toString();
}

export const api = {
  overview: (signal) => request("/telemetry/overview", { signal }),
  serviceMetrics: (service, minutes = 30) => request(`/telemetry/service/${encodeURIComponent(service)}/metrics?minutes=${minutes}`),
  trace: (id) => request("/telemetry/trace/" + id),
  serviceTraces: (service, params = {}) => request(`/telemetry/service/${encodeURIComponent(service)}/traces?` + query(params)),
  faultStats: (id) => request(`/study/runs/${id}/fault-stats`),
  queue: (signal) => request("/queue", { signal }),
  queueAdd: (body) => request("/queue", json(body)),
  queueAct: (action) => request(`/queue/${action}`, { method: "POST" }),
  samples: (id, params) => request(`/study/runs/${id}/samples?` + query(params)),
  searchLogs: (params) => request("/logs?" + query(params)),
  logServices: (params) => request("/logs/services?" + query(params)),
  dashboard: (signal) => request("/dashboard", { signal }),
  collectNow: () => request("/collect/now", { method: "POST" }),
  runs: (signal) => request("/study/runs", { signal }),
  run: (id, signal) => request("/study/runs/" + id, { signal }),
  report: () => request("/study/report"),
  sources: () => request("/study/sources"),
  studyOptions: () => request("/study/options"),
  faultImpact: (service, variant) => request(`/study/fault-impact?service=${encodeURIComponent(service)}&variant=${encodeURIComponent(variant)}`),
  check: (service) => request("/system/check?service=" + encodeURIComponent(service)),
  start: (body) => request("/study/runs", json(body)),
  act: (id, action) => request(`/study/runs/${id}/${action}`, { method: "POST" }),
  logs: (id, params) => request(`/study/runs/${id}/logs?` + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null && v !== false))),
  assistantStatus: () => request("/assistant/status"),
  chat: (body) => request("/assistant/chat", json(body)),
};

export const links = {
  exportRun: (id) => `${API}/study/runs/${id}/export`,
  reportCsv: () => `${API}/study/report?format=csv`,
  reportJson: () => `${API}/study/report`,
  featureFlags: "http://localhost:8080/feature",
};
