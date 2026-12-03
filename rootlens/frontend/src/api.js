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

export const api = {
  dashboard: (signal) => request("/dashboard", { signal }),
  collectNow: () => request("/collect/now", { method: "POST" }),
  runs: (signal) => request("/study/runs", { signal }),
  run: (id, signal) => request("/study/runs/" + id, { signal }),
  report: () => request("/study/report"),
  sourceModels: () => request("/study/source-models"),
  samples: (id, params) => request(`/study/runs/${id}/samples?` + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "")).toString()),
  logFiles: () => request("/logs/files"),
  logRuns: () => request("/logs/runs"),
  logFileSummary: (path) => request(`/logs/files/summary?path=${encodeURIComponent(path)}`),
  logFileView: (path, limit, q) => request(`/logs/files/view?path=${encodeURIComponent(path)}&limit=${limit}&q=${encodeURIComponent(q || "")}`),
  faultStats: (id) => request(`/study/runs/${id}/fault-stats`),
  sources: () => request("/study/sources"),
  check: (service) => request("/system/check?service=" + encodeURIComponent(service)),
  start: (body) => request("/study/runs", json(body)),
  act: (id, action) => request(`/study/runs/${id}/${action}`, { method: "POST" }),
  assistantStatus: () => request("/assistant/status"),
  chat: (body) => request("/assistant/chat", json(body)),
};

export const links = {
  exportRun: (id) => `${API}/study/runs/${id}/export`,
  reportCsv: () => `${API}/study/report?format=csv`,
  reportJson: () => `${API}/study/report`,
  sourceModelsJson: () => `${API}/study/source-models`,
  featureFlags: "http://localhost:8080/feature",
  exportLogs: (runId) => `${API}/logs/export?run_id=${encodeURIComponent(runId)}`,
  exportRecentLogs: (minutes) => `${API}/logs/export?minutes=${minutes}`,
  logFileDownload: (path) => `${API}/logs/files/download?path=${encodeURIComponent(path)}`,
};
