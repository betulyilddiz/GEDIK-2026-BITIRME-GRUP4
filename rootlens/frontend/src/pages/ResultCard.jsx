import { useEffect, useState } from "react";
import { api } from "../api";
import { answerFor, windowState } from "../lib/derive";
import { duration, percent, signalValue } from "../lib/format";
import { PRIMARY_MODEL, runLabel } from "../lib/labels";
import { serviceCard } from "../lib/plain";

const name = (key) => serviceCard(key)?.name || key;

/** Everything the "result" card says about one experiment, computed once from the stored result. */
export function outcomeOf(run) {
  const answer = answerFor(run, PRIMARY_MODEL, "");
  const leadService = answer.lead?.service;
  // Services that also raised an alarm in the same minute. Alarming together is not proof that the fault spread.
  const alarmed = [...new Set((run.result?.windows || [])
    .filter((w) => w.window_start === answer.bucket?.window_start && windowState(w, PRIMARY_MODEL).state === "anomaly" && w.service !== leadService)
    .map((w) => w.service))];
  const tiedNames = answer.tied ? answer.candidates.filter((c) => c.rank_score === answer.lead.rank_score).map((c) => c.service) : [];
  const leadWindow = (run.result?.windows || []).find((w) => leadService && w.service === leadService && w.window_start === answer.bucket?.window_start);
  const feature = leadWindow?.explain?.[PRIMARY_MODEL]?.features?.[0];
  const strong = feature && Math.abs(feature.value - feature.typical) > 0.1 * Math.max(Math.abs(feature.typical), 1e-9) ? feature : null;
  return { feature: strong, answer, lead: answer.lead, verdict: answer.verdict, alarmed, tiedNames, seconds: run.detection_seconds?.[PRIMARY_MODEL] };
}

/** The strongest real evidence we have: failed-call rate of the faulted operation before and during the fault. */
export function evidenceOf(stats) {
  if (!stats || stats.observed_rate == null || stats.control_rate == null) return null;
  if (!(stats.observed_rate > stats.control_rate)) return null;
  return { normal: stats.control_rate, fault: stats.observed_rate, failed: stats.failed, requests: stats.requests };
}

export function useFaultStats(runId) {
  const [stats, setStats] = useState(null);
  useEffect(() => {
    setStats(null);
    if (!runId) return undefined;
    let alive = true;
    api.faultStats(runId).then((d) => alive && setStats(d)).catch(() => alive && setStats(false));
    return () => { alive = false; };
  }, [runId]);
  return stats;
}

/** Newest finished fault experiment that produced a ranking, loaded with its full result. */
export function useLatestAnalysis(runs) {
  const [state, setState] = useState({ run: null, done: false });
  const key = (runs || []).filter((r) => r.phase === "complete" && r.service !== "normal").slice(0, 6).map((r) => r.id).join(",");
  useEffect(() => {
    if (!runs) return undefined;
    let alive = true;
    (async () => {
      const ids = key ? key.split(",") : [];
      let first = null;
      for (const id of ids) {
        try {
          const run = await api.run(id);
          if (!run?.result) continue;
          first = first || run;
          if (answerFor(run, PRIMARY_MODEL, "").candidates.length) { if (alive) setState({ run, done: true }); return; }
        } catch { /* try the next one */ }
      }
      if (alive) setState({ run: first, done: true });
    })();
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

const verdictWord = { right: "Doğru", wrong: "Yanlış", tied: "Eşit puan" };
const verdictTone = { right: "num--ok", wrong: "num--bad", tied: "num--warn" };

/** One question: "what happened and what did the model say?" The answer and the strongest real evidence are open. */
export default function ResultCard({ run, title, actions }) {
  const stats = useFaultStats(run.id);
  const { lead, verdict, alarmed, tiedNames, seconds, feature } = outcomeOf(run);
  const evidence = evidenceOf(stats);
  return (
    <section className="result-card" aria-label={title}>
      <header className="result-card__head">
        <h2>{title}</h2>
        {verdict && <span className={"result-card__verdict " + verdictTone[verdict]}>{verdictWord[verdict]}</span>}
      </header>
      <dl className="result-card__rows">
        <div><dt>Ne oldu</dt><dd>{name(run.service)} servisine “{runLabel(run, true)}” uygulandı.</dd></div>
        <div><dt>Modelin cevabı</dt><dd>
          {!lead ? "Model bir kaynak belirleyemedi."
            : verdict === "tied" ? <>Eşit puan: {tiedNames.map(name).join(" ve ")}. Kesin kaynak gösterilmiyor.</>
            : <><b>{name(lead.service)}</b> servisini işaretledi{verdict === "right" ? " (arıza uygulanan servis)" : verdict === "wrong" ? ` (arıza ${name(run.service)} servisindeydi)` : ""}.</>}
          {seconds != null && <> Alarm, arıza onayından {duration(seconds)} sonra geldi.</>}
        </dd></div>
        <div><dt>En güçlü kanıt</dt><dd>
          {evidence
            ? <>{name(run.service)} servisinde hatalı çağrı oranı normalde <b>{percent(evidence.normal)}</b>, arıza sırasında <b>{percent(evidence.fault)}</b> ({evidence.failed} / {evidence.requests} çağrı).</>
            : feature && verdict !== "tied" ? <>{name(lead.service)}: “{feature.name.replace(/span/gi, "adım").replace(/\(medyan\)/gi, "(ortanca)")}” normalde {signalValue(feature.name, feature.typical)} iken {signalValue(feature.name, feature.value)} oldu.</>
            : stats === null ? "Okunuyor…" : "Bu deneyde güçlü bir tek kanıt bulunamadı; ayrıntı puan hesabında."}
        </dd></div>
        <div><dt>Başka alarm</dt><dd>
          {alarmed.length ? <>{alarmed.map(name).join(", ")} <small className="faint">(aynı dakikada alarm verdi; arızanın yayıldığı anlamına gelmez)</small></> : "Yok."}
        </dd></div>
      </dl>
      {actions && <div className="row-actions">{actions}</div>}
    </section>
  );
}
