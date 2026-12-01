import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { formatDate, number, percent } from "../lib/format";
import { runLabel } from "../lib/labels";
import { serviceCard, serviceCards } from "../lib/plain";
import { useStudy } from "../state/StudyContext";
import LogPanel from "./LogPanel";
import SamplePanel from "./SamplePanel";
import { LiveMetrics, LiveTraces } from "./LivePanel";
import { experimentRange } from "./LogExplorer";
import PeriodTable from "./PeriodTable";
import { getSelectedRun, setSelectedRun } from "../lib/selected";

const INJECTABLE = ["payment", "cart", "shipping", "ad"];
const INFRA = ["flagd", "flagd-ui", "load-generator", "telemetry-docs"];
const kinds = [["logs", "Loglar"], ["metrics", "Metrikler"], ["traces", "Çağrı izleri"]];
const query = () => new URLSearchParams(location.hash.split("?")[1] || "");

/** One service, one period at a time: a past experiment (healthy period next to the faulty one) or the live system. */
export default function Home({ go }) {
  const { runs } = useStudy();
  const [service, setService] = useState(() => query().get("servis") || "payment");
  const [kind, setKind] = useState("logs");
  const [mode, setMode] = useState("run"); // "run" = a past experiment, "live" = the system right now
  const [runId, setRunIdRaw] = useState(() => query().get("deney") || getSelectedRun());
  const setRunId = (id) => { setSelectedRun(id); setRunIdRaw(id); };
  const [detail, setDetail] = useState(null);
  const [onlyBad, setOnlyBad] = useState(true);
  const [live, setLive] = useState(null);

  useEffect(() => {
    if (mode !== "live") return undefined;
    let alive = true;
    const load = () => api.overview().then((d) => alive && setLive(d.services.find((item) => item.name === service) || false)).catch(() => alive && setLive(false));
    setLive(null);
    load();
    const timer = setInterval(load, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, [service, mode]);

  // Opened from the menu with an experiment already selected elsewhere: show that experiment's service.
  const askedService = useRef(!!query().get("servis"));
  useEffect(() => {
    if (askedService.current || !runs?.length) return;
    askedService.current = true;
    const chosen = runs.find((item) => item.id === getSelectedRun() && item.service !== "normal");
    if (chosen) setService(chosen.service);
  }, [runs]);

  const info = serviceCard(service) || { key: service, name: service };
  const mine = useMemo(() => (runs || []).filter((run) => run.phase === "complete" && run.service === service), [runs, service]);

  // 2 = the fault produced failed requests, 1 = it did, but none are countable (slowdown), 0 = the fault never showed up.
  // The run list refreshes in the background every few seconds; only a real change of the experiments restarts this check.
  const [valid, setValid] = useState({});
  const mineKey = mine.slice(0, 8).map((item) => item.id).join(",");
  const [asked, setAsked] = useState("");
  useEffect(() => {
    let alive = true;
    const ids = mineKey ? mineKey.split(",") : [];
    Promise.all(ids.map((id) => api.faultStats(id).then((d) => [id, d.effective === false ? 0 : d.failed > 0 ? 2 : 1]).catch(() => [id, 1])))
      .then((pairs) => { if (!alive) return; setValid((current) => ({ ...current, ...Object.fromEntries(pairs) })); setAsked(mineKey); });
    return () => { alive = false; };
  }, [mineKey]);
  const deciding = mode === "run" && mine.length > 0 && !runId && asked !== mineKey;
  const run = deciding ? null : mine.find((item) => item.id === runId) || mine.find((item) => valid[item.id] === 2) || mine.find((item) => valid[item.id] === 1) || mine.find((item) => valid[item.id] !== 0) || mine[0] || null;
  const pickService = (key) => { setService(key); setRunIdRaw(""); setValid({}); setAsked(""); setLive(null); };

  useEffect(() => {
    setDetail(null);
    if (!run) return undefined;
    let alive = true;
    api.run(run.id).then((data) => alive && setDetail(data)).catch(() => {});
    return () => { alive = false; };
  }, [run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const healthy = detail ? experimentRange(detail, "healthy") : null;
  const fault = detail ? experimentRange(detail, "fault") : null;
  const source = kind === "traces" ? "Jaeger" : "Prometheus";
  const group = (keys) => serviceCards.filter((card) => keys.includes(card.key));
  const shop = serviceCards.filter((card) => !INJECTABLE.includes(card.key) && !INFRA.includes(card.key));

  return (
    <>
      <h1 className="page-title">Servisler</h1>

      <div className="toolbar">
        <label className="picker">Servis
        <select value={service} onChange={(event) => pickService(event.target.value)} aria-label="Servis">
          <optgroup label="Arıza uygulanabilen">{group(INJECTABLE).map((card) => <option key={card.key} value={card.key}>{card.name}</option>)}</optgroup>
          <optgroup label="Diğer servisler">{shop.map((card) => <option key={card.key} value={card.key}>{card.name}</option>)}</optgroup>
          <optgroup label="Altyapı">{group(INFRA).map((card) => <option key={card.key} value={card.key}>{card.name}</option>)}</optgroup>
        </select></label>
        {mode === "run" && mine.length > 0 && (
          <label className="picker">Geçmiş deney
          <select value={run?.id || ""} onChange={(event) => setRunId(event.target.value)} aria-label="Geçmiş deney">
            {mine.map((item) => <option key={item.id} value={item.id}>{runLabel(item, true)} · {formatDate(item.started_at)}{valid[item.id] === 0 ? " · arıza doğrulanamadı" : ""}</option>)}
          </select></label>
        )}
        <span className="grow" />
        <div className="seg" role="group" aria-label="Dönem">
          <button type="button" aria-pressed={mode === "run"} onClick={() => setMode("run")}>Geçmiş deney</button>
          <button type="button" aria-pressed={mode === "live"} onClick={() => setMode("live")}>Canlı</button>
        </div>
      </div>
      {info.what && <p className="faint">{info.what}</p>}

      {mode === "run" && run && !deciding && (
        <section className="panel-plain" aria-label="Normal dönem ve arıza dönemi">
          <header className="panel-plain__head"><h2>Normal dönem ve arıza dönemi</h2></header>
          {detail ? <PeriodTable runId={run.id} service={service} healthy={healthy} fault={fault} /> : <p className="faint">Okunuyor…</p>}
        </section>
      )}

      <div className="toolbar">
        <nav className="kind-tabs" aria-label="Veri türü">
          {kinds.map(([key, label]) => <button type="button" key={key} aria-pressed={kind === key} onClick={() => setKind(key)}>{label}</button>)}
        </nav>
        <span className="grow" />
        {mode === "run" && (kind === "logs" || kind === "traces") && (
          <label className="check"><input type="checkbox" checked={onlyBad} onChange={(event) => setOnlyBad(event.target.checked)} /> Arıza döneminde yalnız hatalar</label>
        )}
        {mode === "run" && run && <button type="button" className="btn btn--sm" onClick={() => go("analiz/" + run.id)}>Analizi aç</button>}
      </div>

      {mode === "live" ? (
        <>
          <dl className="run-summary" aria-label="Canlı durum">
            <div><dt><span className="live-tag">Canlı</span> durum</dt><dd>{live ? <span className={"status status--" + (live.state === "normal" ? "ok" : live.state === "hata var" ? "bad" : "warn")}>{live.state === "normal" ? "Sağlıklı" : live.state === "hata var" ? "Sorunlu" : "Veri yok"}</span> : "…"}</dd></div>
            <div><dt>Hata oranı</dt><dd className="num">{live?.error_rate == null ? "—" : percent(live.error_rate)}</dd></div>
            <div><dt>İstek/sn</dt><dd className="num">{live?.requests_per_second == null ? "—" : number(live.requests_per_second)}</dd></div>
          </dl>
          {kind === "logs" && <LogPanel title="Son 15 dakika" service={service} range={null} fallback={{ minutes: 15 }} empty="Son 15 dakikada kayıt yok." />}
          {kind === "metrics" && <LiveMetrics service={service} />}
          {kind === "traces" && <LiveTraces service={service} />}
        </>
      ) : deciding ? <p className="faint">Yükleniyor…</p>
        : !mine.length ? <p className="faint">Bu servis için kayıtlı deney yok. <button type="button" className="link-btn" onClick={() => go("deney?servis=" + service)}>Deney başlat →</button></p>
        : kind === "logs" ? (
          <div className="two-up">
            <LogPanel title="Normal dönem" service={service} range={healthy} missing={!!detail && !healthy} empty="Bu dönemde bu servisten kayıt yok." />
            <LogPanel title="Arıza dönemi" service={service} range={fault} missing={!!detail && !fault} onlyProblems={onlyBad} empty="Bu dönemde bu servisten kayıt yok." />
          </div>
        ) : (
          <div className="two-up">
            <SamplePanel title="Normal dönem" source={source} runId={run?.id} service={service} group="healthy" empty="Kayıt yok." />
            <SamplePanel title="Arıza dönemi" source={source} runId={run?.id} service={service} group="fault" onlyProblems={onlyBad && kind === "traces"} empty="Kayıt yok." />
          </div>
        )}
      {mode === "run" && run && valid[run.id] === 0 && <p className="plain-sentence">Bu denemede hata görülmedi.</p>}
    </>
  );
}
