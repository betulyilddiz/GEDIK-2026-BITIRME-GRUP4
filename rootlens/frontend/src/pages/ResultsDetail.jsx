import { useEffect, useState } from "react";
import { links } from "../api";
import { useReport } from "../hooks/usePooled";
import { answerFor, buckets, isNormalRun, stageCounts } from "../lib/derive";
import { formatClock, formatDateSec, formatTime, number, percent } from "../lib/format";
import { cellRates, valueClass } from "../lib/grade";
import { aiMethods, matrixColumns, methodName, runLabel, serviceTitle, sourceByKey } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, Chip, EmptyState, Fact, LinkButton, LoadingCard, PageHead } from "../ui";
import Icon from "../ui/Icon";
import { ModelPicker, RunNotices } from "./parts";

const metricCols = [
  ["precision", "Precision", "alarmlar doğru mu?", false],
  ["recall", "Recall", "arızayı yakaladı mı?", false],
  ["f1", "F1", "genel denge", false],
  ["false_alarm_rate", "Yanlış alarm", "sağlam durumda alarm", true],
  ["top1", "Top-1", "ilk aday doğru mu?", false],
  ["top3", "Top-3", "ilk üçte mi?", false],
  ["auroc", "AUROC", "ayırma gücü", false],
];

const sections = [
  ["ozet", "Özet"], ["yontemler", "Model ölçütleri"], ["kaynaklar", "Veri türleri"], ["siralama", "Aday sıralaması"],
  ["dogrulama", "Doğrulama"], ["tum-yontemler", "Tüm yöntemler"], ["ablasyon", "Ablasyon"], ["egitim", "Model eğitimi"], ["formuller", "Formüller"],
];

export default function ResultsDetail({ go, runId }) {
  const { resultRun: run, selectRun, selectedId, model, windowStart } = useStudy();
  useEffect(() => { if (runId && runId !== selectedId) selectRun(runId); }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const anchor = location.hash.split("?")[1];
    if (anchor && run) document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth" });
  }, [run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = <button type="button" className="back-link" onClick={() => go(`sonuc/${runId || run?.id || ""}`)}><Icon name="arrow-left" size={16} />Sonuca dön</button>;
  if (!run) return <><PageHead title="Tüm ayrıntılar" back={back} /><LoadingCard lines={6} /></>;
  if (!run.result) return <><PageHead title="Tüm ayrıntılar" back={back} /><EmptyState title="Henüz sonuç yok" action={<Button onClick={() => go("deney")}>Deneye dön</Button>} /></>;
  const evaluation = run.result.evaluation;
  const rows = aiMethods.filter((key) => evaluation.methods[key]);

  return (
    <>
      <PageHead title="Tüm ayrıntılar" text={`${runLabel(run)} · ${formatDateSec(run.started_at)}`} back={back}
        actions={<><ModelPicker /><Button icon="doc" onClick={() => go(`sonuc/${run.id}/kayitlar`)}>Ham kayıtlar</Button><LinkButton icon="download" href={links.exportRun(run.id)}>JSON indir</LinkButton></>} />
      <RunNotices run={run} />
      <nav className="toc" aria-label="Bölümler">{sections.map(([id, name]) => <a key={id} href={`#/sonuc/${run.id}/ayrinti?${id}`}
        onClick={(event) => { event.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); }}>{name}</a>)}</nav>

      <section id="ozet" className="detail-section card card--flat"><h2>Özet</h2><RunTiles run={run} /></section>

      <section id="yontemler" className="detail-section card card--flat">
        <h2>Model ölçütleri</h2>
        <MetricTable methods={evaluation.methods} keys={rows} detection={run.detection_seconds} />
        <div className="row">
          {run.result.timing_ms && <Chip tone="none" icon="clock">Analiz süresi {number(run.result.timing_ms.total_ms)} ms</Chip>}
          <Chip tone="none" icon="grid">{evaluation.common_windows} ortak etiketli dakika</Chip>
          <Chip tone="none" icon="target">{evaluation.common_root_windows}/{evaluation.labeled_root_windows} kök neden dakikası</Chip>
          <LateChip run={run} />
        </div>
      </section>

      <section id="kaynaklar" className="detail-section card card--flat">
        <h2>Hangi veri türü hatayı yakaladı?</h2>
        <p className="note">Satır: model · Sütun: modele verilen veri. Hücre: yakalama oranı ve yanlış alarm oranı (tp/fp/fn/tn).</p>
        <SourceTable matrix={run.result.model_matrix} />
      </section>

      <section id="siralama" className="detail-section card card--flat"><h2>Aday sıralaması</h2><RankingTable run={run} model={model} windowStart={windowStart} /></section>
      <section id="dogrulama" className="detail-section card card--flat"><h2>Deney doğrulaması</h2><Validation run={run} model={model} /></section>

      <section id="tum-yontemler" className="detail-section card card--flat">
        <h2>Tüm yöntemler ve veri kaynakları</h2>
        <p className="note">Tek kaynaklı eşik yöntemleri (Metrik, Log, Trace), birleşik eşik (M+L+T) ve beş yapay zekâ modeli; {evaluation.common_windows}/{evaluation.labeled_windows} etiketli dakika ortak.</p>
        <MetricTable methods={evaluation.methods} keys={Object.keys(evaluation.methods)} detection={run.detection_seconds} />
      </section>

      {run.result.ablation?.methods && (
        <section id="ablasyon" className="detail-section card card--flat">
          <h2>Ablasyon · kaynak kombinasyonları</h2>
          <p className="note">Yalnız üç kaynağın da ölçüldüğü {run.result.ablation.common_windows} dakikada karşılaştırılır; eksik kaynak bir kombinasyonu iyi ya da kötü göstermez.</p>
          <MetricTable methods={run.result.ablation.methods} keys={Object.keys(run.result.ablation.methods)} />
        </section>
      )}

      <section id="egitim" className="detail-section card card--flat"><h2>Model eğitimi</h2><Training run={run} /></section>

      <section id="formuller" className="detail-section card card--flat">
        <h2>Formüller</h2>
        <ul className="points">
          <li><Icon name="chevron-right" size={16} /><span><strong>Precision</strong> = doğru alarm / tüm alarmlar.</span></li>
          <li><Icon name="chevron-right" size={16} /><span><strong>Recall</strong> = yakalanan arızalı dakika / tüm arızalı dakikalar.</span></li>
          <li><Icon name="chevron-right" size={16} /><span><strong>F1</strong> = 2 × doğru alarm / (2 × doğru alarm + yanlış alarm + kaçırılan arıza).</span></li>
          <li><Icon name="chevron-right" size={16} /><span><strong>Yanlış alarm</strong> = alarm verilen normal dakika / tüm normal dakikalar.</span></li>
          <li><Icon name="chevron-right" size={16} /><span><strong>Top-1</strong> = bozulan servisin ilk sıraya girdiği arıza dakikalarının oranı. Eşit puan başarı sayılmaz.</span></li>
          <li><Icon name="chevron-right" size={16} /><span><strong>İlk tespit</strong> = arıza bildiriminden ilk alarma kadar geçen süre (veri toplama beklemeleri dahil).</span></li>
          <li><Icon name="chevron-right" size={16} /><span><strong>Sapma puanı</strong> 1'in üstündeyse o dakika “tuhaf” sayılır. “—” hesaplanamadı demektir.</span></li>
        </ul>
      </section>
    </>
  );
}

function LateChip({ run }) {
  const state = run.late_arrivals?.state;
  if (!state) return null;
  if (state === "pending") return <Chip tone="mid" icon="clock">Geç kayıt kontrolü sürüyor</Chip>;
  if (state === "partial") return <Chip tone="bad">Geç kayıt kontrolü eksik</Chip>;
  return <Chip tone="good">Geç kayıt kontrolü tamam · {run.late_arrivals.added_spans} ek span</Chip>;
}

function RunTiles({ run }) {
  const { completedCount } = useStudy();
  const report = useReport(completedCount || null);
  const cfg = run.configuration || {};
  const key = `${run.service} / ${cfg.fault_variant} / ${cfg.load_profile || "normal"}`;
  const repeats = report.data?.conditions?.[key]?.including_one_class_svm?.runs;
  const minutes = run.completed_at ? Math.round((new Date(run.completed_at) - new Date(run.started_at)) / 60000) : null;
  const counts = stageCounts(run);
  return (
    <>
      <div className="facts">
        <Fact label="Tekrar sayısı" value={report.loading ? "…" : repeats ? `${repeats} kez` : "—"} />
        <Fact label="Toplam süre" value={minutes == null ? "—" : `${minutes} dk`} />
        <Fact label="Normali öğrenme" value={`${counts.reference} dk`} />
        <Fact label="Kontrol" value={`${counts.control} dk`} />
        <Fact label="Arıza ölçümü" value={isNormalRun(run) ? "Arıza yok" : `${counts.fault} dk`} />
        <Fact label="Toplanan dakika" value={`${counts.collected}/${counts.total}`} />
      </div>
      <ul className="points">
        <li><Icon name="clock" size={16} /><span>Başlangıç {formatDateSec(run.started_at)} · arıza bildirimi {formatTime(run.fault_marked_at)} · arıza ölçümü {formatTime(run.fault_start)} · bitiş {formatTime(run.completed_at)}</span></li>
        <li><Icon name="tune" size={16} /><span>Dakika {run.window_seconds} sn · veri bekleme payı {run.ingestion_grace_seconds} sn · arınma süresi {run.washout_seconds} sn · analiz sürümü <code>{run.result.analysis_version}</code></span></li>
        {run.flag && <li><Icon name="bolt" size={16} /><span>Arıza ayarı <code>{run.flag}</code> = <code>{run.flag_value}</code>{run.control ? ` · durum: ${run.control.state}` : ""}</span></li>}
        {cfg.operator_note && <li><Icon name="doc" size={16} /><span>Not: {cfg.operator_note}</span></li>}
        {run.late_arrivals?.note && <li><Icon name="info" size={16} /><span>{run.late_arrivals.note}</span></li>}
      </ul>
    </>
  );
}

export function MetricTable({ methods: rows, keys, detection, extra }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Yöntem</th>{metricCols.map(([, name, hint]) => <th key={name} className="num">{name}<small>{hint}</small></th>)}
          {detection && <th className="num">İlk tespit<small>kaç saniyede</small></th>}
          <th className="num">TP / FP / FN / TN</th>{extra && extra.head}</tr></thead>
        <tbody>{keys.filter((key) => rows[key]).map((key) => {
          const r = rows[key];
          return (
            <tr key={key}>
              <th scope="row">{methodName(key)}</th>
              {metricCols.map(([field, , , invert]) => <td key={field} className={"num " + valueClass(r[field], invert)}>{percent(r[field])}</td>)}
              {detection && <td className="num">{detection[key] == null ? "—" : `${number(detection[key])} sn`}</td>}
              <td className="num">{r.tp ?? "—"} / {r.fp ?? "—"} / {r.fn ?? "—"} / {r.tn ?? "—"}</td>
              {extra && extra.cell(key, r)}
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

export function SourceTable({ matrix }) {
  if (!matrix?.rows) return <p className="muted">Veri türü karşılaştırması yok.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Model</th>{matrixColumns.map((c) => <th key={c.key}>{c.tech}<small>{c.plain}</small></th>)}</tr></thead>
        <tbody>{Object.entries(matrix.rows).map(([model, cells]) => (
          <tr key={model}><th scope="row">{methodName(model)}</th>{matrixColumns.map((c) => {
            const cell = cells[c.key];
            const rates = cellRates(cell);
            return (
              <td key={c.key}>
                <div>Yakaladı <b className={valueClass(rates.recall)}>{percent(rates.recall)}</b></div>
                <div className="note">Yanlış alarm <span className={valueClass(rates.false_alarm_rate, true)}>{percent(rates.false_alarm_rate)}</span></div>
                {cell && <div className="note num">{cell.tp}/{cell.fp}/{cell.fn}/{cell.tn}</div>}
              </td>
            );
          })}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function RankingTable({ run, model, windowStart }) {
  const [start, setStart] = useState(windowStart);
  const answer = answerFor(run, model, start);
  const bucket = answer.bucket;
  return (
    <>
      <label className="field" style={{ maxWidth: 260 }}>Dakika
        <select value={bucket?.window_start || ""} onChange={(e) => setStart(e.target.value)}>
          {buckets(run).map((b) => <option key={b.window_start} value={b.window_start}>{formatTime(b.window_start)}</option>)}
        </select>
      </label>
      {!answer.candidates.length ? <p className="muted">Bu dakikada {methodName(model)} aday üretmedi.</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>#</th><th>Servis</th><th>Rol</th><th className="num">Sapma puanı</th><th className="num">Sıralama puanı</th><th className="num">Eşitlik gücü</th><th>Çağıranlar</th><th className="num">Destekleyen iz</th></tr></thead>
          <tbody>{answer.candidates.map((c, i) => (
            <tr key={c.service}><td>{i + 1}</td><th scope="row">{serviceTitle(c.service)}</th><td>{c.role || "—"}</td>
              <td className="num">{number(c.score)}</td><td className="num">{number(c.rank_score)}</td><td className="num">{number(c.tie_strength)}</td>
              <td>{c.caller_services?.join(", ") || "—"}</td><td className="num">{c.downstream_trace_count} / {c.upstream_trace_count}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {answer.tied && <Banner tone="mid">İlk sıradaki adayların puanı eşit; bu dakika “doğru buldu” sayılmaz.</Banner>}
      {bucket?.edges?.length > 0 && (
        <details className="more"><summary>Bu dakikadaki çağrı izleri ({bucket.edges.length})</summary>
          <div className="table-wrap"><table className="table"><thead><tr><th>Çağıran</th><th>Çağrılan</th><th className="num">İz</th></tr></thead>
            <tbody>{bucket.edges.map((e) => <tr key={e.caller + e.callee}><td>{serviceTitle(e.caller)}</td><td>{serviceTitle(e.callee)}</td><td className="num">{e.traces}</td></tr>)}</tbody></table></div>
        </details>
      )}
    </>
  );
}

function Validation({ run, model }) {
  const intervals = run.windows.filter((w) => w.stage === "fault");
  if (!intervals.length) return <p className="muted">Bu deneyde arıza dakikası yok.</p>;
  const scoreAt = (start) => run.result.windows.find((w) => w.service === run.service && w.window_start === start)?.scores?.[model];
  const detected = intervals.filter((w) => (scoreAt(w.start) ?? 0) > 1).length;
  return (
    <>
      <p>{methodName(model)} · {detected}/{intervals.length} arıza dakikasında bozulan servis tespit edildi · {intervals.filter((w) => w.collection).length}/{intervals.length} dakika toplandı.</p>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Dakika</th><th>Veri</th><th>Hedef işlem kanıtı</th><th>Hedefte sapma</th><th>Hedefin sırası</th></tr></thead>
        <tbody>{intervals.map((interval) => {
          const bucket = run.result.time_buckets.find((b) => b.window_start === interval.start);
          const audit = interval.collection?.operation_audit;
          const value = scoreAt(interval.start);
          const ranking = bucket?.rankings?.[model] || [];
          const index = ranking.findIndex((c) => c.service === run.service);
          const tied = index >= 0 && ranking.some((c, i) => i !== index && c.rank_score === ranking[index].rank_score && c.tie_strength === ranking[index].tie_strength);
          const counts = interval.collection?.counts;
          return (
            <tr key={interval.start}>
              <th scope="row">{formatClock(interval.start)}</th>
              <td>{counts ? Object.entries(counts).map(([s, n]) => `${sourceByKey[s]?.tech || s} ${n}`).join(" · ") : "Bekleniyor"}</td>
              <td>{!interval.collection ? "Ölçüm bekleniyor" : !audit ? "İşlem bilgisi kaydedilmemiş" : audit.observed_server_spans
                ? `${audit.expected_operation}: ${audit.observed_server_spans} span, ${audit.error_server_spans} hatalı` : `${audit.expected_operation}: gelen çağrı gözlenmedi`}</td>
              <td>{!interval.collection ? "Bekliyor" : value == null ? "Veri yetersiz" : value > 1 ? "Tespit edildi" : "Kaçırıldı"}</td>
              <td>{index < 0 ? "Aday listesinde yok" : `${index + 1}. sıra${tied ? " · eşit puan" : ""}`}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <p className="note">Log ve trace kayıtları örneklenmiştir; sıfır gözlem işlemin yapılmadığını kanıtlamaz. Eksik veya değerlendirilemeyen dakikalar başarılı sayılmaz.</p>
    </>
  );
}

function Training({ run }) {
  const services = Object.entries(run.result.model?.services || {});
  if (!services.length) return <p className="muted">Eğitim için servis başına en az {run.result.model?.minimum_reference_windows ?? run.result.minimum_reference_windows} normal dakika ve en az iki veri türü gerekir.</p>;
  return (
    <div className="table-wrap"><table className="table">
      <thead><tr><th>Servis</th><th className="num">Normal dakika</th><th>Veri türleri</th><th className="num">Sinyal sayısı</th></tr></thead>
      <tbody>{services.map(([name, info]) => (
        <tr key={name}><th scope="row">{serviceTitle(name)}</th><td className="num">{info.training_windows}</td>
          <td>{info.sources.map((s) => sourceByKey[s]?.tech || s).join(", ")}</td><td className="num" title={info.features.join(", ")}>{info.features.length}</td></tr>
      ))}</tbody>
    </table></div>
  );
}

