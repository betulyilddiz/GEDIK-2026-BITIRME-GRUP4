import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import DependencyMap from "../charts/DependencyMap";
import { formatTime, integer, number, percent } from "../lib/format";
import { services as injectable } from "../lib/labels";
import { serviceCards } from "../lib/plain";
import { useStudy } from "../state/StudyContext";
import Icon from "../ui/Icon";

const sources = [
  { key: "Prometheus", icon: "gauge", name: "Metrik", tool: "Prometheus" },
  { key: "OpenSearch", icon: "doc", name: "Log", tool: "OpenSearch" },
  { key: "Jaeger", icon: "route", name: "İz", tool: "Jaeger" },
];
const notes = { flagd: "testlerde arızayı bu açar", "load-generator": "siteye sahte alışveriş yaptırır" };
const nameOf = Object.fromEntries(serviceCards.map((card) => [card.key, card.name]));

/** Overview: the real services, who calls whom (from real traces), and whether each data source answers. */
export default function Sistem({ go }) {
  const { runs, liveEntry } = useStudy();
  const [state, setState] = useState({ data: null, error: null });
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const load = () => api.overview(controller.signal)
      .then((data) => alive && setState({ data, error: null }))
      .catch((error) => alive && !controller.signal.aborted && setState((current) => ({ ...current, error })));
    load();
    const timer = setInterval(load, 15000);
    return () => { alive = false; controller.abort(); clearInterval(timer); };
  }, []);
  const data = state.data;
  const [errors, setErrors] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => api.searchLogs({ level: "error", minutes: 15, limit: 100 }).then((d) => { if (!alive) return; const items = d.items.filter((item) => !String(item.service || "").startsWith("otelcol")); setErrors({ items, total: items.length, capped: d.items.length >= 100 }); }).catch(() => alive && setErrors({ items: [], total: 0 }));
    load();
    const timer = setInterval(load, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  const experiments = useMemo(() => {
    const byService = {};
    (runs || []).filter((r) => r.phase === "complete").forEach((r) => { byService[r.service] = (byService[r.service] || 0) + 1; });
    return byService;
  }, [runs]);

  if (!data) return <><h1 className="page-title">Genel Bakış</h1><p className="faint">{state.error ? state.error.message : "Canlı veri okunuyor…"}</p></>;
  const broken = data.services.filter((s) => s.state === "hata var").length;
  const unknown = data.services.filter((s) => s.state === "veri yok").length;

  return (
    <>
      <h1 className="page-title">Genel Bakış</h1>

      <section className="kpi-row" aria-label="Özet">
        <div className="kpi"><span className="label">Sağlıklı parça</span><strong className="num">{data.services.filter((s) => s.state === "normal").length} / {data.service_count}</strong></div>
        <div className="kpi"><span className="label">Kayıt (15 dk)</span><strong className="num">{integer(data.services.reduce((sum, s) => sum + (s.logs_15m || 0), 0))}</strong></div>
        <div className="kpi"><span className="label">Hata kaydı (15 dk)</span><strong className="num">{errors ? integer(errors.total) + (errors.capped ? "+" : "") : "…"}</strong></div>
      </section>

      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Son hatalar</h2><button type="button" className="link-btn" onClick={() => go("loglar")}>Hepsi →</button></header>
        {errors && errors.items.length === 0 && <p className="faint">Son 15 dakikada hata kaydı yok.</p>}
        {errors && errors.items.length > 0 && (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Saat</th><th>Parça</th><th>Mesaj</th></tr></thead>
            <tbody>{errors.items.slice(0, 5).map((item, index) => (
              <tr key={(item.id || "") + index} className="is-click" onClick={() => go("servis?servis=" + (item.service || ""))}>
                <td className="num time-cell">{formatTime(item.time)}</td><th scope="row">{nameOf[item.service] || item.service}</th><td>{item.body}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="flow-strip" aria-label="Verinin yolu">
        <div className="flow-strip__node">
          <Icon name="store" size={26} />
          <strong>Astronomy Shop</strong>
          <span className="num">{data.service_count} servis · {data.edges.length} bağlantı</span>
        </div>
        <Icon name="arrow-right" size={20} className="flow-strip__arrow" />
        <div className="flow-strip__group">
          {sources.map((source) => {
            const info = data.sources[source.key];
            return (
              <div key={source.key} className="flow-strip__node flow-strip__node--small" title={info?.ok ? "Yanıt veriyor" : info?.detail || "Yanıt yok"}>
                <Icon name={source.icon} size={22} />
                <strong>{source.name}</strong>
                <span>{source.tool}</span>
                <i className={"dot" + (info?.ok ? " is-on" : "")} />
              </div>
            );
          })}
        </div>
        <Icon name="arrow-right" size={20} className="flow-strip__arrow" />
        <div className="flow-strip__node">
          <Icon name="brain" size={26} />
          <strong>RootLens</strong>
          <span>Autoencoder</span>
        </div>
      </section>

      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Kim kimi çağırıyor?</h2></header>
        {data.edges_are_from_real_traces
          ? <DependencyMap nodes={data.services} edges={data.edges} selected={picked} onPick={(name) => { setPicked(picked === name ? null : name); }} />
          : <p className="faint">Jaeger yanıt vermiyor, bağlantılar gösterilemiyor.</p>}
        {picked && <p className="faint">{nameOf[picked] || picked} seçili. <button type="button" className="link-btn" onClick={() => go("servis?servis=" + picked)}>Verilerini aç →</button></p>}
      </section>

      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Parçalar</h2></header>
        <div className="table-wrap"><table className="table sys-table">
          <thead><tr><th>Servis</th><th>Durum</th><th className="num">Hata oranı</th><th /></tr></thead>
          <tbody>{data.services.map((s) => (
            <tr key={s.name} className="is-click" onClick={() => go("servis?servis=" + s.name)} tabIndex={0}
              onKeyDown={(event) => { if (event.key === "Enter") go("servis?servis=" + s.name); }}>
              <th scope="row">{nameOf[s.name] || s.name}{liveEntry?.service === s.name && <small>deneniyor</small>}</th>
              <td><span className={"state-word state-word--" + (s.state === "normal" ? "ok" : s.state === "hata var" ? "bad" : "none")}>{s.state}</span></td>
              <td className={"num" + (s.error_rate > 0.01 ? " is-bad" : "")}>{s.error_rate == null ? "—" : percent(s.error_rate)}</td>
              <td className="sys-table__go"><Icon name="chevron-right" size={16} /></td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
    </>
  );
}
