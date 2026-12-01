import { useState } from "react";
import { useReport, useSources } from "../hooks/usePooled";
import { duration, integer, number, percent, formatDate } from "../lib/format";
import { PRIMARY_MODEL, conditionRank, conditionTitle, matrixColumns, methods, runLabel } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { useModal } from "../ui/Modal";
import { Pct } from "./Compare";
import { BestModelDetail, CombinedDetail, RootCauseDetail, RunsUsedDetail } from "./details";

const dataName = (column) => (column.key === "Hepsi" ? "Üçü birlikte" : column.plain);
const div = (a, b) => (b ? a / b : null);

// Every success number: its name, how it is counted, and which counts it uses.
const measures = [
  { key: "precision", name: "Alarmın haklı çıkma oranı (Precision)", sentence: "Alarm verdiğinde ne kadar haklı?", formula: (c) => ["TP / (TP + FP)", `${c.tp} / (${c.tp} + ${c.fp})`], value: (c) => div(c.tp, c.tp + c.fp) },
  { key: "recall", name: "Yakalama oranı (Recall)", sentence: "Gerçek arızaların ne kadarını yakaladı?", formula: (c) => ["TP / (TP + FN)", `${c.tp} / (${c.tp} + ${c.fn})`], value: (c) => div(c.tp, c.tp + c.fn) },
  { key: "f1", name: "Denge puanı (F1)", sentence: "Precision ve Recall'un dengesi. Genel doğruluk değildir.", formula: (c) => ["2·TP / (2·TP + FP + FN)", `2·${c.tp} / (2·${c.tp} + ${c.fp} + ${c.fn})`], value: (c) => div(2 * c.tp, 2 * c.tp + c.fp + c.fn) },
  { key: "false_alarm", name: "Boşuna alarm oranı", sentence: "Arıza yokken ne kadar sık alarm verdi?", formula: (c) => ["FP / (FP + TN)", `${c.fp} / (${c.fp} + ${c.tn})`], value: (c) => div(c.fp, c.fp + c.tn), invert: true },
  { key: "accuracy", name: "Genel doğru karar oranı (Accuracy)", sentence: "Tüm dakikaların ne kadarında doğru karar verdi?", formula: (c) => ["(TP + TN) / (TP + TN + FP + FN)", `(${c.tp} + ${c.tn}) / ${c.tp + c.tn + c.fp + c.fn}`], value: (c) => div(c.tp + c.tn, c.tp + c.tn + c.fp + c.fn) },
];

const caughtWord = (v) => (v == null ? "" : v >= 0.75 ? "İyi" : v >= 0.5 ? "Orta" : "Zayıf");
const falseWord = (v) => (v == null ? "" : v <= 0.1 ? "Az" : v <= 0.2 ? "Orta" : "Çok");
const cells = (run, model, column) => run.rows?.[model]?.[column];

/** Popup: the formula, the real counts and the experiments those counts came from. */
function MeasureDetail({ measure, model, column, total, byRun, excluded, go, close }) {
  const rows = byRun.map((run) => ({ run, cell: cells(run, model, column) })).filter((item) => item.cell);
  return (
    <div className="measure-detail">
      <p>{measure.sentence}</p>
      <dl className="kv">
        <dt>Formül</dt><dd className="num">{measure.formula(total)[0]}</dd>
        <dt>Gerçek sayılarla</dt><dd className="num">{measure.formula(total)[1]} = <b>{percent(measure.value(total))}</b></dd>
        <dt>Model · veri</dt><dd>{methods[model] || model} · {column === "Hepsi" ? "Üçü birlikte" : column}</dd>
      </dl>
      <p className="faint">TP: arıza varken alarm · FN: arıza varken sessiz · FP: arıza yokken alarm · TN: arıza yokken sessiz</p>
      <div className="table-wrap"><table className="table compare">
        <thead><tr><th>Deney</th><th className="num">TP</th><th className="num">FN</th><th className="num">FP</th><th className="num">TN</th><th className="num">{measure.name}</th></tr></thead>
        <tbody>{rows.map(({ run, cell }) => (
          <tr key={run.id}>
            <th scope="row"><button type="button" className="link-btn" onClick={() => close(() => go(`analiz/${run.id}`))}>{run.service} {run.fault_variant || ""}</button><small className="faint"> {formatDate(run.started_at)}</small></th>
            <td className="num">{cell.tp}</td><td className="num">{cell.fn}</td><td className="num">{cell.fp}</td><td className="num">{cell.tn}</td>
            <td className="num">{percent(measure.value(cell))}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {excluded.length > 0 && (
        <>
          <h3 className="sub-title">Hesaba katılmayan deneyler</h3>
          <ul className="plain-list">{excluded.map((item) => <li key={item.id}><b>{runLabel(item, true)}</b> · {formatDate(item.started_at)}: {item.reason}</li>)}</ul>
        </>
      )}
    </div>
  );
}

/** How well the model does and exactly how each number is counted. */
export default function Basari({ go }) {
  const { completedCount } = useStudy();
  const { openModal, closeModal } = useModal();
  const [tab, setTab] = useState("ozet");
  const version = completedCount || null;
  const sources = useSources(version);
  const report = useReport(version);
  const head = (
    <header className="page-head-plain">
      <h1 className="page-title">Başarı Karşılaştırması</h1>
    </header>
  );
  const row = sources.data?.rows?.[PRIMARY_MODEL];
  if (!row) return <>{head}<p className="faint">{sources.loading ? "Yükleniyor…" : "Önce deney çalıştır."}</p></>;
  const all = row.Hepsi;
  const byRun = sources.data.by_run || [];
  const open = (measure, column, model = PRIMARY_MODEL) => openModal({
    title: `${measure.name} · ${methods[model] || model} · ${column === "Hepsi" ? "üçü birlikte" : column}`, icon: "bars", wide: true,
    content: <MeasureDetail measure={measure} model={model} column={column} total={sources.data.rows[model][column]} byRun={byRun} excluded={sources.data.excluded_runs || []} go={go} close={closeModal} />,
  });
  const conditions = Object.entries(report.data?.conditions || {})
    .filter(([cond]) => !cond.startsWith("normal /"))
    .sort((a, b) => conditionRank(a[0]) - conditionRank(b[0]) || a[0].localeCompare(b[0]));

  const modelKeys = ["Eşik kuralı", "OneClassSVM", "LocalOutlierFactor", "Autoencoder"];
  const aiKeys = modelKeys.filter((key) => key !== "Eşik kuralı" && sources.data.rows[key]?.Hepsi);
  const best = aiKeys.reduce((top, key) => ((measures[2].value(sources.data.rows[key].Hepsi) ?? 0) > (measures[2].value(sources.data.rows[top].Hepsi) ?? 0) ? key : top), aiKeys[0] || PRIMARY_MODEL);
  const bestRow = sources.data.rows[best]?.Hepsi || all;
  const PRIMARY_ROW = row.Hepsi;
  const thresholdRow = sources.data.rows["Eşik kuralı"]?.Hepsi;
  const rootStats = report.data?.comparisons?.all?.including_one_class_svm;
  const rootOf = (key) => rootStats?.methods?.[key];
  const rootBest = rootOf(best);
  const rootCount = rootStats?.common_root_windows;
  const singles = ["Prometheus", "OpenSearch", "Jaeger"].map((src) => ({ src, f1: measures[2].value(sources.data.rows[best]?.[src === "Prometheus" ? "Metrik" : src === "OpenSearch" ? "Log" : "Trace"]) }))
    .filter((item) => item.f1 != null);
  const bestSingle = singles.reduce((top, item) => (!top || item.f1 > top.f1 ? item : top), null);
  const gain = bestSingle ? { single: bestSingle.f1, fused: measures[2].value(bestRow), better: measures[2].value(bestRow) > bestSingle.f1, name: { Prometheus: "metrik", OpenSearch: "log", Jaeger: "çağrı izi" }[bestSingle.src] } : null;

  const SourceTable = ({ list, counts }) => (
    <div className="table-wrap"><table className="table compare">
      <thead><tr><th>Veri</th>{list.map((m) => <th key={m.key}>{counts ? m.name : m.name.replace(/ \(.*\)/, "")}</th>)}</tr></thead>
      <tbody>{matrixColumns.map((column) => {
        const c = row[column.key];
        const best = matrixColumns.reduce((top, item) => ((measures[2].value(row[item.key]) ?? 0) > (measures[2].value(row[top.key]) ?? 0) ? item : top), matrixColumns[0]);
        return (
          <tr key={column.key}>
            <th scope="row">{dataName(column)}{best.key === column.key && <small className="best-mark">en dengeli</small>}</th>
            {list.map((m) => (
              <td key={m.key}>
                <button type="button" className="cell-btn" onClick={() => open(m, column.key)}>
                  <Pct value={m.value(c)} best={column.key === "Hepsi" && !m.invert} invert={m.invert} />
                  {counts && <small className="num cell-count">{m.formula(c)[1].replace(/[()]/g, "")}</small>}
                </button>
              </td>
            ))}
          </tr>
        );
      })}</tbody>
    </table></div>
  );

  const tabs = [["ozet", "Özet"], ["model", "Modeller"], ["veri", "Veri kaynakları"], ["ariza", "Arıza türleri"]];
  const nExcluded = (sources.data.excluded_runs || []).length;
  const answer = (label, value, count, onClick, tone) => (
    <div className="card-stat">
      <span className="label">{label}</span>
      <strong className={"num " + (tone || "")}>{value}</strong>
      <small className="num">{count}</small>
      <button type="button" className="btn btn--sm" onClick={onClick}>Hesabı göster</button>
    </div>
  );

  return (
    <>
      {head}
      <nav className="lab-tabs" role="tablist" aria-label="Başarı bölümleri">
        {tabs.filter(([key]) => key !== "ariza" || conditions.length > 0).map(([key, label]) => (
          <button type="button" role="tab" key={key} aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>
        ))}
      </nav>

      {tab === "ozet" && (
        <>
          <p className="faint">{methods[best]} · {integer(sources.data.runs)} deney{nExcluded ? `, ${nExcluded} deney dışarıda` : ""} · metrik, log ve çağrı izi birlikte.</p>
          <section className="cards4" aria-label="Özet">
            {answer("Arızayı yakalama", percent(measures[1].value(bestRow)), `${bestRow.tp} / ${bestRow.tp + bestRow.fn} arıza dakikası`, () => open(measures[1], "Hepsi", best))}
            {answer("Yanlış alarm", percent(measures[3].value(bestRow)), `${bestRow.fp} / ${bestRow.fp + bestRow.tn} sağlıklı dakika`, () => open(measures[3], "Hepsi", best))}
            {rootBest && rootBest.top1 != null && answer("Doğru kaynağı ilk sırada bulma", percent(rootBest.top1), `${Math.round(rootBest.top1 * rootCount)} / ${rootCount} arıza dakikası`,
              () => openModal({ title: "Doğru kaynağı bulma (Top-1 ve Top-3)", icon: "target", side: true, content: <RootCauseDetail stats={rootStats} models={["Autoencoder", "OneClassSVM", "LocalOutlierFactor"]} /> }))}
          </section>
          <div className="row-actions">
            <button type="button" className="btn btn--sm" onClick={() => setTab("model")}>Modelleri karşılaştır</button>
            <button type="button" className="btn btn--sm" onClick={() => setTab("veri")}>Veri kaynaklarını karşılaştır</button>
          </div>
        </>
      )}

      {tab === "model" && (
        <>
          <p className="plain-sentence">En başarılı yapay zekâ modeli: <b>{methods[best]}</b>. Ölçüt: en yüksek denge puanı (F1) = {percent(measures[2].value(bestRow))}.
            {thresholdRow && measures[2].value(thresholdRow) >= measures[2].value(bestRow) && <> Yapay zekâsız eşik kuralı da aynı düzeyde: {percent(measures[2].value(thresholdRow))}.</>}
            {" "}<button type="button" className="link-btn" onClick={() => openModal({ title: "En başarılı model nasıl seçildi?", icon: "bars", side: true, content: <BestModelDetail rows={sources.data.rows} best={best} thresholdKey="Eşik kuralı" /> })}>Seçim hesabını göster</button></p>
      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Model karşılaştırması</h2></header>
        <div className="table-wrap"><table className="table compare">
          <thead><tr><th>Model</th><th>Arızayı yakalama</th><th>Boşuna alarm</th><th>Kök neden ilk tahmin</th><th>Kök neden ilk 3</th></tr></thead>
          <tbody>{modelKeys.map((key) => {
            const r = sources.data.rows[key]?.Hepsi;
            if (!r) return null;
            const root = rootOf(key);
            return (
              <tr key={key}>
                <th scope="row">{key === "Eşik kuralı" ? "Eşik kuralı (yapay zekâsız)" : key === "Autoencoder" ? "Autoencoder (yapay sinir ağı)" : key === "OneClassSVM" ? "One-Class SVM (normal sınırını öğrenir)" : key === "LocalOutlierFactor" ? "LOF (komşu yoğunluğuna bakar)" : methods[key] || key}{key === best && <small className="best-mark">en başarılı</small>}</th>
                <td><button type="button" className="cell-btn" onClick={() => open(measures[1], "Hepsi", key)}><Pct value={measures[1].value(r)} best={key === best} /></button></td>
                <td><button type="button" className="cell-btn" onClick={() => open(measures[3], "Hepsi", key)}><Pct value={measures[3].value(r)} invert /></button></td>
                <td>{root && root.top1 != null ? <Pct value={root.top1} best={key === best} /> : <span className="faint">—</span>}</td>
                <td>{root && root.top3 != null ? <Pct value={root.top3} /> : <span className="faint">—</span>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </section>

        </>
      )}

      {tab === "veri" && (
      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Veri kaynağı karşılaştırması <small className="faint">({methods[PRIMARY_MODEL]})</small></h2></header>
        <SourceTable list={[measures[1], measures[3]]} />
        <details className="fold">
          <summary>Tüm ölçüler</summary>
          <SourceTable list={measures} counts />
        </details>
      </section>
      )}

      {tab === "ariza" && conditions.length > 0 && (
        <section className="panel-plain">
          <header className="panel-plain__head"><h2>Arıza türüne göre kök neden bulma</h2></header>
          <div className="table-wrap"><table className="table compare">
            <thead><tr><th>Arıza</th><th>İlk tahmin doğru</th><th>İlk 3 tahminde doğru</th><th className="num">Bulma süresi</th></tr></thead>
            <tbody>{conditions.map(([cond, cohorts]) => {
              const m = cohorts.including_one_class_svm.methods[PRIMARY_MODEL] || {};
              return (
                <tr key={cond}>
                  <th scope="row">{conditionTitle(cond, true)}</th>
                  <td><Pct value={m.top1} /></td>
                  <td><Pct value={m.top3} /></td>
                  <td className="num">{duration(m.median_detection_seconds)}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        </section>
      )}
    </>
  );
}
