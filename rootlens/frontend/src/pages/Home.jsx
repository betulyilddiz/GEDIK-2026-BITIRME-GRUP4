import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { formatDate } from "../lib/format";
import { runLabel, services } from "../lib/labels";
import { serviceCard, serviceCards } from "../lib/plain";
import { useStudy } from "../state/StudyContext";
import LogPanel from "./LogPanel";
import SamplePanel from "./SamplePanel";
import { LiveMetrics, LiveTraces } from "./LivePanel";
import { experimentRange } from "./LogExplorer";
import { faultSentence } from "./parts";

const kinds = [["logs", "Loglar"], ["traces", "Çağrı izleri"], ["metrics", "Metrikler"], ["live-metrics", "Canlı metrik"], ["live-traces", "Canlı iz"]];

/** Left: services. Right: the chosen service when healthy | when broken. */
export default function Home({ go }) {
  const { runs } = useStudy();
  const [service, setService] = useState(() => new URLSearchParams(location.hash.split("?")[1] || "").get("servis") || "payment");
  const [kind, setKind] = useState("logs");
  const [runId, setRunId] = useState("");
  const [detail, setDetail] = useState(null);

  const info = serviceCard(service) || { key: service, name: service };
  const mine = useMemo(() => (runs || []).filter((run) => run.phase === "complete" && run.service === service), [runs, service]);
  const run = mine.find((item) => item.id === runId) || mine[0] || null;
  useEffect(() => { setRunId(""); }, [service]);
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
  const never = <>Bu servisi henüz bozmadık. {canBreak && <button type="button" className="link-btn" onClick={() => go("deney?servis=" + service)}>Bozmayı dene →</button>}</>;

  return (
    <div className="home-split">
      <nav className="svc-list" aria-label="Servisler">
        {serviceCards.map((card) => (
          <button type="button" key={card.key} aria-current={service === card.key ? "true" : undefined} onClick={() => setService(card.key)}>{card.name}</button>
        ))}
      </nav>

      <div className="home-main">
        <button type="button" className="back-link" onClick={() => go("")}>← Genel bakış</button>
        <header className="home-main__head">
          <h1>{info.name}</h1>
          {mine.length > 1 && (
            <select value={run?.id || ""} onChange={(event) => setRunId(event.target.value)} aria-label="Deney">
              {mine.map((item) => <option key={item.id} value={item.id}>{runLabel(item, true)} · {formatDate(item.started_at)}</option>)}
            </select>
          )}
        </header>

        <nav className="kind-tabs" aria-label="Veri türü">
          {kinds.map(([key, label]) => <button type="button" key={key} aria-pressed={kind === key} onClick={() => setKind(key)}>{label}</button>)}
        </nav>

        {kind === "live-metrics" ? <LiveMetrics service={service} />
          : kind === "live-traces" ? <LiveTraces service={service} />
          : kind === "logs" ? (
          <div className="two-up">
            <LogPanel title="Sağlıklı" service={service} range={healthy}
              fallback={{ minutes: 15, label: "Şu anki loglar" }} empty="Kayıt yok." />
            <LogPanel title="Bozuk" hint={brokenHint} service={service} range={fault}
              empty={run ? "Bu deneyin logları artık yok." : never} />
          </div>
        ) : (
          <div className="two-up">
            <SamplePanel title="Sağlıklı" source={source} runId={run?.id} service={service} group="healthy" empty={run ? "Kayıt yok." : never} />
            <SamplePanel title="Bozuk" hint={brokenHint} source={source} runId={run?.id} service={service} group="fault" empty={run ? "Kayıt yok." : never} />
          </div>
        )}

        <div className="home-links">
          {run && <button type="button" className="link-btn" onClick={() => go("analiz/" + run.id)}>Bu deneyin analizi →</button>}
          {canBreak && <button type="button" className="link-btn" onClick={() => go("deney?servis=" + service)}>Bu servise hata ver →</button>}
          <button type="button" className="link-btn" onClick={() => go("loglar")}>Tüm servislerin loglarını ara →</button>
        </div>
      </div>
    </div>
  );
}
