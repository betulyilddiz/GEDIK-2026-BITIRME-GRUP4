import { FlowArrow } from "../charts/Flow";
import { answerFor, scoreOf, windowState } from "../lib/derive";
import { formatClock, integer, number, signalValue } from "../lib/format";
import { dataSources, methods, roles, serviceIcons, serviceName } from "../lib/labels";
import { Chip } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { recordsLink } from "../pages/Records";

const prefix = { Prometheus: "prometheus__", OpenSearch: "opensearch__", Jaeger: "jaeger__" };
const unit = { Prometheus: "ölçüm", OpenSearch: "kayıt", Jaeger: "çağrı izi" };

/** How many records of one source this service produced in that minute (largest feature sample count). */
function recordCount(window, source) {
  const counts = Object.entries(window?.features || {}).filter(([key]) => key.startsWith(prefix[source])).map(([, f]) => f.count || 0);
  return counts.length ? Math.max(...counts) : 0;
}

/**
 * The path of one service's data in one minute: service → collector → three stores (what arrived, what looked
 * strange) → RootLens' verdict → its place in the ranking.
 */
export default function ServiceJourney({ run, service, windowStart, model }) {
  const { window } = scoreOf(run, service, windowStart, model);
  const { state, score } = windowState(window, model);
  const answer = answerFor(run, model, windowStart);
  const place = answer.candidates.findIndex((c) => c.service === service);
  const role = place === 0 && !answer.tied ? "root_candidate" : answer.candidates[place]?.role === "root_candidate" ? "anomalous" : answer.candidates[place]?.role;
  const { closeModal } = useModal();
  const browsable = ["complete", "cancelled"].includes(run.phase) && !run.lab;
  const openRecords = (source) => closeModal(() => { location.hash = "#/" + recordsLink(run.id, { source, service, minute: windowStart }); });
  const verdict = state === "anomaly" ? ["bad", "Tuhaf"] : state === "normal" ? ["good", "Normal"] : ["none", state === "missing" ? "Veri yetersiz" : "Ölçüm yok"];

  return (
    <div className="sj" aria-label={`${serviceName(service)} verisinin yolculuğu`}>
      <div className="sj__node">
        <span className="sj__icon"><Icon name={serviceIcons[service] || "box"} size={22} /></span>
        <strong>{serviceName(service)}</strong>
        <small>{formatClock(windowStart)} dakikası</small>
      </div>
      <FlowArrow live={!!window} />
      <div className="sj__node">
        <span className="sj__icon"><Icon name="funnel" size={22} /></span>
        <strong>Toplayıcı</strong>
        <small>veriyi üç depoya ayırır</small>
      </div>
      <FlowArrow live={!!window} />
      <ul className="sj__stores">
        {dataSources.map((src) => {
          const present = !!window?.sources_present?.includes(src.key);
          const evidence = window?.evidence?.[src.key];
          const strange = (evidence?.score ?? 0) > 1;
          const count = recordCount(window, src.key);
          return (
            <li key={src.key} className={`sj__store ${!present ? "is-missing" : strange ? "is-strange" : "is-ok"}`}>
              <span className="sj__store-head">
                <Icon name={src.icon} size={16} /><strong>{src.plain}</strong>
                <small>{present ? `${integer(count)} ${unit[src.key]}` : "gelmedi"}</small>
                {present && <Chip tone={strange ? "bad" : "good"}>{strange ? "Tuhaf" : "Normal"}</Chip>}
                {present && browsable && <button type="button" className="sj__see" onClick={() => openRecords(src.key)} title={`${src.plain}: kayıtları tek tek gör`}>gör <Icon name="chevron-right" size={12} /></button>}
              </span>
              {present && evidence && (
                <span className="sj__signal">
                  {evidence.signal}: <b>{signalValue(evidence.signal, evidence.value)}</b>
                  <small> · normal sınırı {signalValue(evidence.signal, evidence.threshold)}</small>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <FlowArrow live={state === "anomaly" || state === "normal"} />
      <div className={`sj__node sj__node--verdict tone-${verdict[0]}`}>
        <span className="sj__icon"><Icon name="brain" size={22} /></span>
        <strong>{methods[model]}</strong>
        <Chip tone={verdict[0]} size="lg">{verdict[1]}</Chip>
        <small>sapma puanı {number(score)} · 1'in üstü tuhaf</small>
      </div>
      <FlowArrow live={place >= 0} />
      <div className={`sj__node ${role === "root_candidate" ? "tone-bad" : ""}`}>
        <span className="sj__icon"><Icon name="ranking" size={22} /></span>
        <strong>{place >= 0 ? `${place + 1}. sıra` : "Sırada yok"}</strong>
        {role ? <Chip tone={roles[role].tone}>{roles[role].label}</Chip> : <small>{place >= 0 ? "aday" : "tuhaflık yok"}</small>}
      </div>
    </div>
  );
}
