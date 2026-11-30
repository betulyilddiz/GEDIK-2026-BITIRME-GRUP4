import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { integer } from "../lib/format";
import { services as injectable } from "../lib/labels";
import { serviceCards } from "../lib/plain";
import { useStudy } from "../state/StudyContext";
import Icon from "../ui/Icon";

const sources = [
  { key: "Prometheus", icon: "gauge", name: "Metrik", tool: "Prometheus" },
  { key: "OpenSearch", icon: "doc", name: "Log", tool: "OpenSearch" },
  { key: "Jaeger", icon: "route", name: "İz", tool: "Jaeger" },
];

/** What RootLens works on: where the data comes from, and every service of the system. */
export default function Sistem({ go }) {
  const { runs, dashboard } = useStudy();
  const [counts, setCounts] = useState(null);
  useEffect(() => { api.logServices({ minutes: 15 }).then((d) => setCounts(d.services)).catch(() => setCounts({})); }, []);

  const status = Object.fromEntries((dashboard?.sources || []).map((s) => [s.name, s.status]));
  const experiments = useMemo(() => {
    const byService = {};
    (runs || []).filter((r) => r.phase === "complete").forEach((r) => { byService[r.service] = (byService[r.service] || 0) + 1; });
    return byService;
  }, [runs]);
  const logTotal = Object.values(counts || {}).reduce((sum, v) => sum + v.total, 0);

  return (
    <>
      <h1 className="page-title">Sistem</h1>

      <section className="flow-strip" aria-label="Verinin yolu">
        <div className="flow-strip__node">
          <Icon name="store" size={26} />
          <strong>Astronomy Shop</strong>
          <span className="num">{serviceCards.length} servis</span>
        </div>
        <Icon name="arrow-right" size={20} className="flow-strip__arrow" />
        <div className="flow-strip__group">
          {sources.map((source) => (
            <div key={source.key} className="flow-strip__node flow-strip__node--small">
              <Icon name={source.icon} size={22} />
              <strong>{source.name}</strong>
              <span>{source.tool}</span>
              <i className={"dot" + (status[source.key] === "connected" ? " is-on" : "")} title={status[source.key] === "connected" ? "Bağlı" : "Bağlı değil"} />
            </div>
          ))}
        </div>
        <Icon name="arrow-right" size={20} className="flow-strip__arrow" />
        <div className="flow-strip__node">
          <Icon name="brain" size={26} />
          <strong>RootLens</strong>
          <span>Autoencoder</span>
        </div>
      </section>

      <section className="panel-plain">
        <header className="panel-plain__head">
          <h2>Servisler</h2>
          <span className="faint num">{integer(logTotal)} log · son 15 dakika</span>
        </header>
        <div className="table-wrap"><table className="table sys-table">
          <thead><tr><th>Servis</th><th className="num">Log</th><th className="num">Hata</th><th>Hata oluşturulabilir</th><th className="num">Deney</th><th /></tr></thead>
          <tbody>{serviceCards.map((card) => {
            const c = counts?.[card.key];
            return (
              <tr key={card.key} className="is-click" onClick={() => go("servis?servis=" + card.key)} tabIndex={0}
                onKeyDown={(event) => { if (event.key === "Enter") go("servis?servis=" + card.key); }}>
                <th scope="row">{card.name}<small>{card.key}</small></th>
                <td className="num">{c ? integer(c.total) : "…"}</td>
                <td className={"num" + (c?.problems ? " is-bad" : "")}>{c ? integer(c.problems) : "…"}</td>
                <td>{injectable[card.key] ? <Icon name="bolt" size={16} title="Hata oluşturulabilir" /> : <span className="faint">—</span>}</td>
                <td className="num">{experiments[card.key] || <span className="faint">—</span>}</td>
                <td className="sys-table__go"><Icon name="chevron-right" size={16} /></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </section>
    </>
  );
}
