import { percent } from "../lib/format";
import { aiMethods, methodName } from "../lib/labels";

const ratio = (a, b) => (b ? a / b : null);

/** The numbers every row needs, from TP / FP / FN / TN; the stored rates are used when present. */
export function rates(c) {
  if (!c) return null;
  const { tp = 0, fp = 0, fn = 0, tn = 0 } = c;
  return {
    tp, fp, fn, tn,
    precision: c.precision ?? ratio(tp, tp + fp),
    recall: c.recall ?? ratio(tp, tp + fn),
    f1: c.f1 ?? ratio(2 * tp, 2 * tp + fp + fn),
    false_alarm_rate: c.false_alarm_rate ?? ratio(fp, fp + tn),
  };
}

/** 2x2 confusion matrix: rows = truth, columns = model decision. Anomaly is the positive class. */
export function ConfusionMatrix({ c, compact = false }) {
  if (!c) return <span className="faint">—</span>;
  return (
    <table className={"cm" + (compact ? " cm--compact" : "")} aria-label="Karmaşıklık matrisi">
      {!compact && <thead><tr><td /><th>Alarm</th><th>Sessiz</th></tr></thead>}
      <tbody>
        <tr>{!compact && <th>Arıza vardı</th>}<td className="cm__good" title="TP: arıza vardı, alarm verdi">TP {c.tp}</td><td className="cm__bad" title="FN: arıza vardı, kaçırdı">FN {c.fn}</td></tr>
        <tr>{!compact && <th>Arıza yoktu</th>}<td className="cm__bad" title="FP: arıza yoktu, boşuna alarm">FP {c.fp}</td><td className="cm__good" title="TN: arıza yoktu, sessiz kaldı">TN {c.tn}</td></tr>
      </tbody>
    </table>
  );
}

/**
 * One table for every AI model: Precision, Recall, F1, false alarm rate and the confusion matrix side by side.
 * `cells` maps a model key to its TP/FP/FN/TN counts.
 */
export default function ModelReport({ cells, onOpen, caption, keys = aiMethods }) {
  const rows = keys.map((key) => ({ key, r: rates(cells?.[key]) })).filter((row) => row.r);
  if (!rows.length) return <p className="muted">Model sonucu yok.</p>;
  const head = (name, question) => <>{name}<small className="th-note">{question}</small></>;
  const share = (value, a, b) => <>{percent(value)}<small className="th-note">{a} / {b}</small></>;
  return (
    <div className="table-wrap">
      <table className="table model-report">
        {caption && <caption className="faint">{caption}</caption>}
        <thead><tr>
          <th>Model</th>
          <th className="num">{head("Recall", "arızaların kaçını yakaladı?")}</th>
          <th className="num">{head("Precision", "alarmlarının kaçı gerçekti?")}</th>
          <th className="num">{head("F1", "ikisinin dengesi")}</th>
          <th className="num">{head("Yanlış alarm", "normalde boşuna alarm (düşük iyi)")}</th>
          <th>{head("Karmaşıklık matrisi", "dakika sayıları")}</th>
        </tr></thead>
        <tbody>{rows.map(({ key, r }) => (
          <tr key={key} className={onOpen ? "is-click" : ""} tabIndex={onOpen ? 0 : undefined}
            onClick={onOpen ? () => onOpen(key) : undefined} onKeyDown={onOpen ? (e) => { if (e.key === "Enter") onOpen(key); } : undefined}>
            <th scope="row">{methodName(key)}</th>
            <td className="num">{share(r.recall, r.tp, r.tp + r.fn)}</td>
            <td className="num">{share(r.precision, r.tp, r.tp + r.fp)}</td>
            <td className="num"><b>{percent(r.f1)}</b></td>
            <td className="num">{share(r.false_alarm_rate, r.fp, r.fp + r.tn)}</td>
            <td><ConfusionMatrix c={r} /></td>
          </tr>
        ))}</tbody>
      </table>
      <p className="faint">Matris: satır = gerçekte arıza var mıydı, sütun = model alarm verdi mi. TP: arızayı yakaladı · FN: arızayı kaçırdı · FP: arıza yokken boşuna alarm · TN: arıza yokken doğru sessiz kaldı. Yüzdelerin altındaki sayılar bu dakikalardan gelir.</p>
    </div>
  );
}
