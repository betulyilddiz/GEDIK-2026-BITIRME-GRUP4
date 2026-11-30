import { useReport, useSources } from "../hooks/usePooled";
import { duration, integer, percent } from "../lib/format";
import { PRIMARY_MODEL, conditionRank, conditionTitle, matrixColumns, methods } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Pct } from "./Compare";

const dataName = (column) => (column.key === "Hepsi" ? "Üçü birlikte" : column.plain);

/** How well the model does and exactly how each number is counted. */
export default function Basari({ go }) {
  const { completedCount } = useStudy();
  const version = completedCount || null;
  const sources = useSources(version);
  const report = useReport(version);
  const head = (
    <header className="page-head-plain">
      <h1 className="page-title">Başarı</h1>
      <div className="page-head-plain__right"><span className="chip-lite">{methods[PRIMARY_MODEL]}</span>
        <button type="button" className="link-btn" onClick={() => go("karsilastirma")}>Diğer modellerle karşılaştır →</button></div>
    </header>
  );
  const row = sources.data?.rows?.[PRIMARY_MODEL];
  if (!row) return <>{head}<p className="faint">{sources.loading ? "Yükleniyor…" : "Önce deney çalıştır."}</p></>;
  const all = row.Hepsi;
  const caught = all.tp / (all.tp + all.fn);
  const falseAlarm = all.fp / (all.fp + all.tn);
  const f1 = (2 * all.tp) / (2 * all.tp + all.fp + all.fn);
  const conditions = Object.entries(report.data?.conditions || {})
    .filter(([cond]) => !cond.startsWith("normal /"))
    .sort((a, b) => conditionRank(a[0]) - conditionRank(b[0]) || a[0].localeCompare(b[0]));

  return (
    <>
      {head}
      <p className="faint num">{sources.data.runs} deney · {integer(all.tp + all.fn + all.fp + all.tn)} dakika</p>

      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Alarm sayımı</h2></header>
        <div className="confusion-wrap">
          <table className="confusion">
            <thead><tr><td /><th>Alarm verdi</th><th>Sessiz kaldı</th></tr></thead>
            <tbody>
              <tr><th>Arıza vardı</th><td className="is-hit"><b className="num">{integer(all.tp)}</b><small>yakaladı</small></td><td><b className="num">{integer(all.fn)}</b><small>kaçırdı</small></td></tr>
              <tr><th>Arıza yoktu</th><td className="is-false"><b className="num">{integer(all.fp)}</b><small>boşuna alarm</small></td><td><b className="num">{integer(all.tn)}</b><small>doğru sessiz</small></td></tr>
            </tbody>
          </table>
          <ul className="formulas">
            <li><span className="label">Yakaladı</span><span className="num">{all.tp} / {all.tp + all.fn}</span><strong className="num">{percent(caught)}</strong></li>
            <li><span className="label">Boşuna alarm</span><span className="num">{all.fp} / {all.fp + all.tn}</span><strong className="num">{percent(falseAlarm)}</strong></li>
            <li><span className="label">Genel başarı</span><span className="num">2·{all.tp} / (2·{all.tp} + {all.fp} + {all.fn})</span><strong className="num">{percent(f1)}</strong></li>
          </ul>
        </div>
      </section>

      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Hangi veriyle?</h2></header>
        <div className="table-wrap"><table className="table compare">
          <thead><tr><th>Veri</th><th>Yakaladı</th><th>Boşuna alarm</th></tr></thead>
          <tbody>{matrixColumns.map((column) => {
            const c = row[column.key];
            return (
              <tr key={column.key}>
                <th scope="row">{dataName(column)}</th>
                <td><Pct value={c.recall ?? c.tp / (c.tp + c.fn)} best={column.key === "Hepsi"} /><small className="num cell-count">{c.tp} / {c.tp + c.fn}</small></td>
                <td><Pct value={c.false_alarm_rate ?? c.fp / (c.fp + c.tn)} invert /><small className="num cell-count">{c.fp} / {c.fp + c.tn}</small></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </section>

      {conditions.length > 0 && (
        <section className="panel-plain">
          <header className="panel-plain__head"><h2>Kök neden bulma</h2><span className="faint">her arıza türünde</span></header>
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
