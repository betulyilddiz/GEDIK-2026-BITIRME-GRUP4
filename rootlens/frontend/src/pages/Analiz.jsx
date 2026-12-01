import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import LineChart from "../charts/LineChart";
import { answerFor, buckets, scoreOf, windowState } from "../lib/derive";
import { duration, formatClock, formatTime, number, signalValue } from "../lib/format";
import { PRIMARY_MODEL, methods, runLabel } from "../lib/labels";
import { serviceCard } from "../lib/plain";
import { useStudy } from "../state/StudyContext";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { RunPicker } from "./parts";

import TraceLink from "../ui/TraceLink";
const name = (key) => serviceCard(key)?.name || key;
const palette = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

/** Call path from the entry point down to the suspected service, following the busiest callers. */
function pathTo(edges, root) {
  const path = [root];
  let current = root;
  for (let step = 0; step < 6; step += 1) {
    const caller = edges.filter((e) => e.callee === current && !path.includes(e.caller)).sort((a, b) => b.traces - a.traces)[0];
    if (!caller) break;
    path.unshift(caller.caller);
    current = caller.caller;
  }
  return path;
}

const sourceName = { Prometheus: "Metrik", OpenSearch: "Log", Jaeger: "İz" };

/** Why this service got this rank: the anomaly score, the call-chain adjustment, and what the model saw. */
const plainName = (text) => text.replace(/span/gi, "adım").replace(/\(medyan\)/gi, "(ortanca)");

function ScoreDetail({ candidate, explain }) {
  const [all, setAll] = useState(false);
  const bonus = candidate.dependency_bonus, penalty = candidate.dependency_penalty;
  const known = bonus !== undefined;
  return (
    <div className="score-detail">
      <dl className="kv">
        <dt>Olağandışılık puanı</dt><dd className="num">{number(candidate.score)}</dd>
        {known && <><dt>+ Bu servisi çağıran da olağandışı</dt><dd className="num">{number(bonus)}</dd><dt>− Bu servis olağandışı bir servisi çağırıyor</dt><dd className="num">{number(penalty)}</dd></>}
        <dt>= Kök neden puanı</dt><dd className="num"><b>{number(candidate.rank_score)}</b></dd>
      </dl>
      {explain ? (
        <>
          <h3 className="sub-title">En çok normalden sapan ölçümler</h3>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Ölçüm</th><th>Veri</th><th className="num">Şimdi</th><th className="num">Normalde</th><th className="num">Puana etkisi</th></tr></thead>
            <tbody>{explain.features.slice(0, all ? 10 : 3).map((f) => (
              <tr key={f.name}><th scope="row">{plainName(f.name)}</th><td>{sourceName[f.source] || f.source}</td>
                <td className="num">{signalValue(f.name, f.value)}</td><td className="num">{signalValue(f.name, f.typical)}</td><td className="num">%{Math.round(f.share * 100)}</td></tr>
            ))}</tbody>
          </table></div>
          {!all && explain.features.length > 3 && <button type="button" className="link-btn" onClick={() => setAll(true)}>Hepsini göster</button>}
          <p className="faint">Program yalnız normal dakikaları öğrendi. Bugünün sayıları normalden ne kadar farklıysa puan o kadar yüksek.</p>
        </>
      ) : <p className="faint">Bu dakika için ölçüm dökümü yok.</p>}
    </div>
  );
}

/** Where did the fault start, which service is the source, who was affected. */
export default function Analiz({ go, runId }) {
  const { runs } = useStudy();
  const { openModal } = useModal();
  const options = useMemo(() => (runs || []).filter((r) => r.phase === "complete" && r.service !== "normal"), [runs]);
  const [picked, setPicked] = useState(runId || "");
  // Nobody picked a run yet: open the newest one that actually produced a ranking, so the first view is not empty.
  const [auto, setAuto] = useState(0);
  const chosen = options.find((r) => r.id === picked) || options[Math.min(auto, Math.max(0, options.length - 1))] || null;
  const [run, setRun] = useState(null);
  const [failed, setFailed] = useState(null);

  useEffect(() => { if (runId) setPicked(runId); }, [runId]);
  useEffect(() => {
    setRun(null); setFailed(null);
    if (!chosen) return undefined;
    let alive = true;
    api.run(chosen.id).then((data) => alive && setRun(data)).catch(() => {});
    api.samples(chosen.id, { source: "Jaeger", service: chosen.service, group: "fault", limit: 500 })
      .then((data) => alive && setFailed((data.items || []).find((item) => item.failed) || false)).catch(() => alive && setFailed(false));
    return () => { alive = false; };
  }, [chosen?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const head = (
    <header className="page-head-plain">
      <h1 className="page-title">Anomali ve Kök Neden Analizi</h1>
      <div className="page-head-plain__right"><span className="chip-lite" title="Normal düzeni öğrenen, bozulunca fark eden yapay zeka">{methods[PRIMARY_MODEL]}</span>
        {options.length > 0 && <RunPicker value={chosen?.id} onPick={setPicked} />}</div>
    </header>
  );
  if (!options.length) return <>{head}<p className="faint">Önce bir deney çalıştır.</p><button type="button" className="btn btn--primary" onClick={() => go("deney")}>Deney</button></>;
  if (!run?.result) return <>{head}<p className="faint">Yükleniyor…</p></>;
  if (!picked && auto < Math.min(options.length, 6) - 1 && answerFor(run, PRIMARY_MODEL, "").candidates.length === 0) { setTimeout(() => setAuto(auto + 1), 0); return <>{head}<p className="faint">Yükleniyor…</p></>; }

  const answer = answerFor(run, PRIMARY_MODEL, "");
  const bucket = answer.bucket;
  const cols = buckets(run);
  const ranking = answer.candidates.slice(0, 5);
  const top = Math.max(1, ...ranking.map((c) => c.rank_score));
  const path = bucket ? pathTo(bucket.edges || [], answer.lead?.service || run.service) : [];
  const affected = (run.result.windows || [])
    .filter((w) => w.window_start === bucket?.window_start && windowState(w, PRIMARY_MODEL).state === "anomaly" && w.service !== answer.lead?.service)
    .map((w) => w.service);
  const others = ranking.map((c) => c.service).filter((s) => s !== run.service).slice(0, 2);
  const series = [run.service, ...others].map((service, i) => ({
    key: service, label: name(service) + (service === run.service ? " (bozulan)" : ""), color: palette[i], strong: i === 0,
    values: cols.map((b) => scoreOf(run, service, b.window_start, PRIMARY_MODEL).score ?? null),
  }));
  const right = answer.verdict === "right";

  const lead = answer.lead;
  const leadWindow = (run.result.windows || []).find((w) => lead && w.service === lead.service && w.window_start === bucket?.window_start);
  const topFeature = leadWindow?.explain?.[PRIMARY_MODEL]?.features?.[0];
  const seconds = run.detection_seconds?.[PRIMARY_MODEL];
  const resultText = answer.verdict === "right" ? "Kök neden doğru bulundu."
    : answer.verdict === "wrong" ? `Kök neden yanlış bulundu. Arıza ${name(run.service)} servisine uygulanmıştı.`
    : answer.verdict === "tied" ? "İki servisin puanı eşit çıktı, doğru sayılmadı."
    : "Model bu deneyde bir kaynak gösteremedi.";

  return (
    <>
      {head}

      <section className="hero" aria-label="Sonuç">
        <span className="label">Arızanın en olası kaynağı</span>
        <h2 className="hero__title">{lead ? name(lead.service) + " servisi" : "Belirlenemedi"}</h2>
        <dl className="hero__facts">
          <div><dt>Arıza uygulanan servis</dt><dd>{name(run.service)} <span className="faint">· {runLabel(run, true)}</span></dd></div>
          <div><dt>Etkilenen servisler</dt><dd>{affected.length ? affected.map(name).join(", ") : "Başka servis etkilenmedi"}</dd></div>
          <div><dt>Sonuç</dt><dd className={answer.verdict === "right" ? "is-right-text" : ""}><b>{resultText}</b></dd></div>
          <div><dt>Tespit süresi</dt><dd className="num">{seconds == null ? "Arıza sırasında alarm üretilmedi" : `${duration(seconds)} (arıza açıldıktan sonra)`}</dd></div>
        </dl>
        {lead && topFeature && Math.abs(topFeature.value - topFeature.typical) > 0.1 * Math.max(Math.abs(topFeature.typical), 1e-9) && (
          <p className="plain-sentence">
            Neden: {name(lead.service)} servisinde “{plainName(topFeature.name)}” normalde {signalValue(topFeature.name, topFeature.typical)} iken {signalValue(topFeature.name, topFeature.value)} oldu.
            Model yalnız normal dakikaları öğrendiği için bu sapmayı olağandışı saydı.
          </p>
        )}
      </section>

      <details className="fold">
        <summary>Kanıtları incele</summary>
        <div className="stack">
          <div className="analysis-grid">
            <section className="panel-plain">
              <header className="panel-plain__head"><h2>Kök neden sıralaması</h2></header>
              <ol className="rank">
                {ranking.map((c, i) => (
                  <li key={c.service} className={(c.service === run.service ? "is-truth " : "") + "is-click"} tabIndex={0}
                    title="Puanın nasıl çıktığını göster"
                    onClick={() => openModal({ title: `${name(c.service)} · puan nasıl çıktı?`, icon: "target", wide: true,
                      content: <ScoreDetail candidate={c} explain={(run.result.windows || []).find((w) => w.service === c.service && w.window_start === bucket?.window_start)?.explain?.[PRIMARY_MODEL]} /> })}>
                    <span className="rank__n num">{i + 1}</span>
                    <span className="rank__name">{name(c.service)}{c.service === run.service && <small>arıza uygulanan</small>}</span>
                    <span className="rank__bar"><i style={{ width: `${(c.rank_score / top) * 100}%` }} /></span>
                    <span className="rank__score num">{number(c.rank_score)}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="panel-plain">
              <header className="panel-plain__head"><h2>Çağrı yolu</h2></header>
              <ol className="path">
                {path.map((service, i) => (
                  <li key={service} className={service === answer.lead?.service ? "is-root" : ""}>
                    <span>{name(service)}</span>{i < path.length - 1 && <Icon name="arrow-right" size={16} />}
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <section className="panel-plain">
            <header className="panel-plain__head"><h2>Arıza skoru</h2></header>
            <LineChart xLabels={cols.map((b) => formatClock(b.window_start))} series={series} thresholdLabel="Alarm"
              bandFrom={cols.findIndex((b) => run.fault_start && b.window_start >= run.fault_start)} label="Servislerin arıza skoru" />
          </section>

          <section className="panel-plain origin">
            <header className="panel-plain__head"><h2>Gerçek kayıtlar</h2></header>
            <div className="origin__row">
              <div><span className="label">İlk hatalı çağrı</span><strong className="num">{failed ? formatTime(failed.time) : "—"}</strong></div>
              <div>{failed?.trace_id && <TraceLink id={failed.trace_id}>İzi aç</TraceLink>}</div>
              <div><button type="button" className="btn btn--sm btn--primary" onClick={() => go("servis?servis=" + run.service)}>Servisin loglarını aç</button></div>
            </div>
          </section>
        </div>
      </details>
    </>
  );
}
