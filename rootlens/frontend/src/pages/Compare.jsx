import { useState } from "react";
import Bars, { GroupedBars } from "../charts/Bars";
import HeatGrid from "../charts/HeatGrid";
import Ring from "../charts/Ring";
import { useReport, useSourceModels, useSources } from "../hooks/usePooled";
import { duration, formatDate, percent, percentRound } from "../lib/format";
import { cellRates, measures, tone as toneOf, winners } from "../lib/grade";
import { aiMethods, conditionRank, conditionTitle, matrixColumns, methods, modelColors, runLabel } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Button, Card, Chip, EmptyState, LinkButton, LoadingCard, PageHead, Points, Segmented } from "../ui";
import Icon, { toneIcon } from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { ServiceBadge } from "./parts";
import ModelReport from "./ModelReport";
import { SourceTable } from "./ResultsDetail";
import { links } from "../api";

const metricOptions = [
  { value: "recall", label: "Arızayı yakalama" },
  { value: "f1", label: "Denge puanı (F1)" },
  { value: "false_alarm_rate", label: "Yanlış alarm" },
  { value: "top1", label: "Doğru servis" },
];

const sectionTitles = {
  model: ["Model raporu", "Veri türüne göre modeller, hibrit ve ensemble · ekstra modeller · tüm geçerli deneylerin toplamı"],
  senaryo: ["Senaryo sonuçları", "Her arıza türünde modellerin başarısı."],
  veri: ["Veri kaynakları", "Her model, her veri türüyle ayrı ayrı · yakalama, yanlış alarm ve TP/FP/FN/TN"],
};

export default function Compare({ go, section = "model" }) {
  const { completedCount, loadingRuns } = useStudy();
  const version = completedCount || null;
  const report = useReport(version);
  const sources = useSources(version);
  const [title, text] = sectionTitles[section] || sectionTitles.model;
  const head = <PageHead title={title} text={text}
    actions={section === "model" && <><LinkButton icon="download" href={links.reportCsv()}>Tabloyu indir (CSV)</LinkButton><LinkButton icon="download" href={links.reportJson()} download>Ekstra modeller (JSON)</LinkButton><LinkButton icon="download" href={links.sourceModelsJson()} download>Veri türüne göre modeller (JSON)</LinkButton></>} />;
  if (loadingRuns || (version && (report.loading || sources.loading) && !report.data)) return <>{head}<LoadingCard lines={4} /></>;
  if (!version || report.error || !report.data) {
    return <>{head}<EmptyState icon="bars" title="Karşılaştırma için tamamlanmış deney gerekli"
      text={report.error?.message || "Deneyler bitince modeller burada yan yana gelir."}
      action={<Button variant="primary" onClick={() => go("deney")} iconRight="arrow-right">Deneye git</Button>} /></>;
  }
  return (
    <>
      {head}
      {section === "model" && <Winners data={sources.data} report={report.data} go={go} />}
      {section === "senaryo" && <ScenarioCard report={report.data} go={go} />}
      {section === "veri" && <Card><SourceTable matrix={sources.data} />
        <p className="faint"><b>Eşik kuralı</b>: yapay zekâ olmayan basit yöntem (normal dönemden belirgin sapma = alarm); modelleri kıyaslamak için taban çizgisi. Her hücrede: yakalanan arıza, yanlış alarm ve TP · FP · FN · TN sayıları.</p></Card>}
    </>
  );
}

const groupTitles = {
  Metrik: "Metrik modelleri · sayısal veri",
  Log: "Log modelleri · metin (log metni saklanan deneylerde)",
  Trace: "Trace modeli · çağrı grafiği",
  "Üçü birlikte": "Hibrit ve ensemble · metrik + log + trace birlikte",
};

function Winners({ data, report, go }) {
  const sourceModels = useSourceModels().data;
  const cells = Object.fromEntries(aiMethods.map((k) => [k, data?.rows?.[k]?.Hepsi]));
  const extraTop1 = Object.fromEntries(aiMethods.map((k) => [k, report?.comparisons?.all?.including_one_class_svm?.methods?.[k]?.top1]));
  const excluded = data?.excluded_runs || [];
  const minutes = (() => { const c = cells[aiMethods[0]]; return c ? ` · ${c.tp + c.fn} arıza dakikası + ${c.fp + c.tn} normal dakika` : ""; })();
  const items = sourceModels?.available ? Object.entries(sourceModels.models).map(([key, m]) => ({ key, label: m.title, note: m.description, group: groupTitles[m.group] || m.group })) : [];
  return (
    <>
      {items.length > 0 && (
        <Card title="Veri türüne göre modeller" icon="brain"
          headExtra={<span className="faint">arıza örneklerinden öğrenen (denetimli) modeller</span>}>
          <ModelReport cells={sourceModels.pooled} items={items} top1={Object.fromEntries(items.map((i) => [i.key, sourceModels.pooled[i.key]?.top1]))}
            caption={`${sourceModels.runs} geçerli deney. Her deney, o deneyi hiç görmemiş modelle test edildi (bir deneyi dışarıda bırakma). Metrik modelleri, hibrit ve ensemble ekstra modellerle aynı dakikalarda; trace modeli trace verisi olan dakikalarda; log modelleri log metni saklanan ${sourceModels.text_runs} deneyde ölçüldü (her yüzdenin altında dakika sayısı yazar).`} />
        </Card>
      )}
      <Card title={items.length ? "Ekstra modeller" : undefined} icon={items.length ? "brain" : undefined}
        headExtra={items.length ? <span className="faint">yalnız normal dakikalardan öğrenen modeller · üç veri birlikte</span> : undefined}>
        <ModelReport cells={cells} top1={extraTop1}
          caption={`${data?.runs ?? "—"} geçerli deney${minutes} (her model aynı dakikalarda ölçüldü).`} />
        {excluded.length > 0 && (
          <details className="more">
            <summary>Hesaba katılmayan {excluded.length} deney ve nedeni <span className="faint">· deneye tıkla, sonucu açılır</span></summary>
            <div className="table-wrap"><table className="table"><thead><tr><th>Deney</th><th>Neden</th></tr></thead>
              <tbody>{excluded.map((item) => <tr key={item.id}><td><button type="button" className="link-btn" onClick={() => go(`sonuc/${item.id}`)}>{runLabel(item, true)} · {formatDate(item.started_at)}</button></td><td>{item.reason}</td></tr>)}</tbody></table></div>
          </details>
        )}
      </Card>
    </>
  );
}

const shortTitles = { metric_svm: "SVM", metric_rf: "RF", metric_xgb: "XGBoost", metric_lstm: "LSTM", log_bert: "BERT", log_roberta: "RoBERTa", trace_graph: "Trace", hybrid: "Hibrit", ensemble: "Ensemble" };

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
  const studied = useSourceModels().data;
  const [family, setFamily] = useState("source");
  const useSource = family === "source" && studied?.available;
  const modelCols = useSource ? Object.keys(studied.models).map((key) => ({ key, label: shortTitles[key] || studied.models[key].title }))
    : aiMethods.map((key) => ({ key, label: methods[key] }));
  const { openModal } = useModal();
  const invert = metric === "false_alarm_rate";
  const order = ["payment", "cart", "ad", "shipping", "normal"];
  const groupOf = (c) => { const i = order.indexOf(c.split(" / ")[0]); return i < 0 ? order.length : i; };
  const conditions = Object.entries(report.conditions).sort((a, b) => groupOf(a[0]) - groupOf(b[0]) || conditionRank(a[0]) - conditionRank(b[0]) || a[0].localeCompare(b[0]));
  return (
    <Card delay={2}>
      {studied?.available && <Segmented label="Modeller" value={family} onChange={setFamily}
        options={[{ value: "source", label: "Veri türüne göre modeller" }, { value: "extra", label: "Ekstra modeller" }]} />}
      <Segmented label="Ölçüt" value={metric} onChange={setMetric} options={metricOptions} />
      <HeatGrid label="Senaryo ve modele göre sonuç" rowHead="Senaryo" labelWidth="250px"
        cols={[...modelCols, { key: "runs", label: "Tekrar" }]}
        rows={conditions.map(([cond, cohorts]) => ({ key: cond, label: conditionTitle(cond, true), cohorts, service: cond.split(" / ")[0] }))}
        onCell={(row) => openModal({ title: conditionTitle(row.key), icon: "grid", content: <ScenarioModal condition={row.key} go={go} />, wide: true })}
        cell={(row, col) => {
          const group = row.cohorts.including_one_class_svm;
          if (col.key === "runs") return { tone: "empty", text: `${group.runs} kez`, title: `${row.label}: ${group.runs} tekrar` };
          const normal = row.service === "normal";
          const cellData = useSource ? poolRuns(studied.per_run, group.run_ids, col.key) : group.methods[col.key];
          const value = normal && metric !== "false_alarm_rate" ? null : cellData?.[metric] ?? null;
          const t = toneOf(value, invert);
          return { tone: value == null ? "empty" : t, icon: value == null ? null : toneIcon[t], text: value == null ? "—" : percentRound(value),
            title: `${row.label} · ${col.label}: ${value == null ? (normal ? "arıza yok; yalnız yanlış alarm ölçülür" : "hesaplanamadı") : percent(value)}` };
        }} />
      <p className="faint">Renk: {invert ? "yeşil %10 ve altı · sarı %10–50 · kırmızı %50 üstü (yanlış alarmda düşük iyi)" : "yeşil %90 ve üstü · sarı %50–90 · kırmızı %50 altı"}. Normal çalışmada arıza olmadığı için yalnız yanlış alarm gösterilir{useSource ? "; veri türüne göre modeller normal çalışma deneylerinde ölçülmedi, log modelleri yalnız log metni olan deneylerde" : ""}. Bir hücreye tıkla: o senaryonun kaç dakikada fark edildiği ve deneyleri açılır.</p>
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
      {!normal && (
        <>
        <h3 className="modal-sub">Arızayı ilk fark etme süresi <small className="faint">(arıza açıldıktan sonra, deneylerin ortancası)</small></h3>
        <div className="facts">
          {aiMethods.map((key) => <div className="fact" key={key}><small>{methods[key]}</small>
            <strong className="num">{duration(group.methods[key]?.median_detection_seconds)}</strong></div>)}
        </div>
        </>
      )}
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
