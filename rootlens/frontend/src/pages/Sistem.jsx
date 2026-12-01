import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import DependencyMap from "../charts/DependencyMap";
import { formatTime, integer } from "../lib/format";
import { runLabel } from "../lib/labels";
import { serviceCards } from "../lib/plain";
import Icon from "../ui/Icon";
import { serviceIcons } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { useModal } from "../ui/Modal";
import { ServiceListDetail } from "./details";
import { Detail } from "./LogExplorer";

const nameOf = Object.fromEntries(serviceCards.map((card) => [card.key, card.name]));
const order = Object.fromEntries(serviceCards.map((card, index) => [card.key, index]));
const stateTone = (state) => (state === "normal" ? "ok" : state === "hata var" ? "bad" : "warn");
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

function FaultTypes({ name, variants, go, close }) {
  const items = Object.values(variants);
  const to = (path) => close(() => go(path));
  return (
    <div className="stack">
      <p className="plain-sentence">{nameOf[name] || name} servisine şu arızalar uygulanabilir:</p>
      {items.length ? <ul className="plain-list">{items.map((label) => <li key={label}>{label}</li>)}</ul> : <p className="faint">Bu servis için arıza türü tanımlı değil.</p>}
      <div className="row-actions">
        <button type="button" className="btn btn--sm" onClick={() => to("servis?servis=" + name)}>Kayıtları gör</button>
        <button type="button" className="btn btn--sm" onClick={() => to("deney?servis=" + name)}>Deney başlat</button>
      </div>
    </div>
  );
}

/** Overview: four counts, then every real service with its state and the faults that can be applied to it. */
export default function Sistem({ go }) {
  const { runs, liveEntry } = useStudy();
  const { openModal, closeModal } = useModal();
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
  const injectable = ["payment", "cart", "shipping", "ad"];
  const byName = Object.fromEntries(data.services.map((s) => [s.name, s]));
  const lastRun = (runs || []).find((run) => run.phase === "complete" && run.service !== "normal");
  const others = rows.filter((s) => !injectable.includes(s.name));

  return (
    <>
      <h1 className="page-title">Genel Bakış</h1>
      <p className="faint">RootLens, servislerin bozulup bozulmadığını izler ve bozulmanın kaynağını bulur.</p>

      <section className="kpi-row" aria-label="Özet">
        {[["Toplam servis", null, ""], ["Sağlıklı", "normal", " num--ok"], ["Sorunlu", "hata var", " num--bad"], ["Veri alınamayan", "veri yok", " num--warn"]].map(([label, state, tone]) => (
          <button type="button" key={label} className="kpi card-btn"
            onClick={() => openModal({ title: label, icon: "layers", side: true, content: <ServiceListDetail services={state ? data.services.filter((s) => s.state === state) : rows} go={go} close={closeModal} /> })}>
            <span className="label">{label}</span><strong className={"num" + tone}>{state ? count(state) : data.service_count}</strong>
          </button>
        ))}
      </section>

      {data.services.some((s) => s.state !== "normal") && (
        <p className="plain-sentence" role="status">
          {data.services.filter((s) => s.state === "hata var").length > 0 && <>Sorunlu: {data.services.filter((s) => s.state === "hata var").map((s) => nameOf[s.name] || s.name).join(", ")}. </>}
          {data.services.filter((s) => s.state === "veri yok").length > 0 && <>Veri gelmeyen: {data.services.filter((s) => s.state === "veri yok").map((s) => nameOf[s.name] || s.name).join(", ")}.</>}
        </p>
      )}

      <h2 className="section-title">Arıza uygulanabilen servisler</h2>
      <section className="svc-cards" aria-label="Arıza uygulanabilen servisler">
        {injectable.filter((name) => byName[name]).map((name) => {
          const s = byName[name];
          const kinds = Object.keys(faults[name]?.variants || {}).length;
          return (
            <button type="button" key={name} className="svc-card" onClick={() => openModal({ title: nameOf[name] || name, icon: serviceIcons[name] || "layers", side: true, content: <FaultTypes name={name} variants={faults[name]?.variants || {}} go={go} close={closeModal} /> })}>
              <span className="svc-card__top"><Icon name={serviceIcons[name] || "layers"} size={22} /><span className="svc-card__name">{nameOf[name] || name}</span></span>
              <span className={"status status--" + stateTone(s.state)}>{stateWord(s.state)}{s.state === "hata var" && s.error_rate != null ? ` · %${Math.round(s.error_rate * 1000) / 10}` : ""}</span>
              <span className="svc-card__foot"><span>{kinds ? `${kinds} arıza türü` : ""}{liveEntry?.service === name ? " · deneniyor" : ""}</span><span>İncele →</span></span>
            </button>
          );
        })}
      </section>

      {lastRun && (
        <>
          <h2 className="section-title">Son deney</h2>
          <button type="button" className="last-run" onClick={() => go("analiz/" + lastRun.id)}>
            <span className="svc-card__top"><Icon name="flask" size={22} /><span className="svc-card__name">{runLabel(lastRun, true)}</span></span>
            <span className="svc-card__foot"><span className="num">{formatTime(lastRun.completed_at || lastRun.started_at)}</span><span>Yapay zekâ analizini aç →</span></span>
          </button>
        </>
      )}

      <h2 className="section-title">Diğer servisler</h2>
      <section className="chips" aria-label="Diğer servisler">
        {others.map((s) => (
          <button type="button" key={s.name} className="chip-btn" onClick={() => go("servis?servis=" + s.name)}>
            <span className={"status status--" + stateTone(s.state)}>{nameOf[s.name] || s.name}</span>
          </button>
        ))}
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
                onClick={() => openModal({ title: `${nameOf[item.service] || item.service} · hata kaydı`, icon: "doc", side: true, content: <ErrorDetail item={item} runs={runs} /> })}>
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
