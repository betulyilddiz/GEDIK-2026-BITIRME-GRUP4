import { useReport, useSources } from "../hooks/usePooled";
import { duration, integer, percent, formatDate } from "../lib/format";
import { PRIMARY_MODEL, conditionRank, conditionTitle, matrixColumns, methods } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { useModal } from "../ui/Modal";
import { Pct } from "./Compare";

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

const caughtWord = (v) => (v == null ? "" : v >= 0.75 ? "İyi: arızaların çoğunu yakaladı" : v >= 0.5 ? "Orta: yarıdan fazlasını yakaladı" : "Zayıf: yarısından azını yakaladı");
const falseWord = (v) => (v == null ? "" : v <= 0.1 ? "Düşük: çok az boşuna alarm" : v <= 0.2 ? "Orta: arada boşuna alarm veriyor" : "Yüksek: sık boşuna alarm veriyor");
const cells = (run, model, column) => run.rows?.[model]?.[column];

/** Popup: the formula, the real counts and the experiments those counts came from. */
function MeasureDetail({ measure, model, column, total, byRun, go, close }) {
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
    </div>
  );
}

/** How well the model does and exactly how each number is counted. */
export default function Basari({ go }) {
  const { completedCount } = useStudy();
  const { openModal, closeModal } = useModal();
  const version = completedCount || null;
  const sources = useSources(version);
  const report = useReport(version);
  const head = (
    <header className="page-head-plain">
      <h1 className="page-title">Başarı ve Karşılaştırma</h1>
      <div className="page-head-plain__right"><span className="chip-lite" title="Normal düzeni öğrenen, bozulunca fark eden yapay zeka">{methods[PRIMARY_MODEL]}</span>
        <button type="button" className="link-btn" onClick={() => go("karsilastirma")}>Diğer modellerle karşılaştır →</button></div>
    </header>
  );
  const row = sources.data?.rows?.[PRIMARY_MODEL];
  if (!row) return <>{head}<p className="faint">{sources.loading ? "Yükleniyor…" : "Önce deney çalıştır."}</p></>;
  const all = row.Hepsi;
  const byRun = sources.data.by_run || [];
  const open = (measure, column) => openModal({
    title: `${measure.name} · ${column === "Hepsi" ? "üçü birlikte" : column}`, icon: "bars", wide: true,
    content: <MeasureDetail measure={measure} model={PRIMARY_MODEL} column={column} total={row[column]} byRun={byRun} go={go} close={closeModal} />,
  });
  const conditions = Object.entries(report.data?.conditions || {})
    .filter(([cond]) => !cond.startsWith("normal /"))
    .sort((a, b) => conditionRank(a[0]) - conditionRank(b[0]) || a[0].localeCompare(b[0]));

  return (
    <>
      {head}
      <p className="faint num">{sources.data.runs} deneme (hepsi canlı sistemde yapıldı) · {integer(all.tp + all.fn + all.fp + all.tn)} dakika ölçüldü</p>

      <p className="plain-sentence">RootLens {all.tp + all.fn} arızalı dakikanın {all.tp}'ini yakaladı, {all.fn}'ini kaçırdı. {all.fp + all.tn} sağlam dakikada {all.fp} kez boşuna alarm verdi.</p>

      <section className="result-pair" aria-label="Özet">
        <button type="button" className="result-big" onClick={() => open(measures[1], "Hepsi")}>
          <span className="label">Arıza varken alarm verdi</span>
          <strong className="num">{percent(measures[1].value(all))}</strong>
          <em className="verdict-word">{caughtWord(measures[1].value(all))}</em>
          <small className="num">{all.tp} / {all.tp + all.fn} arızalı dakika</small>
        </button>
        <button type="button" className="result-big" onClick={() => open(measures[3], "Hepsi")}>
          <span className="label">Arıza yokken boşuna alarm verdi</span>
          <strong className="num">{percent(measures[3].value(all))}</strong>
          <em className="verdict-word">{falseWord(measures[3].value(all))}</em>
          <small className="num">{all.fp} / {all.fp + all.tn} sağlam dakika</small>
        </button>
      </section>

      <details className="panel-plain fold">
        <summary><h2>Gelişmiş: diğer ölçüler ve sayılar</h2></summary>
        <p className="faint">Accuracy sağlam dakikalar çok olduğu için olduğundan iyi görünebilir; asıl bakılacak olan yukarıdaki iki sayıdır.</p>
        <div className="confusion-wrap">
          <table className="confusion">
            <thead><tr><td /><th>Alarm verdi</th><th>Sessiz kaldı</th></tr></thead>
            <tbody>
              <tr><th>Arıza vardı</th><td className="is-hit"><b className="num">{integer(all.tp)}</b><small>TP · yakaladı</small></td><td><b className="num">{integer(all.fn)}</b><small>FN · kaçırdı</small></td></tr>
              <tr><th>Arıza yoktu</th><td><b className="num">{integer(all.fp)}</b><small>FP · boşuna alarm</small></td><td><b className="num">{integer(all.tn)}</b><small>TN · doğru sessiz</small></td></tr>
            </tbody>
          </table>
          <ul className="formulas">
            {measures.map((measure) => (
              <li key={measure.key}>
                <button type="button" className="formula-btn" onClick={() => open(measure, "Hepsi")} title="Formülü ve deneyleri göster">
                  <span className="label">{measure.name}</span>
                  <span className="num">{measure.formula(all)[1]}</span>
                  <strong className="num">{percent(measure.value(all))}</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </details>

      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Hangi veri daha iyi?</h2><span className="faint">aynı dakikalar, dört yolla · yüksek = iyi, yalnız “boşuna alarm” için düşük = iyi</span></header>
        <div className="table-wrap"><table className="table compare">
          <thead><tr><th>Veri</th>{measures.map((m) => <th key={m.key}>{m.name}</th>)}</tr></thead>
          <tbody>{matrixColumns.map((column) => {
            const c = row[column.key];
            const best = matrixColumns.reduce((top, item) => ((measures[2].value(row[item.key]) ?? 0) > (measures[2].value(row[top.key]) ?? 0) ? item : top), matrixColumns[0]);
            return (
              <tr key={column.key}>
                <th scope="row">{dataName(column)}{best.key === column.key && <small className="best-mark">en dengeli</small>}</th>
                {measures.map((m) => (
                  <td key={m.key}>
                    <button type="button" className="cell-btn" onClick={() => open(m, column.key)}>
                      <Pct value={m.value(c)} best={column.key === "Hepsi" && !m.invert} invert={m.invert} />
                      <small className="num cell-count">{m.formula(c)[1].replace(/[()]/g, "")}</small>
                    </button>
                  </td>
                ))}
              </tr>
            );
          })}</tbody>
        </table></div>
      </section>

      {conditions.length > 0 && (
        <section className="panel-plain">
          <header className="panel-plain__head"><h2>Kök neden bulma</h2><span className="faint">her arıza türünde · tespit süresi = arıza uygulanması → ilk doğru alarm</span></header>
          <div className="table-wrap"><table className="table compare">
            <thead><tr><th>Arıza</th><th>İlk sırada</th><th>İlk 3'te</th><th className="num">Bulma süresi</th></tr></thead>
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
