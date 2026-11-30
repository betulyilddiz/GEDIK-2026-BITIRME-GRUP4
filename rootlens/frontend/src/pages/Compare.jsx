import { useReport, useSources } from "../hooks/usePooled";
import { percent } from "../lib/format";
import { cellRates } from "../lib/grade";
import { aiMethods, conditionRank, conditionTitle, matrixColumns, methods } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Button, EmptyState, LoadingCard, PageHead } from "../ui";

/** A percentage with a thin bar behind it. `best` marks the winner of its row. */
export function Pct({ value, best, invert }) {
  const shown = value == null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <span className={"pct" + (best ? " is-best" : "") + (invert ? " is-invert" : "")}>
      <i style={{ width: `${shown * 100}%` }} />
      <b className="num">{percent(value)}</b>
    </span>
  );
}

const bestOf = (values, invert = false) => {
  const known = values.filter((v) => v != null);
  if (known.length < 2) return null;
  const target = invert ? Math.min(...known) : Math.max(...known);
  return known.filter((v) => v === target).length === known.length ? null : target;
};

export default function Compare({ go }) {
  const { completedCount, loadingRuns } = useStudy();
  const version = completedCount || null;
  const report = useReport(version);
  const sources = useSources(version);
  const head = (
    <PageHead title="Modellerin karşılaştırması" text="Üç yapay zekâ modeli aynı deneylerde denendi. Sayılar tüm tamamlanmış deneylerin toplamıdır."
      actions={<Button size="sm" iconRight="arrow-right" onClick={() => go("karsilastirma/ayrinti")}>Tüm ayrıntılar</Button>} />
  );
  if (loadingRuns || (version && !sources.data && sources.loading)) return <>{head}<LoadingCard lines={4} /></>;
  if (!version || !sources.data) {
    return <>{head}<EmptyState icon="brain" title="Karşılaştırma için tamamlanmış deney gerekli" text="Deneyler bitince modeller burada yan yana gelir."
      action={<Button variant="primary" onClick={() => go("deney")} iconRight="arrow-right">Deneye git</Button>} /></>;
  }
  const rows = sources.data.rows || {};
  const field = (model, column, name) => {
    const cell = rows[model]?.[column];
    return cell ? (cell[name] ?? cellRates(cell)[name]) : null;
  };

  return (
    <>
      {head}

      <section className="panel">
        <h2>Genel başarı</h2>
        <p className="faint">Üç veri türü (sayılar, loglar, çağrı izleri) birlikte kullanıldığında · {sources.data.runs} arıza deneyi</p>
        <div className="table-wrap"><table className="table compare">
          <thead><tr>
            <th>Model</th>
            <th>Yakaladı<small>arızalı dakikaların kaçını buldu · yüksek iyi</small></th>
            <th>Yanlış alarm<small>sağlıklı dakikada boşuna alarm · düşük iyi</small></th>
            <th>Genel başarı<small>ikisinin dengesi · yüksek iyi</small></th>
          </tr></thead>
          <tbody>{aiMethods.map((model) => {
            const recall = field(model, "Hepsi", "recall"), alarm = field(model, "Hepsi", "false_alarm_rate"), f1 = field(model, "Hepsi", "f1");
            return (
              <tr key={model}>
                <th scope="row">{methods[model]}</th>
                <td><Pct value={recall} best={recall === bestOf(aiMethods.map((m) => field(m, "Hepsi", "recall")))} /></td>
                <td><Pct value={alarm} invert best={alarm === bestOf(aiMethods.map((m) => field(m, "Hepsi", "false_alarm_rate")), true)} /></td>
                <td><Pct value={f1} best={f1 === bestOf(aiMethods.map((m) => field(m, "Hepsi", "f1")))} /></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </section>

      <section className="panel">
        <h2>Hangi veriyle daha iyi?</h2>
        <p className="faint">Her model önce tek bir veri türüyle, sonra üçüyle birlikte çalıştırıldı. Sayı, arızalı dakikaların kaçının yakalandığıdır.</p>
        <div className="table-wrap"><table className="table compare">
          <thead><tr><th>Veri</th>{aiMethods.map((model) => <th key={model}>{methods[model]}</th>)}</tr></thead>
          <tbody>{matrixColumns.map((column) => {
            const values = aiMethods.map((model) => field(model, column.key, "recall"));
            const top = bestOf(values);
            return (
              <tr key={column.key}>
                <th scope="row">{column.key === "Hepsi" ? "Üçü birlikte" : `Yalnız ${column.plain.toLowerCase()}`}</th>
                {values.map((value, i) => <td key={aiMethods[i]}><Pct value={value} best={value === top} /></td>)}
              </tr>
            );
          })}</tbody>
        </table></div>
      </section>

      {report.data && (
        <details className="panel">
          <summary><h2>Senaryo senaryo</h2><span className="faint">Hangi arıza türünde hangi model nasıl? (genel başarı)</span></summary>
          <div className="table-wrap"><table className="table compare">
            <thead><tr><th>Senaryo</th><th>Tekrar</th>{aiMethods.map((model) => <th key={model}>{methods[model]}</th>)}</tr></thead>
            <tbody>{Object.entries(report.data.conditions).sort((a, b) => conditionRank(a[0]) - conditionRank(b[0]) || a[0].localeCompare(b[0])).map(([cond, cohorts]) => {
              const group = cohorts.including_one_class_svm;
              const normal = cond.startsWith("normal /");
              const metric = normal ? "false_alarm_rate" : "f1";
              const values = aiMethods.map((model) => group.methods[model]?.[metric] ?? null);
              const top = bestOf(values, normal);
              return (
                <tr key={cond}>
                  <th scope="row">{conditionTitle(cond, true)}{normal && <small>yanlış alarm (düşük iyi)</small>}</th>
                  <td className="num">{group.runs} kez</td>
                  {values.map((value, i) => <td key={aiMethods[i]}><Pct value={value} invert={normal} best={value === top} /></td>)}
                </tr>
              );
            })}</tbody>
          </table></div>
        </details>
      )}
    </>
  );
}
