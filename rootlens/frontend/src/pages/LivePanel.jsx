import { useEffect, useState } from "react";
import { api } from "../api";
import { number, percent } from "../lib/format";
import { useModal } from "../ui/Modal";

function useLoad(load, deps, every = 0) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  useEffect(() => {
    let alive = true;
    setState((current) => ({ ...current, loading: true }));
    const run = () => load().then((data) => alive && setState({ data, error: null, loading: false })).catch((error) => alive && setState({ data: null, error, loading: false }));
    run();
    const timer = every ? setInterval(run, every) : null;
    return () => { alive = false; if (timer) clearInterval(timer); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

function Spark({ series }) {
  if (!series.length) return <span className="faint">veri yok</span>;
  const values = series.map((p) => p[1]);
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const points = series.map((p, i) => `${(i / Math.max(1, series.length - 1)) * 160},${34 - ((p[1] - lo) / span) * 30}`).join(" ");
  return <svg viewBox="0 0 160 36" width="160" height="36" aria-hidden="true"><polyline points={points} fill="none" stroke="var(--accent)" strokeWidth="1.6" /></svg>;
}

function show(metric) {
  if (metric.value == null) return "—";
  if (metric.key === "error_rate") return percent(metric.value);
  if (metric.key === "memory") return `${number(metric.value / 1048576)} MB`;
  if (metric.key === "cpu") return `${number(metric.value)} %`;
  if (metric.key === "latency_ms") return `${number(metric.value)} ms`;
  return `${number(metric.value)}/sn`;
}

/** Real Prometheus values for this service, each with the exact query that produced it. Missing metrics say so. */
export function LiveMetrics({ service }) {
  const state = useLoad(() => api.serviceMetrics(service, 30), [service], 15000);
  if (state.error) return <p className="faint">{state.error.message}</p>;
  if (!state.data) return <p className="faint">Okunuyor…</p>;
  return (
    <div className="table-wrap"><table className="table">
      <thead><tr><th>Metrik</th><th className="num">Şimdi</th><th>Son 30 dk</th><th>PromQL</th></tr></thead>
      <tbody>{state.data.metrics.map((metric) => (
        <tr key={metric.key}>
          <th scope="row">{metric.title}</th>
          <td className="num">{metric.available ? show(metric) : <span className="faint">bu servis için yok</span>}</td>
          <td><Spark series={metric.series} /></td>
          <td><code className="promql">{metric.promql}</code></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

const time = (ms) => (ms == null ? "—" : ms >= 1000 ? `${number(ms / 1000)} sn` : `${number(ms)} ms`);

function Waterfall({ trace }) {
  const total = Math.max(trace.duration_ms, 1);
  const parents = new Set(trace.spans.map((span) => span.parent_id));
  const leaves = trace.spans.filter((span) => !parents.has(span.span_id));
  const slowest = (leaves.length ? leaves : trace.spans).reduce((top, span) => ((span.duration_ms || 0) > (top.duration_ms || 0) ? span : top));
  const failing = trace.spans.find((span) => span.span_id === trace.failing_span);
  return (
    <div className="waterfall">
      <p className="plain-sentence">{failing ? `Bu yolculukta ilk hata ${failing.service} servisinde görüldü. ` : "Bu yolculuk hatasız tamamlandı. "}En uzun süren son adım: {slowest.service} · {slowest.operation} ({time(slowest.duration_ms)}).</p>
      <p className="faint">Her çubuk bir adım. Kırmızı: hatalı adım, sarı: en yavaş adım, mavi: normal.</p>
      <p className="faint num">{trace.span_count} adım · toplam {time(trace.duration_ms)} · iz no {trace.trace_id}</p>
      {trace.spans.map((span) => (
        <div key={span.span_id} className={"waterfall__row" + (span.failed ? " is-failed" : "") + (span === slowest ? " is-slow" : "")} style={{ paddingLeft: span.depth * 14 }}>
          <span className="waterfall__name" title={span.operation}>{span.service} · {span.operation}{span.span_id === trace.failing_span && <b> ← hata burada başladı</b>}</span>
          <span className="waterfall__bar"><i style={{ left: `${(span.offset_ms / total) * 100}%`, width: `${Math.max(0.6, ((span.duration_ms || 0) / total) * 100)}%` }} /></span>
          <span className="num waterfall__ms">{time(span.duration_ms)}</span>
          {span.message && <small className="waterfall__msg">{span.message}</small>}
        </div>
      ))}
      <details><summary>Ham veri (JSON)</summary><pre className="raw-json">{JSON.stringify(trace.spans, null, 2)}</pre></details>
    </div>
  );
}

/** Recent real traces of this service. A trace is a request's whole journey; open one to see parent → child steps. */
export function LiveTraces({ service, initialFailed = false }) {
  const { openModal } = useModal();
  const [onlyFailed, setOnlyFailed] = useState(initialFailed);
  const state = useLoad(() => api.serviceTraces(service, { minutes: 15, limit: 15, only_failed: onlyFailed }), [service, onlyFailed]);
  return (
    <div>
      <label className="check"><input type="checkbox" checked={onlyFailed} onChange={(event) => setOnlyFailed(event.target.checked)} /> Yalnız hatalı yolculuklar</label>
      {state.error && <p className="faint">{state.error.message}</p>}
      {!state.data && !state.error && <p className="faint">Okunuyor…</p>}
      {state.data && !state.data.traces.length && <p className="faint">Son 15 dakikada iz yok.</p>}
      {state.data && state.data.traces.length > 0 && (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Yolculuk</th><th className="num">Adım</th><th className="num">Süre</th><th>Sonuç</th><th>Geçtiği servisler</th></tr></thead>
          <tbody>{state.data.traces.map((trace) => (
            <tr key={trace.trace_id} className="is-click" tabIndex={0}
              onClick={() => openModal({ title: `İz ${trace.trace_id.slice(0, 8)}`, icon: "route", wide: true, content: <Waterfall trace={trace} /> })}>
              <th scope="row" className="num">{trace.trace_id.slice(0, 8)}</th>
              <td className="num">{trace.span_count}</td><td className="num">{time(trace.duration_ms)}</td>
              <td className={trace.failed ? "is-bad" : ""}>{trace.failed ? "hatalı" : "başarılı"}</td>
              <td className="faint">{trace.services.join(", ")}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}
