import { useEffect, useState } from "react";
import { api } from "../api";
import { formatTime, integer, number } from "../lib/format";
import { callName } from "../lib/plain";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";

const metricNames = {
  request_rate: ["İstek hızı", "istek/sn"],
  error_rate: ["Hata hızı", "hata/sn"],
  request_latency_ms: ["Yanıt süresi", "ms"],
  payment_success_rate: ["Başarılı ödeme oranı", "/sn"],
};
import { useOpenTrace } from "../ui/TraceLink";
const SHOWN = 5;

/**
 * Traces or metrics saved with the experiment, for one service and one period (healthy or fault).
 * Traces: a list of calls with failed ones marked. Metrics: the average of each measurement.
 */
export default function SamplePanel({ title, hint, tone, source, runId, service, group, onlyProblems, empty }) {
  const [state, setState] = useState({ loading: true });
  const [more, setMore] = useState(false);
  const openTrace = useOpenTrace();
  useEffect(() => {
    if (!runId) return undefined;
    let alive = true;
    setState({ loading: true });
    api.samples(runId, { source, service, group, limit: 500 })
      .then((data) => alive && setState({ data }))
      .catch((error) => alive && setState({ error }));
    return () => { alive = false; };
  }, [runId, source, service, group]);

  const { data, error } = state;
  const stats = data?.available ? data.summary[group] : null;
  const items = (data?.items || []).filter((item) => !onlyProblems || item.failed);

  return (
    <section className={`logpanel${tone ? " logpanel--" + tone : ""}`} aria-busy={state.loading}>
      <header className="logpanel__head">
        <div><h2>{title}</h2><p className="faint">{hint}</p></div>
        {stats && (
          <div className="logpanel__counts">
            <strong className="num">{integer(stats.total)}</strong><span>{source === "Jaeger" ? "çağrı" : "ölçüm"}</span>
            {source === "Jaeger" && <>{stats.failed > 0 && <><b className="num is-bad">{integer(stats.failed)}</b><span>hata</span></>}</>}
          </div>
        )}
      </header>
      {error && <p className="logpanel__note is-bad">Veriler alınamadı: {error.message}</p>}
      {!runId && <div className="logpanel__empty">{empty}</div>}
      {runId && !data && !error && <p className="logpanel__note">Yükleniyor…</p>}
      {data && (!data.available || stats.total === 0) && <div className="logpanel__empty">{empty}</div>}
      {data?.available && stats.total > 0 && source === "Jaeger" && (
        <ul className="loglines">
          {items.slice(0, more ? items.length : SHOWN).map((item, index) => (
            <li key={index}>
              <button type="button" className={`logline logline--${item.failed ? "error" : "info"}`} disabled={!item.trace_id} onClick={() => openTrace(item.trace_id)}>
                <span className="logline__time num">{formatTime(item.time)}</span>
                <span className={`lvl lvl--${item.failed ? "error" : "info"}`}>{item.failed ? "Hata" : "Normal"}</span>
                <span className="logline__body">
                  {callName(item.name)} · <span className="num">{number(item.value)} ms</span>
                </span>
                <Icon name="chevron-right" size={14} className="logline__chev" />
              </button>
            </li>
          ))}
          {!items.length && <li className="logpanel__empty">Hatalı çağrı yok.</li>}
        </ul>
      )}
      {data?.available && stats.total > 0 && source === "Prometheus" && <MetricAverages items={data.items.filter((item) => !service || item.service === service)} service={service} />}
      {data?.available && source === "Jaeger" && items.length > SHOWN && !more && (
        <button type="button" className="logpanel__more" onClick={() => setMore(true)}>Hepsini göster ({integer(items.length)})</button>
      )}
    </section>
  );
}

function MetricAverages({ items, service }) {
  const { openModal } = useModal();
  const rows = Object.keys(metricNames).map((metric) => {
    const values = items.filter((item) => item.metric === metric && item.value != null).map((item) => item.value);
    return { metric, count: values.length, mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null, max: values.length ? Math.max(...values) : null };
  }).filter((row) => row.count);
  return (
    <div className="table-wrap"><table className="table metrics-table">
      <thead><tr><th>Ölçüm</th><th className="num">Ortalama</th><th className="num">En yüksek</th></tr></thead>
      <tbody>{rows.map((row) => (
        <tr key={row.metric} className="is-click" tabIndex={0}
          onClick={() => openModal({ title: `${metricNames[row.metric][0]} · dakika dakika`, icon: "bars", side: true, content: (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Dakika</th><th className="num">Değer ({metricNames[row.metric][1]})</th></tr></thead>
              <tbody>{items.filter((item) => item.metric === row.metric && item.value != null).map((item, index) => <tr key={index}><td className="num">{formatTime(item.minute || item.time)}</td><td className="num">{number(item.value)}</td></tr>)}</tbody>
            </table></div>) })}>
          <th scope="row">{metricNames[row.metric][0]}</th>
          <td className="num">{number(row.mean)} <small>{metricNames[row.metric][1]}</small></td>
          <td className="num">{number(row.max)}</td></tr>
      ))}</tbody>
    </table></div>
  );
}
