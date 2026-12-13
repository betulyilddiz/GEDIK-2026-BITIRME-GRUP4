import { useState } from "react";
import Bars, { GroupedBars } from "../charts/Bars";
import HeatGrid from "../charts/HeatGrid";
import Ring from "../charts/Ring";
import { useReport, useSources } from "../hooks/usePooled";
import { duration, formatDate, percent, percentRound } from "../lib/format";
import { cellRates, measures, tone as toneOf, winners } from "../lib/grade";
import { conditionRank, conditionTitle, matrixColumns, methods, modelColors, runLabel, studyMethods, allMethods } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Button, Card, Chip, EmptyState, LinkButton, LoadingCard, PageHead, Points, Segmented } from "../ui";
import Icon, { toneIcon } from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { ServiceBadge } from "./parts";
import ModelReport from "./ModelReport";
import { SourceTable } from "./ResultsDetail";
import { links } from "../api";
import { methodRows, studyRuns, studyTextRuns } from "../data/yontemSonuclari";
import { studyRunCount } from "../data/calismaSonuclari";
import { conditionsAll as studyConditions, overallAll } from "../data/calismaTum";
import { ekDeneyler } from "../data/ekDeneyler";

const metricOptions = [
  { value: "recall", label: "Arızayı yakalama" },
  { value: "f1", label: "Denge puanı (F1)" },
  { value: "false_alarm_rate", label: "Yanlış alarm" },
  { value: "top1", label: "Doğru servis" },
];

const sectionTitles = {
  model: ["Model raporu", "Beş yöntem + hibrit · üç veri türü birlikte · tüm geçerli deneylerin toplamı"],
  senaryo: ["Senaryo sonuçları", "Her arıza türünde modellerin başarısı."],
  veri: ["Veri kaynakları", "Her model, her veri türüyle ayrı ayrı · F1, arızayı yakalama, yanlış alarm ve TP/FP/FN/TN"],
};

/** Eşik kuralı row from the analyzer, then the five methods of the model study (src/data/yontemSonuclari.js). */
const sourceMatrix = (data) => ({ rows: { ...(data?.rows?.["Eşik kuralı"] ? { "Eşik kuralı": data.rows["Eşik kuralı"] } : {}), ...methodRows, ens_hib: ekDeneyler.sourceCells } });

export default function Compare({ go, section = "model" }) {
  const { completedCount, loadingRuns } = useStudy();
  const version = completedCount || null;
  const report = useReport(version);
  const sources = useSources(version);
  const [title, text] = sectionTitles[section] || sectionTitles.model;
  const head = <PageHead title={title} text={text}
    actions={section === "model" && <><LinkButton icon="download" href={links.reportCsv()}>Tabloyu indir (CSV)</LinkButton><LinkButton icon="download" href={links.reportJson()} download>Tüm sayılar (JSON)</LinkButton></>} />;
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
      {section === "veri" && <Card><SourceTable matrix={sourceMatrix(sources.data)} />
        <p className="faint"><b>F1</b> (ana ölçüt): yakalama ile alarm doğruluğunun dengesi; yalnızca çok arıza yakalayan ama çok yanlış alarm veren bir yöntem yüksek F1 alamaz. <b>Arızayı yakaladı (duyarlılık)</b>: gerçek arıza dakikalarının yüzde kaçında alarm verildi; kök neden değil, yalnızca "arıza var mı" sorusudur. <b>Yanlış alarm</b>: normal dakikaların yüzde kaçında boşuna alarm verildi.</p>
        <p className="faint"><b>Eşik kuralı</b>: yapay zekâ olmayan basit yöntem (normal dönemden belirgin sapma = alarm); modelleri kıyaslamak için taban çizgisi. Her hücrede: yakalanan arıza, yanlış alarm ve TP · FP · FN · TN sayıları.</p>
        <p className="faint"><b>SVM, Random Forest, XGBoost, LSTM, Ensemble</b> (ve <b>Hibrit Ensemble</b>: denetimsiz puanlar her veri türü için yalnız o türün sinyallerinden üretildi): her biri her veri türüyle ayrı eğitildi; {studyRuns} geçerli deney, her deney o deneyi hiç görmemiş modelle test edildi, alarm eşiği yalnız eğitim deneylerinden seçildi. Ensemble: aynı veride dört yöntemin puan ortalaması. Yalnız log: log metni saklanan {studyTextRuns} deney (mesajlar BERT ile anlam vektörüne çevrildi). Bu yöntemler her modelin ortak ölçtüğü dakikalarda değerlendirildi, bu yüzden dakika sayıları eşik kuralından azdır.</p></Card>}
    </>
  );
}

const signedPoints = (value) => `${value >= 0 ? "+" : "−"}${Math.abs(value * 100).toFixed(1).replace(".", ",")}`;
const ciText = (range) => `[${signedPoints(range[0])}; ${signedPoints(range[1])}]`;

function Winners({ data, go }) {
  const excluded = data?.excluded_runs || [];
  const c = overallAll[studyMethods[0]];
  return (
    <Card>
      <ModelReport cells={overallAll} keys={allMethods}
        caption={`${studyRunCount} geçerli arıza deneyi · ${c.tp + c.fn} arıza dakikası + ${c.fp + c.tn} normal dakika (her yöntem aynı dakikalarda ölçüldü).`} />
      <p className="faint">Her deney, o deneyi hiç görmemiş modellerle test edildi; alarm eşiği yalnız eğitim deneylerinden seçildi. Ensemble: dört yöntemin puan ortalaması. <b>Hibrit Ensemble</b>: etiket kullanmayan dört denetimsiz yöntemin (OneClassSVM, LOF, Autoencoder, KNN) puanı Random Forest ve XGBoost'a ek özellik olarak verildi; düz Ensemble'a göre F1 farkı {signedPoints(ekDeneyler.hybridVsEnsemble.f1.mean)} puan, %95 aralık {ciText(ekDeneyler.hybridVsEnsemble.f1.ci)}: aralık sıfırı içerdiği için kesin bir üstünlük değil, olumlu bir eğilimdir.</p>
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

function ScenarioCard({ report, go }) {
  const [metric, setMetric] = useState("recall");
  const { openModal } = useModal();
  const invert = metric === "false_alarm_rate";
  const order = ["payment", "cart", "ad", "shipping", "normal"];
  const groupOf = (c) => { const i = order.indexOf(c.split(" / ")[0]); return i < 0 ? order.length : i; };
  const conditions = Object.entries(studyConditions).sort((a, b) => groupOf(a[0]) - groupOf(b[0]) || conditionRank(a[0]) - conditionRank(b[0]) || a[0].localeCompare(b[0]));
  return (
    <Card delay={2}>
      <Segmented label="Ölçüt" value={metric} onChange={setMetric} options={metricOptions} />
      <HeatGrid label="Senaryo ve modele göre sonuç" rowHead="Senaryo" labelWidth="250px"
        cols={[...allMethods.map((key) => ({ key, label: methods[key] })), { key: "runs", label: "Tekrar" }]}
        rows={conditions.map(([cond, cohorts]) => ({ key: cond, label: conditionTitle(cond, true), cohorts, service: cond.split(" / ")[0] }))}
        onCell={(row) => openModal({ title: conditionTitle(row.key), icon: "grid", content: <ScenarioModal condition={row.key} go={go} />, wide: true })}
        cell={(row, col) => {
          const group = row.cohorts;
          if (col.key === "runs") return { tone: "empty", text: `${group.runs} kez`, title: `${row.label}: ${group.runs} tekrar` };
          const normal = row.service === "normal";
          const value = normal ? null : group.methods[col.key]?.[metric] ?? null;
          const t = toneOf(value, invert);
          return { tone: value == null ? "empty" : t, icon: value == null ? null : toneIcon[t], text: value == null ? "—" : percentRound(value),
            title: `${row.label} · ${col.label}: ${value == null ? (normal ? "arıza yok; bu yöntemler arızalı deneylerle eğitilip test edildi" : "hesaplanamadı") : percent(value)}` };
        }} />
      <p className="faint">Renk: {invert ? "yeşil %10 ve altı · sarı %10–50 · kırmızı %50 üstü (yanlış alarmda düşük iyi)" : "yeşil %90 ve üstü · sarı %50–90 · kırmızı %50 altı"}. Normal çalışma deneylerinde arıza olmadığı için bu yöntemlerle ölçülmedi. Hibrit Ensemble'ın doğru servisi bulma (Top-1) oranı ölçülmedi, bu yüzden "—" görünür. Bir hücreye tıkla: o senaryonun kaç dakikada fark edildiği ve deneyleri açılır.</p>
    </Card>
  );
}

function ScenarioModal({ condition, go }) {
  const { runs } = useStudy();
  const { closeModal } = useModal();
  const group = studyConditions[condition];
  if (!group) return <p className="muted">Bu senaryo için sonuç yok.</p>;
  const normal = condition.startsWith("normal /");
  const list = (runs || []).filter((r) => group.run_ids?.includes(r.id));
  return (
    <>
      <Points items={[
        normal ? `${group.runs} kez tekrarlandı · arıza olmadığı için bu yöntemlerle ölçülmedi.`
          : `${group.runs} kez tekrarlandı · ${group.common_fault_windows} arıza dakikası ve ${group.common_control_windows} normal dakika ölçüldü.`,
      ]} />
      {!normal && (
        <>
        <h3 className="modal-sub">Arızayı ilk fark etme süresi <small className="faint">(arıza açıldıktan sonra, deneylerin ortancası)</small></h3>
        <div className="facts">
          {allMethods.map((key) => <div className="fact" key={key}><small>{methods[key]}</small>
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
