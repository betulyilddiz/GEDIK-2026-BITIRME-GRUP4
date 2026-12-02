import { percent } from "../lib/format";
import { aiMethods, methods } from "../lib/labels";
import Icon from "../ui/Icon";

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
 * `cells` maps a model key to its TP/FP/FN/TN counts. The winner is the highest F1 (written in the caption).
 */
export default function ModelReport({ cells, onOpen, caption }) {
  const rows = aiMethods.map((key) => ({ key, r: rates(cells?.[key]) })).filter((row) => row.r);
  const best = rows.reduce((top, row) => ((row.r.f1 ?? -1) > (top?.r.f1 ?? -1) ? row : top), null);
  if (!rows.length) return <p className="muted">Model sonucu yok.</p>;
  return (
    <div className="table-wrap">
      <table className="table model-report">
        <caption className="faint">{caption || "Kazanan: denge puanı (F1) en yüksek model."} Yanlış alarmda düşük değer iyidir.</caption>
        <thead><tr><th>Model</th><th className="num">Precision</th><th className="num">Recall (yakalama)</th><th className="num">F1</th><th className="num">Yanlış alarm</th><th>Karmaşıklık matrisi</th></tr></thead>
        <tbody>{rows.map(({ key, r }) => (
          <tr key={key} className={(key === best?.key ? "is-best " : "") + (onOpen ? "is-click" : "")} tabIndex={onOpen ? 0 : undefined}
            onClick={onOpen ? () => onOpen(key) : undefined} onKeyDown={onOpen ? (e) => { if (e.key === "Enter") onOpen(key); } : undefined}>
            <th scope="row">{key === best?.key && <Icon name="crown" size={15} />} {methods[key]}</th>
            <td className="num">{percent(r.precision)}</td>
            <td className="num">{percent(r.recall)}</td>
            <td className="num"><b>{percent(r.f1)}</b></td>
            <td className="num">{percent(r.false_alarm_rate)}</td>
            <td><ConfusionMatrix c={r} compact /></td>
          </tr>
        ))}</tbody>
      </table>
      <p className="faint">TP: arıza vardı, alarm verdi · FN: arıza vardı, kaçırdı · FP: arıza yoktu, boşuna alarm · TN: arıza yoktu, sessiz kaldı. Precision = TP / (TP + FP) · Recall = TP / (TP + FN) · F1 = 2·TP / (2·TP + FP + FN).</p>
    </div>
  );
}
