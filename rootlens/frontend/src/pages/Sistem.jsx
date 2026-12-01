import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import DependencyMap from "../charts/DependencyMap";
import { formatTime, integer } from "../lib/format";
import { runLabel } from "../lib/labels";
import { serviceCards } from "../lib/plain";
import { useStudy } from "../state/StudyContext";
import { useModal } from "../ui/Modal";
import { Detail } from "./LogExplorer";

const nameOf = Object.fromEntries(serviceCards.map((card) => [card.key, card.name]));
const order = Object.fromEntries(serviceCards.map((card, index) => [card.key, index]));
const stateTone = (state) => (state === "normal" ? "ok" : state === "hata var" ? "bad" : "none");
const stateWord = (state) => (state === "normal" ? "Sağlıklı" : state === "hata var" ? "Sorunlu" : "Veri yok");

function ErrorDetail({ item, runs }) {
  const at = new Date(item.time).getTime();
  const during = (runs || []).find((run) => run.started_at && at >= new Date(run.started_at).getTime() && at <= (run.completed_at ? new Date(run.completed_at).getTime() : Date.now()));
  return (
    <div className="stack">
      <p className="plain-sentence">{during ? `Bu kayıt RootLens'in "${runLabel(during, true)}" deneyi sırasında oluştu.` : "Bu saatte RootLens deneyi sürmüyordu: kayıt sistemin kendiliğinden ürettiği bir hata."}</p>
      <Detail item={item} />
    </div>
  );
}

/** Overview: four counts, then every real service with its state and the faults that can be applied to it. */
export default function Sistem({ go }) {
  const { runs, liveEntry } = useStudy();
  const { openModal } = useModal();
  const [state, setState] = useState({ data: null, error: null });
  const [faults, setFaults] = useState({});
  const [showMap, setShowMap] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [errors, setErrors] = useState(null);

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
  useEffect(() => { api.studyOptions().then(setFaults).catch(() => {}); }, []);
  useEffect(() => {
    if (!showErrors) return undefined;
    let alive = true;
    const load = () => api.searchLogs({ level: "error", minutes: 15, limit: 100 })
      .then((d) => { if (alive) setErrors(d.items.filter((item) => !String(item.service || "").startsWith("otelcol"))); })
      .catch(() => alive && setErrors([]));
    load();
    const timer = setInterval(load, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, [showErrors]);

  const data = state.data;
  const rows = useMemo(() => (data ? [...data.services].sort((a, b) => (order[a.name] ?? 99) - (order[b.name] ?? 99)) : []), [data]);
  if (!data) return <><h1 className="page-title">Genel Bakış</h1><p className="faint">{state.error ? state.error.message : "Canlı veri okunuyor…"}</p></>;

  const count = (name) => data.services.filter((s) => s.state === name).length;
  const faultsOf = (name) => Object.values(faults[name]?.variants || {});

  return (
    <>
      <h1 className="page-title">Genel Bakış</h1>
      <p className="faint">RootLens, servislerin bozulduğunu fark eder ve bozulmanın nereden başladığını bulur.</p>

      <section className="kpi-row" aria-label="Özet">
        <div className="kpi"><span className="label">Toplam servis</span><strong className="num">{data.service_count}</strong></div>
        <div className="kpi"><span className="label">Sağlıklı</span><strong className="num">{count("normal")}</strong></div>
        <div className="kpi"><span className="label">Sorunlu</span><strong className="num">{count("hata var")}</strong></div>
        <div className="kpi"><span className="label">Veri alınamayan</span><strong className="num">{count("veri yok")}</strong></div>
      </section>

      <section className="panel-plain">
        <div className="table-wrap"><table className="table sys-table">
          <thead><tr><th>Servis</th><th>Durum</th><th>Uygulanabilir arızalar</th><th /></tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.name}>
              <th scope="row">{nameOf[s.name] || s.name}{liveEntry?.service === s.name && <small>deneniyor</small>}</th>
              <td><span className={"state-word state-word--" + stateTone(s.state)}>{stateWord(s.state)}{s.state === "hata var" && s.error_rate != null ? ` · %${Math.round(s.error_rate * 1000) / 10} hata` : ""}</span></td>
              <td className="faint">{faultsOf(s.name).join(", ") || "—"}</td>
              <td><button type="button" className="btn btn--sm" onClick={() => go("servis?servis=" + s.name)}>İncele</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>

      <details className="fold" onToggle={(event) => event.currentTarget.open && setShowMap(true)}>
        <summary>Servisler birbirini nasıl çağırıyor</summary>
        {showMap && (data.edges_are_from_real_traces
          ? <DependencyMap nodes={data.services} edges={data.edges} onPick={(name) => go("servis?servis=" + name)} />
          : <p className="faint">Jaeger yanıt vermiyor, bağlantılar gösterilemiyor.</p>)}
      </details>

      <details className="fold" onToggle={(event) => setShowErrors(event.currentTarget.open)}>
        <summary>Son 15 dakikadaki hata kayıtları</summary>
        {errors && errors.length === 0 && <p className="faint">Hata kaydı yok.</p>}
        {errors && errors.length > 0 && (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Saat</th><th>Servis</th><th>Mesaj</th></tr></thead>
            <tbody>{errors.slice(0, 8).map((item, index) => (
              <tr key={(item.id || "") + index} className="is-click" tabIndex={0}
                onClick={() => openModal({ title: `${nameOf[item.service] || item.service} · hata kaydı`, icon: "doc", wide: true, content: <ErrorDetail item={item} runs={runs} /> })}>
                <td className="num time-cell">{formatTime(item.time)}</td><th scope="row">{nameOf[item.service] || item.service}</th><td>{item.body}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {errors && errors.length > 8 && <p className="faint num">{integer(errors.length)} kayıttan ilk 8'i.</p>}
      </details>
    </>
  );
}
