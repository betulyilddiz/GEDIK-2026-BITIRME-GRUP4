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
import { DetectionDetail, ModelDecision, RunFacts, VerdictDetail } from "./details";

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

/** Who calls whom among the affected services, from the real traces of that minute. Arrow: caller → called. */
function ImpactGraph({ lead, truth, affected, edges }) {
  const names = [...new Set([truth, lead, ...affected].filter(Boolean))].slice(0, 9);
  const among = (edges || []).filter((e) => names.includes(e.caller) && names.includes(e.callee) && e.caller !== e.callee);
  const depth = Object.fromEntries(names.map((n) => [n, 0]));
  for (let pass = 0; pass < names.length; pass += 1) {
    let changed = false;
    for (const e of among) if (depth[e.callee] < depth[e.caller] + 1 && depth[e.caller] + 1 < names.length) { depth[e.callee] = depth[e.caller] + 1; changed = true; }
    if (!changed) break;
  }
  const columns = [];
  names.forEach((n) => { (columns[depth[n]] ||= []).push(n); });
  const W = 170, H = 38, GX = 90, GY = 18;
  const rows = Math.max(...columns.filter(Boolean).map((c) => c.length));
  const pos = {};
  columns.forEach((col, c) => (col || []).forEach((n, r) => { pos[n] = { x: 10 + c * (W + GX), y: 10 + r * (H + GY) + ((rows - col.length) * (H + GY)) / 2 }; }));
  const width = 20 + columns.length * (W + GX) - GX, height = 20 + rows * (H + GY) - GY;
  return (
    <svg className="impact" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Etkilenen servislerin bağlantı şeması">
      <defs><marker id="imp-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="var(--text-3)" /></marker></defs>
      {among.map((e) => {
        const a = pos[e.caller], b = pos[e.callee];
        return <line key={e.caller + e.callee} x1={a.x + W} y1={a.y + H / 2} x2={b.x} y2={b.y + H / 2} stroke="var(--text-3)" strokeWidth="1.5" markerEnd="url(#imp-arrow)" />;
      })}
      {names.map((n) => (
        <g key={n} transform={`translate(${pos[n].x},${pos[n].y})`}>
          <rect width={W} height={H} rx="10" fill="var(--surface-2)" stroke={n === lead ? "var(--accent)" : n === truth ? "var(--mid)" : "var(--border-strong)"} strokeWidth={n === lead || n === truth ? 2 : 1} />
          <text x={W / 2} y={H / 2 + 5} textAnchor="middle" fill="var(--text)" fontSize="14" fontWeight={n === lead ? 700 : 500}>{name(n)}</text>
        </g>
      ))}
    </svg>
  );
}

/** Where did the fault start, which service is the source, who was affected. */
export default function Analiz({ go, runId }) {
  const { runs } = useStudy();
  const { openModal, closeModal } = useModal();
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
      <h1 className="page-title">Yapay Zekâ Analizi</h1>
      <div className="page-head-plain__right">{options.length > 0 && <RunPicker value={chosen?.id} onPick={setPicked} />}</div>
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
  const marked = run.fault_marked_at ? new Date(run.fault_marked_at) : null;
  const verdict = answer.verdict;
  const resultText = verdict === "right" ? "Doğru" : verdict === "wrong" ? "Yanlış" : verdict === "tied" ? "Eşit puan" : "Belirlenemedi";

  return (
    <>
      {head}

      <section className="cards4" aria-label="Sonuç">
        <button type="button" className="card-stat card-btn" onClick={() => openModal({ title: "Uygulanan arıza", icon: "bolt", side: true, content: <RunFacts run={run} go={go} close={closeModal} /> })}>
          <span className="label">Arıza uygulanan servis</span><strong>{name(run.service)}</strong><small>{runLabel(run, true)}</small>
        </button>
        <button type="button" className="card-stat card-btn" disabled={!lead} onClick={() => openModal({ title: "Model nasıl karar verdi?", icon: "target", side: true, content: <ModelDecision run={run} lead={lead} bucket={bucket} candidate={ranking[0]} /> })}>
          <span className="label">Modelin bulduğu servis</span><strong>{lead ? name(lead.service) : "—"}</strong>
        </button>
        <button type="button" className="card-stat card-btn" onClick={() => openModal({ title: "Sonuç nasıl bulundu?", icon: "check", side: true, content: <VerdictDetail answer={answer} truth={run.service} ranking={ranking} /> })}>
          <span className="label">Sonuç</span><strong className={verdict === "right" ? "num--ok" : verdict === "wrong" ? "num--bad" : "num--warn"}>{resultText}</strong>
        </button>
        <button type="button" className="card-stat card-btn" onClick={() => openModal({ title: "Tespit süresi nasıl hesaplandı?", icon: "clock", side: true, content: <DetectionDetail run={run} seconds={seconds} /> })}>
          <span className="label">Tespit süresi</span><strong className="num">{seconds == null ? "—" : duration(seconds)}</strong><small>{seconds == null ? "Alarm üretilmedi" : "arıza onayından alarma"}</small>
        </button>
      </section>

      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Etkilenen servisler</h2></header>
        {affected.length || lead
          ? <ImpactGraph lead={lead?.service} truth={run.service} affected={affected} edges={bucket?.edges} />
          : <p className="faint">Etkilenen başka servis yok.</p>}
        {lead && topFeature && Math.abs(topFeature.value - topFeature.typical) > 0.1 * Math.max(Math.abs(topFeature.typical), 1e-9) && (
          <p className="plain-sentence">{name(lead.service)}: “{plainName(topFeature.name)}” normalde {signalValue(topFeature.name, topFeature.typical)} iken {signalValue(topFeature.name, topFeature.value)} oldu.</p>
        )}
      </section>

      <details className="fold">
        <summary>Kanıtlar</summary>
        <div className="stack">
          <section className="panel-plain">
            <header className="panel-plain__head"><h2>Anomali skoru</h2></header>
            <p className="faint">Servisin kendi normalinden ne kadar saptığı. 1’in üstü alarmdır.</p>
            <LineChart xLabels={cols.map((b) => formatClock(b.window_start))} series={series} thresholdLabel="Alarm"
              bandFrom={cols.findIndex((b) => run.fault_start && b.window_start >= run.fault_start)} label="Servislerin anomali skoru" />
          </section>

          <section className="panel-plain">
            <header className="panel-plain__head"><h2>Kök neden puanı</h2></header>
            <p className="faint">Anomali skoru ile çağrı zinciri düzeltmesinin toplamı: kaynağı sıralar. Satıra tıklayınca hesabı açılır.</p>
            <ol className="rank">
              {ranking.map((c, i) => (
                <li key={c.service} className={(c.service === run.service ? "is-truth " : "") + "is-click"} tabIndex={0}
                  onClick={() => openModal({ title: `${name(c.service)} · puan nasıl çıktı?`, icon: "target", side: true,
                    content: <ScoreDetail candidate={c} explain={(run.result.windows || []).find((w) => w.service === c.service && w.window_start === bucket?.window_start)?.explain?.[PRIMARY_MODEL]} /> })}>
                  <span className="rank__n num">{i + 1}</span>
                  <span className="rank__name">{name(c.service)}{c.service === run.service && <small>arıza uygulanan</small>}</span>
                  <span className="rank__bar"><i style={{ width: `${(c.rank_score / top) * 100}%` }} /></span>
                  <span className="rank__score num">{number(c.rank_score)}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="panel-plain origin">
            <header className="panel-plain__head"><h2>Gerçek kayıtlar</h2></header>
            <div className="origin__row">
              {failed && <div><span className="label">İlk hatalı çağrı</span><strong className="num">{formatTime(failed.time)}</strong></div>}
              <div>{failed?.trace_id && <TraceLink id={failed.trace_id}>Çağrı izini aç</TraceLink>}</div>
              <div><button type="button" className="btn btn--sm btn--primary" onClick={() => go(`servis?servis=${run.service}&deney=${run.id}`)}>Servisin kayıtlarını aç</button></div>
            </div>
          </section>
        </div>
      </details>
    </>
  );
}
