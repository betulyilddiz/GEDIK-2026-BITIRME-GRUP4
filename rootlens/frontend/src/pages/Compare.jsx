import { useState } from "react";
import Bars, { GroupedBars } from "../charts/Bars";
import HeatGrid from "../charts/HeatGrid";
import Ring from "../charts/Ring";
import { useReport, useSourceModels, useSources } from "../hooks/usePooled";
import { duration, formatDate, percent, percentRound } from "../lib/format";
import { cellRates, measures, tone as toneOf, winners } from "../lib/grade";
import { aiMethods, conditionRank, conditionTitle, methodKeys, methodTitles, modelKey, runLabel, sourceKeys, sourceTitles } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Button, Card, Chip, EmptyState, LinkButton, LoadingCard, PageHead, Points, Segmented } from "../ui";
import Icon, { toneIcon } from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { ServiceBadge } from "./parts";
import ModelReport, { MethodGrid } from "./ModelReport";
import { SourceTable } from "./ResultsDetail";
import { links } from "../api";

const metricOptions = [
  { value: "recall", label: "Arızayı yakalama" },
  { value: "f1", label: "Denge puanı (F1)" },
  { value: "false_alarm_rate", label: "Yanlış alarm" },
  { value: "top1", label: "Doğru servis" },
];

const sectionTitles = {
  model: ["Model raporu", "5 yöntem; her biri metrik, log, trace ve üçü birlikte verisiyle ayrı eğitildi · tüm geçerli deneylerin toplamı"],
  senaryo: ["Senaryo sonuçları", "Her arıza türünde modellerin başarısı."],
  veri: ["Veri kaynakları", "Hangi veri türü arızayı daha iyi buluyor? 5 yöntem, aynı deneylerde metrik, log, trace ve birlikte"],
};

export default function Compare({ go, section = "model" }) {
  const { completedCount, loadingRuns } = useStudy();
  const version = completedCount || null;
  const report = useReport(version);
  const sources = useSources(version);
  const [title, text] = sectionTitles[section] || sectionTitles.model;
  const head = <PageHead title={title} text={text}
    actions={section === "model" && <LinkButton icon="download" href={links.sourceModelsJson()} download>Model sonuçları (JSON)</LinkButton>} />;
  if (loadingRuns || (version && (report.loading || sources.loading) && !report.data)) return <>{head}<LoadingCard lines={4} /></>;
  if (!version || report.error || !report.data) {
    return <>{head}<EmptyState icon="bars" title="Karşılaştırma için tamamlanmış deney gerekli"
      text={report.error?.message || "Deneyler bitince modeller burada yan yana gelir."}
      action={<Button variant="primary" onClick={() => go("deney")} iconRight="arrow-right">Deneye git</Button>} /></>;
  }
  return (
    <>
      {head}
      {section === "model" && <Winners data={sources.data} go={go} />}
      {section === "senaryo" && <ScenarioCard report={report.data} go={go} />}
      {section === "veri" && <SourceCompare />}
    </>
  );
}

const gridOptions = [
  { value: "f1", label: "F1" },
  { value: "recall", label: "Recall" },
  { value: "false_alarm_rate", label: "Yanlış alarm" },
  { value: "top1", label: "Top-1" },
];

/** The 5 x 4 overview plus the full table (every method on every data type). */
function MethodSummary({ cells, text }) {
  const [measure, setMeasure] = useState("f1");
  return (
    <>
      <Segmented label="Ölçüt" value={measure} onChange={setMeasure} options={gridOptions} />
      <MethodGrid cells={cells} measure={measure} />
      <p className="faint">Çerçeveli hücre: o veri türünde en iyi yöntem. {text}</p>
      <ModelReport cells={cells} top1={Object.fromEntries(aiMethods.map((key) => [key, cells[key]?.top1]))} />
    </>
  );
}

function Winners({ data, go }) {
  const studied = useSourceModels().data;
  const excluded = data?.excluded_runs || [];
  if (!studied?.available) return <EmptyState icon="brain" title="Model sonuçları yok" text="Model çalışması henüz çalıştırılmadı (rootlens/tools/modelleri_guncelle.sh)." />;
  return (
    <Card title="Model raporu" icon="brain" headExtra={<span className="faint">tüm geçerli deneylerin toplamı · satırlar yöntem, sütunlar veri türü</span>}>
      <MethodSummary cells={studied.pooled}
        text={`${studied.runs} geçerli deney. Her deney, o deneyi hiç görmemiş modelle test edildi (bir deneyi dışarıda bırakma); alarm eşiği de yalnız eğitim deneylerinden seçildi. Log sütunu: log mesajları BERT ile anlam vektörüne çevrilip yönteme verildi; log metni saklanan ${studied.text_runs} deneyde ölçüldü. Ensemble: aynı veri türünde SVM, Random Forest, XGBoost ve LSTM puanlarının ortalaması.`} />
      {excluded.length > 0 && (
        <details className="more">
          <summary>Hesaba katılmayan {excluded.length} deney ve nedeni <span className="faint">· deneye tıkla, sonucu açılır</span></summary>
          <div className="table-wrap"><table className="table"><thead><tr><th>Deney</th><th>Neden</th></tr></thead>
            <tbody>{excluded.map((item) => <tr key={item.id}><td><button type="button" className="link-btn" onClick={() => go(`sonuc/${item.id}`)}>{runLabel(item, true)} · {formatDate(item.started_at)}</button></td><td>{item.reason}</td></tr>)}</tbody></table></div>
        </details>
      )}
    </Card>
  );
}

/** Same experiments for every data type: the runs with stored log text, so metric, log and trace are compared fairly. */
function SourceCompare() {
  const studied = useSourceModels().data;
  if (!studied?.available) return <LoadingCard lines={3} />;
  return (
    <Card title="Aynı deneylerde veri türleri" icon="bars"
      headExtra={<span className="faint">log metni saklanan {studied.text_runs} deney · her yöntem ve veri türü aynı deneylerde</span>}>
      <MethodSummary cells={studied.text_subset}
        text={`Model raporu tüm ${studied.runs} deneyi kullanır; log metni yalnız ${studied.text_runs} deneyde saklandığı için veri türlerini adil kıyaslamak üzere burada her yöntem ve veri türü yalnız bu ${studied.text_runs} deneyde ölçüldü.`} />
    </Card>
  );
}

/** Pool the per-source models' per-experiment counts over the experiments of one scenario. */
function poolRuns(perRun, ids, model) {
  const sum = { tp: 0, fp: 0, fn: 0, tn: 0, root: 0, hits: 0 };
  let seen = false;
  for (const id of ids || []) {
    const r = perRun?.[id]?.[model];
    if (!r || !r.windows) continue;
    seen = true;
    for (const k of ["tp", "fp", "fn", "tn"]) sum[k] += r[k];
    sum.root += r.root_minutes || 0;
    sum.hits += r.top1_hits || 0;
  }
  if (!seen) return null;
  const ratio = (a, b) => (b ? a / b : null);
  return { recall: ratio(sum.tp, sum.tp + sum.fn), f1: ratio(2 * sum.tp, 2 * sum.tp + sum.fp + sum.fn),
    false_alarm_rate: ratio(sum.fp, sum.fp + sum.tn), top1: ratio(sum.hits, sum.root) };
}

function ScenarioCard({ report, go }) {
  const [metric, setMetric] = useState("recall");
  const [source, setSource] = useState("all");
  const studied = useSourceModels().data;
  const modelCols = methodKeys.map((m) => ({ key: modelKey(m, source), label: methodTitles[m] }));
  const { openModal } = useModal();
  const invert = metric === "false_alarm_rate";
  const order = ["payment", "cart", "ad", "shipping", "normal"];
  const groupOf = (c) => { const i = order.indexOf(c.split(" / ")[0]); return i < 0 ? order.length : i; };
  const conditions = Object.entries(report.conditions).sort((a, b) => groupOf(a[0]) - groupOf(b[0]) || conditionRank(a[0]) - conditionRank(b[0]) || a[0].localeCompare(b[0]));
  return (
    <Card delay={2}>
      <div className="row">
        <Segmented label="Ölçüt" value={metric} onChange={setMetric} options={metricOptions} />
        <Segmented label="Veri türü" value={source} onChange={setSource} options={sourceKeys.map((key) => ({ value: key, label: sourceTitles[key] }))} />
      </div>
      <HeatGrid label="Senaryo ve modele göre sonuç" rowHead="Senaryo" labelWidth="250px"
        cols={[...modelCols, { key: "runs", label: "Tekrar" }]}
        rows={conditions.map(([cond, cohorts]) => ({ key: cond, label: conditionTitle(cond, true), cohorts, service: cond.split(" / ")[0] }))}
        onCell={(row) => openModal({ title: conditionTitle(row.key), icon: "grid", content: <ScenarioModal condition={row.key} go={go} />, wide: true })}
        cell={(row, col) => {
          const group = row.cohorts.including_one_class_svm;
          if (col.key === "runs") return { tone: "empty", text: `${group.runs} kez`, title: `${row.label}: ${group.runs} tekrar` };
          const normal = row.service === "normal";
          const cellData = poolRuns(studied?.per_run, group.run_ids, col.key);
          const value = normal && metric !== "false_alarm_rate" ? null : cellData?.[metric] ?? null;
          const t = toneOf(value, invert);
          return { tone: value == null ? "empty" : t, icon: value == null ? null : toneIcon[t], text: value == null ? "—" : percentRound(value),
            title: `${row.label} · ${col.label}: ${value == null ? (normal ? "arıza yok; yalnız yanlış alarm ölçülür" : "hesaplanamadı") : percent(value)}` };
        }} />
      <p className="faint">Renk: {invert ? "yeşil %10 ve altı · sarı %10–50 · kırmızı %50 üstü (yanlış alarmda düşük iyi)" : "yeşil %90 ve üstü · sarı %50–90 · kırmızı %50 altı"}. Yöntemler arıza deneylerinde ölçüldü (normal çalışma deneyleri model çalışmasında yok); log verisi yalnız log metni saklanan deneylerde. Bir hücreye tıkla: o senaryonun kaç dakikada fark edildiği ve deneyleri açılır.</p>
    </Card>
  );
}

function ScenarioModal({ condition, go }) {
  const { completedCount, runs } = useStudy();
  const { closeModal } = useModal();
  const report = useReport(completedCount || null);
  const group = report.data?.conditions?.[condition]?.including_one_class_svm;
  if (!group) return <p className="muted">Yükleniyor…</p>;
  const normal = condition.startsWith("normal /");
  const list = (runs || []).filter((r) => group.run_ids?.includes(r.id));
  return (
    <>
      <Points items={[
        normal ? `${group.runs} kez tekrarlandı · ${group.common_control_windows} normal dakika ölçüldü.`
          : `${group.runs} kez tekrarlandı · ${group.common_fault_windows} arıza dakikası ve ${group.common_control_windows} normal dakika ölçüldü.`,
      ]} />
      {list.length > 0 && (
        <>
          <h3 className="modal-sub">Bu senaryonun deneyleri</h3>
          <ul className="run-list">
            {list.map((run) => (
              <li key={run.id}><button type="button" className="run-list__item" onClick={() => closeModal(() => go(`sonuc/${run.id}`))}>
                <ServiceBadge service={run.service} size={30} /><span className="grow"><strong>{formatDate(run.started_at)}</strong></span>
                <Chip tone="good">Sonucu aç</Chip></button></li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
