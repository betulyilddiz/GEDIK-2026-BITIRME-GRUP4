import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { isPreview, request } from "../api";
import { useHashRoute } from "../hooks/useHashRoute";
import { StudyContext } from "../state/StudyContext";
import { ModalProvider, useModal } from "../ui/Modal";
import Icon from "../ui/Icon";
import { Banner, Button, EmptyState, PageHead } from "../ui";
import { ResultBody } from "../pages/Results";
import ResultsDetail from "../pages/ResultsDetail";
import { ModelPicker, RunNotices } from "../pages/parts";
import LabExperiment from "./LabExperiment";
import LabChat from "./LabChat";

const menu = [
  { path: "", label: "Deney", icon: "flask" },
  { path: "sonuc", label: "Sonuç", icon: "target" },
  { path: "asistan", label: "Asistan", icon: "chat" },
];

/** Turns a lab/preview analysis into the "run" shape the shared result screens read. */
function toRun(output, parameters, experiment, faultService, scenario, counter) {
  const bucket = (output.bucket_seconds || 60) * 1000;
  const minutes = (from, to) => {
    const list = [];
    for (let t = new Date(from).getTime(); t < new Date(to).getTime(); t += bucket) list.push(new Date(t).toISOString().replace(".000Z", "+00:00"));
    return list;
  };
  const faultStarts = new Set(output.windows.filter((w) => w.expected === "anomaly").map((w) => w.window_start));
  const firstFault = [...faultStarts].sort()[0] || null;
  const root = output.windows.find((w) => w.expected_root)?.expected_root || faultService;
  const windows = [
    ...minutes(parameters.normal_start, parameters.normal_end).map((start) => ({ start, stage: "reference", collection: {} })),
    ...(output.time_buckets || []).map((b) => ({ start: b.window_start, stage: faultStarts.has(b.window_start) ? "fault" : "control", collection: {} })),
  ];
  return {
    id: `lab-${counter}`, service: root, phase: "complete", started_at: parameters.normal_start, completed_at: parameters.target_end,
    fault_marked_at: firstFault, fault_start: firstFault, window_seconds: output.bucket_seconds, ingestion_grace_seconds: 0, washout_seconds: 0,
    configuration: { fault_variant: scenario, load_profile: "normal" },
    detection_seconds: experiment?.detection_seconds || {}, windows, result: output, lab: { parameters, experiment },
  };
}

export default function LabApp() {
  return <LabProvider><ModalProvider><LabShell /></ModalProvider></LabProvider>;
}

function LabProvider({ children }) {
  const [run, setRun] = useState(null);
  const [counter, setCounter] = useState(0);
  const [model, setModel] = useState("OneClassSVM");
  const [windowStart, setWindowStart] = useState("");
  const [assistant, setAssistant] = useState(null);
  useEffect(() => {
    let timer, disposed = false;
    const load = () => request("/assistant/status").then((s) => !disposed && setAssistant(s)).catch(() => { if (!disposed) timer = setTimeout(load, 5000); });
    load();
    return () => { disposed = true; clearTimeout(timer); };
  }, []);

  /** Runs the analysis for the given intervals and makes it the current result. */
  const analyze = useCallback(async (parameters, experiment = null, faultService = "payment", scenario = "") => {
    const output = await request("/analysis/run?" + new URLSearchParams(parameters));
    const next = counter + 1;
    setCounter(next);
    const created = toRun(output, parameters, experiment, faultService, scenario, next);
    // Open on the minute where the chosen model's first candidate is strongest, as before.
    const strongest = [...output.time_buckets].reverse().reduce((best, item) =>
      ((item.rankings[model]?.[0]?.rank_score ?? -Infinity) > (best?.rankings[model]?.[0]?.rank_score ?? -Infinity) ? item : best), output.time_buckets[0]);
    setWindowStart(strongest?.window_start || "");
    setRun(created);
    return created;
  }, [counter, model]);

  const value = useMemo(() => ({
    lab: true, analyze, assistant,
    runs: run ? [{ id: run.id, service: run.service, phase: "complete", started_at: run.started_at, fault_variant: run.configuration.fault_variant }] : [],
    loadingRuns: false, details: run ? { [run.id]: run } : {}, connectionIssue: "",
    liveEntry: null, liveRun: null, finishedRun: null, clearFinished: () => {},
    resultId: run?.id || null, resultRun: run, selectRun: () => {}, selectedId: run?.id || null, completedCount: 0,
    model, setModel, windowStart, setWindowStart,
    dashboard: null, dashboardError: false, refreshDashboard: () => {}, collectNow: () => {}, collecting: false,
  }), [run, model, windowStart, analyze, assistant]);
  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>;
}

function LabShell() {
  const { parts, page, go } = useHashRoute();
  const { closeModal, modal } = useModal();
  useEffect(() => { if (modal) closeModal(); }, [parts.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = menu.some((item) => item.path === page);
  let content;
  if (page === "sonuc" && parts[2] === "ayrinti") content = <ResultsDetail go={go} runId={parts[1]} />;
  else if (page === "sonuc") content = <LabResults go={go} />;
  else if (page === "asistan") content = <LabChat go={go} />;
  else content = <LabExperiment go={go} />;
  return (
    <div className="shell">
      <aside className="sidebar">
        <LabBrand />
        <nav className="nav" aria-label="Ana menü">
          {menu.map((item) => (
            <button key={item.path} type="button" className="nav__item" aria-current={(known ? page : "") === item.path ? "page" : undefined} onClick={() => go(item.path)}>
              <Icon name={item.icon} /><span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar__foot">
          <div className="status-pill"><span className="status-dot good" /><span>{isPreview ? "Örnek veri provası" : "Yerel sipariş ve ödeme laboratuvarı"}</span></div>
        </div>
      </aside>
      <main className="main">
        <div className="main__inner">
          <div className="mobile-top"><LabBrand /></div>
          <div className="page stack" key={parts.join("/")}>{content}</div>
        </div>
      </main>
    </div>
  );
}

function LabBrand() {
  return <div className="brand"><span className="brand__mark">R</span><div><strong>RootLens</strong><small>{isPreview ? "Örnek veri" : "Yerel laboratuvar"}</small></div></div>;
}

function LabResults({ go }) {
  const { resultRun: run } = useLabStudy();
  const head = <PageHead title="Bu deneyde ne oldu?" text="Arızayı kim buldu, nerede?" actions={<ModelPicker />} />;
  if (!run) {
    return <>{head}<EmptyState icon="target" title="Henüz deney sonucu yok" text="Bir deney çalıştırınca servislerin durumunu burada görürsün."
      action={<Button variant="primary" iconRight="arrow-right" onClick={() => go("")}>Deney ekranını aç</Button>} /></>;
  }
  const experiment = run.lab.experiment;
  return (
    <>
      {head}
      {experiment && <Banner tone="accent" icon="info">{experiment.normal_requests} normal, {experiment.control_requests} kontrol ve {experiment.fault_requests} arızalı istek ölçüldü.</Banner>}
      <RunNotices run={run} />
      <ResultBody run={run} go={go} lab />
    </>
  );
}

export const useLabStudy = () => useContext(StudyContext);
