import { percent } from "./format";

// Thresholds are unchanged from the previous panel: >= 90% good, >= 50% middling, otherwise weak
// (false alarms are inverted). A missing value is never treated as success.
export function tone(value, invert = false) {
  if (value == null) return "none";
  const score = invert ? 1 - value : value;
  return score >= 0.9 ? "good" : score >= 0.5 ? "mid" : "bad";
}
export const valueClass = (value, invert) => "v-" + tone(value, invert);

export const toneWord = { good: "İyi", mid: "Orta", bad: "Zayıf", none: "—" };

/** Plain names and one-line explanations of each measure. Technical names appear only on detail pages. */
export const measures = {
  recall: {
    plain: "Yakaladı", tech: "Recall", invert: false,
    question: "Arızayı yakaladı mı?",
    explain: (r) => (r ? `${r.tp} / ${r.tp + r.fn} arızalı dakikayı buldu` : "Arızalı dakikaların ne kadarını buldu"),
  },
  false_alarm_rate: {
    plain: "Yanlış alarm", tech: "False alarm rate", invert: true,
    question: "Boşuna alarm verdi mi?",
    explain: (r) => (r ? `${r.fp} / ${r.fp + r.tn} normal dakikada boşuna alarm` : "Sorun yokken verilen alarm"),
  },
  top1: {
    plain: "Doğru servisi buldu", tech: "Top-1", invert: false,
    question: "Kaynağı ilk sırada gösterdi mi?",
    explain: () => "Arızalı servisin ilk sırada olduğu dakikalar",
  },
  precision: {
    plain: "Alarm doğruluğu", tech: "Precision", invert: false,
    question: "Alarmları doğru muydu?",
    explain: (r) => (r ? `${r.tp} / ${r.tp + r.fp} alarm gerçekten arızaydı` : "Verilen alarmların ne kadarı doğru"),
  },
  f1: {
    plain: "Denge puanı (F1)", tech: "F1", invert: false,
    question: "Genel olarak ne kadar iyi?",
    explain: () => "Yakalama ile alarm doğruluğunun dengesi",
  },
};

/**
 * Per-model summary used on the result cards. Same rules as the previous RunSummary:
 * a normal-operation run is graded only by false alarms.
 */
export function gradeModel(r, isNormal) {
  if (!r) return { tone: "none", label: "—", rank: 0 };
  if (isNormal) {
    if (r.false_alarm_rate == null) return { tone: "none", label: "—", rank: 0 };
    if (r.false_alarm_rate === 0) return { tone: "good", label: "Çok iyi", rank: 3 };
    if (r.false_alarm_rate <= 0.1) return { tone: "mid", label: "İyi", rank: 2 };
    return { tone: "bad", label: "Zayıf", rank: 1 };
  }
  if (r.recall == null) return { tone: "none", label: "—", rank: 0 };
  if (r.recall >= 0.99 && r.false_alarm_rate <= 0.1) {
    if (r.top1 >= 0.99) return { tone: "good", label: "Çok iyi", rank: 4 };
    if (r.top1 >= 0.5) return { tone: "good", label: "İyi", rank: 3 };
    return { tone: "mid", label: "Orta", rank: 2 };
  }
  if (r.recall >= 0.5) return { tone: "mid", label: "Orta", rank: 2 };
  return { tone: "bad", label: "Zayıf", rank: 1 };
}

/** Short verdicts per measure ("✔ Hepsini", "◐ Bir kısmını (…)"), as before. */
export function verdicts(r) {
  const p = (v) => percent(v);
  const found = r.recall == null ? ["none", "—"] : r.recall === 1 ? ["good", "Hepsini"] : r.recall >= 0.5 ? ["mid", `Bir kısmını (${p(r.recall)})`] : r.recall > 0 ? ["bad", `Az (${p(r.recall)})`] : ["bad", "Hiç"];
  const alarm = r.false_alarm_rate == null ? ["none", "—"] : r.false_alarm_rate === 0 ? ["good", "Yok"] : r.false_alarm_rate <= 0.1 ? ["mid", `Az (${p(r.false_alarm_rate)})`] : ["bad", `Çok (${p(r.false_alarm_rate)})`];
  const top = r.top1 == null ? ["none", "—"] : r.top1 === 1 ? ["good", "Her seferinde"] : r.top1 >= 0.5 ? ["mid", `Çoğunlukla (${p(r.top1)})`] : r.top1 > 0 ? ["bad", `Ara sıra (${p(r.top1)})`] : ["bad", "Hiç"];
  return { recall: found, false_alarm_rate: alarm, top1: top };
}

/** Rates from a confusion cell ({tp, fp, fn, tn}); null when there is nothing to divide by. */
export function cellRates(cell) {
  if (!cell) return { recall: null, false_alarm_rate: null };
  const hits = cell.tp + cell.fn;
  const quiet = cell.fp + cell.tn;
  return { recall: hits ? cell.tp / hits : null, false_alarm_rate: quiet ? cell.fp / quiet : null };
}

/** Which model is best on pooled data: higher F1, then fewer false alarms. Returns [] on a full tie. */
export function winners(rows, keys) {
  const scored = keys.filter((k) => rows[k]).map((k) => ({ key: k, f1: rows[k].f1 ?? -1, fa: rows[k].false_alarm_rate ?? 2 }));
  if (!scored.length) return [];
  scored.sort((a, b) => b.f1 - a.f1 || a.fa - b.fa);
  const best = scored.filter((s) => s.f1 === scored[0].f1 && s.fa === scored[0].fa);
  return best.length === scored.length ? [] : best.map((s) => s.key);
}
