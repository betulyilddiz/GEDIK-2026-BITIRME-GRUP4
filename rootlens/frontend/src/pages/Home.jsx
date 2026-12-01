import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { formatDate, number, percent } from "../lib/format";
import { runLabel, services } from "../lib/labels";
import { serviceCard, serviceCards } from "../lib/plain";
import { useStudy } from "../state/StudyContext";
import LogPanel from "./LogPanel";
import SamplePanel from "./SamplePanel";
import { LiveMetrics, LiveTraces } from "./LivePanel";
import { experimentRange } from "./LogExplorer";
import { faultSentence } from "./parts";

const HELPERS = ["flagd", "flagd-ui", "load-generator", "telemetry-docs"];
const kinds = [["logs", "Kayıtlar"], ["metrics", "Metrikler"], ["traces", "Çağrı izleri"], ["history", "Deney geçmişi"]];

/** Left: services. Right: the chosen service when healthy | when broken. */
export default function Home({ go }) {
  const { runs } = useStudy();
  const [service, setService] = useState(() => new URLSearchParams(location.hash.split("?")[1] || "").get("servis") || "payment");
  const [kind, setKind] = useState("logs");
  const [runId, setRunId] = useState("");
  const [detail, setDetail] = useState(null);
  const [onlyBad, setOnlyBad] = useState(true);
  const [when, setWhen] = useState("run");
  const [live, setLive] = useState(null);
  useEffect(() => {
    let alive = true;
    setLive(null);
    api.overview().then((d) => alive && setLive(d.services.find((item) => item.name === service) || false)).catch(() => alive && setLive(false));
    return () => { alive = false; };
  }, [service]);

  const info = serviceCard(service) || { key: service, name: service };
  const mine = useMemo(() => (runs || []).filter((run) => run.phase === "complete" && run.service === service), [runs, service]);
  // Experiments whose fault never showed up are marked, and the newest working one is opened first.
  const [valid, setValid] = useState({});
  // The run list is refreshed in the background every few seconds; only a real change of the experiments may restart the check.
  const mineKey = mine.slice(0, 8).map((item) => item.id).join(",");
  const [asked, setAsked] = useState("");
  useEffect(() => {
    let alive = true;
    const ids = mineKey ? mineKey.split(",") : [];
    Promise.all(ids.map((id) => api.faultStats(id).then((d) => [id, d.effective === false ? 0 : d.failed > 0 ? 2 : 1]).catch(() => [id, 1])))
      .then((pairs) => { if (!alive) return; setValid((current) => ({ ...current, ...Object.fromEntries(pairs) })); setAsked(mineKey); });
    return () => { alive = false; };
  }, [mineKey]);
  const deciding = mine.length > 0 && !runId && asked !== mineKey;
  const run = deciding ? null : mine.find((item) => item.id === runId) || mine.find((item) => valid[item.id] === 2) || mine.find((item) => valid[item.id] === 1) || mine.find((item) => valid[item.id] !== 0) || mine[0] || null;
  useEffect(() => { setRunId(""); setValid({}); setAsked(""); }, [service]);
  useEffect(() => {
    setDetail(null);
    if (!run) return undefined;
    let alive = true;
    api.run(run.id).then((data) => alive && setDetail(data)).catch(() => {});
    return () => { alive = false; };
  }, [run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const healthy = detail ? experimentRange(detail, "healthy") : null;
  const fault = detail ? experimentRange(detail, "fault") : null;
  const variant = run?.fault_variant ?? detail?.configuration?.fault_variant;
  const canBreak = !!services[service] && service !== "normal";
  const source = kind === "traces" ? "Jaeger" : "Prometheus";
  const brokenHint = run ? faultSentence(service, variant) : "";
  const never = <>Bu servisi henüz bozmadık. {canBreak && <button type="button" className="link-btn" onClick={() => go("deney/yeni?servis=" + service)}>Bozmayı dene →</button>}</>;

  return (
    <div className="home-split">
      <nav className="svc-list" aria-label="Servisler">
        {serviceCards.filter((card) => !HELPERS.includes(card.key) || card.key === service).map((card) => (
          <button type="button" key={card.key} aria-current={service === card.key ? "true" : undefined} onClick={() => setService(card.key)}>{card.name}</button>
        ))}
      </nav>

      <div className="home-main">
        <button type="button" className="back-link" onClick={() => go("")}>← Genel bakış</button>
        <header className="home-main__head">
          <h1>{info.name}</h1>
          {mine.length > 1 && (
            <select value={run?.id || ""} onChange={(event) => setRunId(event.target.value)} aria-label="Deney">
              {mine.map((item) => <option key={item.id} value={item.id}>{runLabel(item, true)} · {formatDate(item.started_at)}{valid[item.id] === 0 ? " · hata görülmedi" : ""}</option>)}
            </select>
          )}
        </header>

        {live && (
          <dl className="run-summary" aria-label="Şimdiki durum">
            <div><dt>Şu an · durum</dt><dd className={live.state === "hata var" ? "is-bad" : ""}>{live.state}</dd></div>
            <div><dt>Şu an · hata oranı</dt><dd className="num">{live.error_rate == null ? "—" : percent(live.error_rate)}</dd></div>
            <div><dt>Şu an · istek/sn</dt><dd className="num">{live.requests_per_second == null ? "—" : number(live.requests_per_second)}</dd></div>
          </dl>
        )}

        <nav className="kind-tabs" aria-label="Veri türü">
          {kinds.map(([key, label]) => <button type="button" key={key} aria-pressed={kind === key} onClick={() => setKind(key)}>{label}</button>)}
        </nav>

        {(kind === "metrics" || kind === "traces") && (
          <nav className="kind-tabs" aria-label="Zaman">
            <button type="button" aria-pressed={when === "run"} onClick={() => setWhen("run")}>Test sırasında</button>
            <button type="button" aria-pressed={when === "now"} onClick={() => setWhen("now")}>Şu an</button>
          </nav>
        )}
        {(kind === "logs" || kind === "traces") && when === "run" && (
          <label className="check"><input type="checkbox" checked={onlyBad} onChange={(event) => setOnlyBad(event.target.checked)} /> Bozuk tarafta yalnız hatalıları göster</label>
        )}
        {deciding ? <p className="faint">Yükleniyor…</p> : kind === "history" ? (
          mine.length ? (
            <ul className="choice-list" aria-label="Bu servisin deneyleri">
              {mine.map((item) => (
                <li key={item.id}><button type="button" onClick={() => go("deney/" + item.id)}><span className="choice-list__dot" aria-hidden="true" /><span><strong>{runLabel(item, true)}</strong><small>{formatDate(item.started_at)}</small></span></button></li>
              ))}
            </ul>
          ) : <p className="faint">{never}</p>
        )
          : kind === "metrics" && when === "now" ? <LiveMetrics service={service} />
          : kind === "traces" && when === "now" ? <LiveTraces service={service} />
          : kind === "logs" ? (
          <div className="two-up">
            <LogPanel title="Sağlıklı" service={service} range={healthy}
              fallback={{ minutes: 15, label: "Şu anki loglar" }} empty="Kayıt yok." />
            <LogPanel title="Bozuk" service={service} range={fault} missing={!!detail && !fault} onlyProblems={onlyBad}
              empty={run ? "Bu dönemde bu servisten kayıt yok." : never} />
          </div>
        ) : (
          <div className="two-up">
            <SamplePanel title="Sağlıklı" source={source} runId={run?.id} service={service} group="healthy" empty={run ? "Kayıt yok." : never} />
            <SamplePanel title="Bozuk" source={source} runId={run?.id} service={service} group="fault" onlyProblems={onlyBad && kind === "traces"} empty={run ? "Kayıt yok." : never} />
          </div>
        )}
        {run && valid[run.id] === 0 && <p className="plain-sentence">Bu denemede hata görülmedi.</p>}
        <div className="home-links">
          {run && <button type="button" className="link-btn" onClick={() => go("analiz/" + run.id)}>Bu deneyin analizi →</button>}
        </div>
      </div>
    </div>
  );
}
