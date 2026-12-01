import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { answerFor } from "../lib/derive";
import { duration, formatDate, formatDateSec, percent, integer } from "../lib/format";
import { PRIMARY_MODEL, runLabel } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import LogPanel from "./LogPanel";
import SamplePanel from "./SamplePanel";
import { experimentRange } from "./LogExplorer";

const tabs = [["logs", "Kayıtlar"], ["traces", "Yolculuklar"], ["metrics", "Ölçümler"]];
const phaseWord = { complete: "Tamamlandı", cancelled: "Durduruldu", baseline: "Sürüyor", ready: "Sürüyor", fault: "Sürüyor" };

/** Left: every experiment ever run. Right: the chosen one, healthy period next to the broken period. */
export default function Deneyler({ go, runId }) {
  const { runs, liveEntry } = useStudy();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState(runId || "");
  const [tab, setTab] = useState("logs");
  const [onlyBad, setOnlyBad] = useState(false);
  const [detail, setDetail] = useState(null);
  const [stats, setStats] = useState(null);

  const list = useMemo(() => {
    const q = text.trim().toLocaleLowerCase("tr");
    return (runs || []).filter((r) => r.phase !== "cancelled" || r.started_at)
      .filter((r) => !q || runLabel(r, true).toLocaleLowerCase("tr").includes(q) || r.service.includes(q));
  }, [runs, text]);
  const chosen = list.find((r) => r.id === picked) || list.find((r) => r.phase === "complete") || list[0] || null;

  useEffect(() => {
    setDetail(null); setStats(null);
    if (!chosen) return undefined;
    let alive = true;
    api.run(chosen.id).then((d) => alive && setDetail(d)).catch(() => {});
    api.faultStats(chosen.id).then((d) => alive && setStats(d)).catch(() => {});
    return () => { alive = false; };
  }, [chosen?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const healthy = detail ? experimentRange(detail, "healthy") : null;
  const fault = detail ? experimentRange(detail, "fault") : null;
  const answer = detail?.result ? answerFor(detail, PRIMARY_MODEL, "") : null;
  const seconds = detail?.completed_at && detail?.started_at ? (new Date(detail.completed_at) - new Date(detail.started_at)) / 1000 : null;
  const source = tab === "traces" ? "Jaeger" : "Prometheus";
  const noFault = chosen?.service === "normal";

  return (
    <>
      <header className="page-head-plain">
        <h1 className="page-title">Deneyler</h1>
        <div className="page-head-plain__right">
          {liveEntry && <button type="button" className="btn" onClick={() => go("deney/yeni")}>Çalışan deneye git</button>}
          <button type="button" className="btn btn--primary" onClick={() => go("deney/yeni")}>+ Yeni deney</button>
        </div>
      </header>

      <div className="runs-split">
        <aside className="runs-list" aria-label="Geçmiş deneyler">
          <input className="runs-list__search" type="search" value={text} placeholder="Deney ara" onChange={(event) => setText(event.target.value)} aria-label="Deney ara" />
          <ul>
            {list.map((r) => (
              <li key={r.id}>
                <button type="button" aria-current={chosen?.id === r.id ? "true" : undefined} onClick={() => setPicked(r.id)}>
                  <strong>{runLabel(r, true)}</strong>
                  <span className="num">{formatDate(r.started_at)}</span>
                  <em>{phaseWord[r.phase] || r.phase}</em>
                </button>
              </li>
            ))}
          </ul>
          <p className="num faint">Toplam {list.length} deney</p>
        </aside>

        <section className="run-detail">
          {!chosen && <p className="faint">Henüz deney yok.</p>}
          {chosen && (
            <>
              <header className="run-detail__head">
                <h2>{runLabel(chosen, true)}</h2>
                <dl className="run-facts">
                  <div><dt>Başlangıç</dt><dd className="num">{formatDateSec(chosen.started_at)}</dd></div>
                  <div><dt>Süre</dt><dd className="num">{duration(seconds)}</dd></div>
                  <div><dt>Durum</dt><dd>{phaseWord[chosen.phase] || chosen.phase}</dd></div>
                </dl>
              </header>

              {stats && !noFault && (
                <dl className="run-summary">
                  <div><dt>Ayarlanan hata</dt><dd className="num">{stats.configured_rate == null ? "—" : percent(stats.configured_rate)}</dd></div>
                  <div><dt>Görülen hata</dt><dd className="num">{stats.observed_rate == null ? "—" : percent(stats.observed_rate)}</dd></div>
                  <div><dt>İstek</dt><dd className="num">{integer(stats.requests)} · {integer(stats.failed)} hatalı</dd></div>
                  {answer && <div><dt>RootLens</dt><dd>{answer.verdict === "right" ? "Doğru buldu" : "Bulamadı"}</dd></div>}
                </dl>
              )}
              {stats?.effective === false && <p className="plain-sentence">Bu denemede hata görülmedi, hesaba katılmaz.</p>}

              <nav className="kind-tabs" aria-label="Veri türü">
                {tabs.map(([key, label]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
                {tab !== "metrics" && <label className="check run-detail__filter"><input type="checkbox" checked={onlyBad} onChange={(event) => setOnlyBad(event.target.checked)} /> Yalnız hatalılar</label>}
              </nav>

              <div className="two-up">
                {tab === "logs" ? (
                  <>
                    <LogPanel title="Sağlıklı dönem" tone="good" service={chosen.service === "normal" ? "checkout" : chosen.service} range={healthy} empty="Kayıt yok." />
                    <LogPanel title="Arızalı dönem" tone="bad" service={chosen.service === "normal" ? "checkout" : chosen.service} range={fault} missing={!!detail && !fault} onlyProblems={onlyBad} empty={noFault ? "Bu denemede hata verilmedi." : detail && !fault ? "Bu dönemde bu servisten kayıt gelmedi." : "Kayıt yok."} />
                  </>
                ) : (
                  <>
                    <SamplePanel title="Sağlıklı dönem" source={source} runId={chosen.id} service={chosen.service === "normal" ? "checkout" : chosen.service} group="healthy" empty="Kayıt yok." />
                    <SamplePanel title="Arızalı dönem" source={source} runId={chosen.id} service={chosen.service === "normal" ? "checkout" : chosen.service} group="fault" onlyProblems={onlyBad && tab === "traces"} empty="Kayıt yok." />
                  </>
                )}
              </div>

              <div className="home-links">
                <button type="button" className="link-btn" onClick={() => go("analiz/" + chosen.id)}>Analize bak →</button>
                {!noFault && <button type="button" className="link-btn" onClick={() => go("servis?servis=" + chosen.service)}>Servisin verisi →</button>}
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
