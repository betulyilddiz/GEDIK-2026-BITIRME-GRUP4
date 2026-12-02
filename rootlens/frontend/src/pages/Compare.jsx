import { useState } from "react";
import Bars, { GroupedBars } from "../charts/Bars";
import HeatGrid from "../charts/HeatGrid";
import Ring from "../charts/Ring";
import { useReport, useSources } from "../hooks/usePooled";
import { duration, formatDate, percent, percentRound } from "../lib/format";
import { cellRates, measures, tone as toneOf, winners } from "../lib/grade";
import { aiMethods, conditionRank, conditionTitle, matrixColumns, methods, modelColors } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Button, Card, Chip, EmptyState, LoadingCard, PageHead, Points, Segmented } from "../ui";
import Icon, { toneIcon } from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { ServiceBadge } from "./parts";
import ModelReport from "./ModelReport";

const metricOptions = [
  { value: "recall", label: "Arızayı yakalama" },
  { value: "f1", label: "Denge puanı (F1)" },
  { value: "false_alarm_rate", label: "Yanlış alarm" },
  { value: "top1", label: "Doğru servis" },
];

const sectionTitles = {
  model: ["Model raporu", "Beş model, üç veri türü birlikte, tüm geçerli deneylerin toplamı."],
  senaryo: ["Senaryo sonuçları", "Her arıza türünde modellerin başarısı."],
  veri: ["Veri kaynakları", "Hangi veri türü (metrik, log, çağrı izi) arızayı yakaladı?"],
};

export default function Compare({ go, section = "model" }) {
  const { completedCount, loadingRuns } = useStudy();
  const version = completedCount || null;
  const report = useReport(version);
  const sources = useSources(version);
  const [title, text] = sectionTitles[section] || sectionTitles.model;
  const head = <PageHead title={title} text={text} />;
  if (loadingRuns || (version && (report.loading || sources.loading) && !report.data)) return <>{head}<LoadingCard lines={4} /></>;
  if (!version || report.error || !report.data) {
    return <>{head}<EmptyState icon="bars" title="Karşılaştırma için tamamlanmış deney gerekli"
      text={report.error?.message || "Deneyler bitince modeller burada yan yana gelir."}
      action={<Button variant="primary" onClick={() => go("deney")} iconRight="arrow-right">Deneye git</Button>} /></>;
  }
  return (
    <>
      {head}
      {section === "model" && <Winners data={sources.data} />}
      {section === "senaryo" && <ScenarioCard report={report.data} go={go} />}
      {section === "veri" && <Card title="Hangi veri işe yaradı?" icon="layers" delay={1} headExtra={<span className="faint">Arızalı dakikaları yakalama · {sources.data?.runs ?? "—"} deney</span>}>
        {sources.data ? (
          <GroupedBars label="Veri türü ve modele göre yakalama"
            groups={matrixColumns.map((c) => ({ key: c.key, label: c.plain }))}
            series={aiMethods.map((key) => ({ key, label: methods[key], color: modelColors[key] }))}
            value={(group, s) => sources.data.rows?.[s.key]?.[group.key]?.recall ?? cellRates(sources.data.rows?.[s.key]?.[group.key]).recall} />
        ) : <p className="muted">Veri türü karşılaştırması yok.</p>}
      </Card>}
    </>
  );
}

function Winners({ data }) {
  const cells = Object.fromEntries(aiMethods.map((k) => [k, data?.rows?.[k]?.Hepsi]));
  return (
    <Card title="Modeller" icon="bars" delay={1} headExtra={<span className="faint">{data?.runs ?? "—"} deney · üç veri türü birlikte</span>}>
      <ModelReport cells={cells} caption="Beş model aynı dakikalarda değerlendirildi." />
    </Card>
  );
}

function ScenarioCard({ report, go }) {
  const [metric, setMetric] = useState("recall");
  const { openModal } = useModal();
  const invert = metric === "false_alarm_rate";
  const conditions = Object.entries(report.conditions).sort((a, b) => conditionRank(a[0]) - conditionRank(b[0]) || a[0].localeCompare(b[0]));
  return (
    <Card title="Senaryo senaryo sonuçlar" icon="grid" delay={2}
      headExtra={<span className="grow" />}>
      <Segmented label="Ölçüt" value={metric} onChange={setMetric} options={metricOptions} />
      <HeatGrid label="Senaryo ve modele göre sonuç" rowHead="Senaryo" labelWidth="250px"
        cols={[...aiMethods.map((key) => ({ key, label: methods[key] })), { key: "runs", label: "Tekrar" }]}
        rows={conditions.map(([cond, cohorts]) => ({ key: cond, label: conditionTitle(cond, true), cohorts, service: cond.split(" / ")[0] }))}
        onCell={(row) => openModal({ title: conditionTitle(row.key), icon: "grid", content: <ScenarioModal condition={row.key} go={go} />, wide: true })}
        cell={(row, col) => {
          const group = row.cohorts.including_one_class_svm;
          if (col.key === "runs") return { tone: "empty", text: `${group.runs} kez`, title: `${row.label}: ${group.runs} tekrar` };
          const normal = row.service === "normal";
          const value = normal && metric !== "false_alarm_rate" ? null : group.methods[col.key]?.[metric] ?? null;
          const t = toneOf(value, invert);
          return { tone: value == null ? "empty" : t, icon: value == null ? null : toneIcon[t], text: value == null ? "—" : percentRound(value),
            title: `${row.label} · ${col.label}: ${value == null ? (normal ? "arıza yok; yalnız yanlış alarm ölçülür" : "hesaplanamadı") : percent(value)}` };
        }} />
      <p className="faint">{invert ? "Yanlış alarmda düşük değer iyidir. " : ""}Normal çalışmada arıza olmadığı için yalnız yanlış alarm gösterilir. Bir hücreye tıkla, o senaryonun ayrıntısı açılır.</p>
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
  const pick = (field) => aiMethods.map((key) => ({ key, label: methods[key], value: group.methods[key]?.[field] ?? null }));
  return (
    <>
      <Points items={[
        `${group.runs} kez tekrarlandı · ${group.common_windows}/${group.planned_labeled_windows} dakika her modelde ortak.`,
        !normal && `${group.common_fault_windows} arızalı, ${group.common_control_windows} normal dakika.`,
      ]} />
      {!normal && <><h3 className="modal-sub">{measures.f1.plain}</h3><Bars showTone rows={pick("f1")} label="Denge puanı (F1)" /></>}
      <h3 className="modal-sub">{measures.false_alarm_rate.plain} <small className="faint">(düşük iyi)</small></h3>
      <Bars showTone invert rows={pick("false_alarm_rate")} label="Yanlış alarm" />
      {!normal && (
        <div className="facts">
          {aiMethods.map((key) => <div className="fact" key={key}><small>{methods[key]} · ilk fark etme (medyan)</small>
            <strong className="num">{duration(group.methods[key]?.median_detection_seconds)}</strong></div>)}
        </div>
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
