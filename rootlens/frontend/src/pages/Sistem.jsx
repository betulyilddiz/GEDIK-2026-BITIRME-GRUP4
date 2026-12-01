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
import ResultCard, { useLatestAnalysis } from "./ResultCard";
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
  const latest = useLatestAnalysis(runs);
  const [state, setState] = useState({ data: null, error: null });
  const [faults, setFaults] = useState({});
  const [pick, setPick] = useState("");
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
  const others = rows.filter((s) => !injectable.includes(s.name));

  return (
    <>
      <h1 className="page-title">Genel Bakış</h1>
      {latest.run ? (
        <ResultCard run={latest.run} title="Son deney"
          actions={<button type="button" className="btn btn--primary btn--sm" onClick={() => go("analiz/" + latest.run.id)}>Analizi aç</button>} />
      ) : latest.done ? <p className="faint">Henüz tamamlanmış arıza deneyi yok.</p> : <p className="faint">Son deney okunuyor…</p>}

      <h2 className="section-title">Şimdiki durum <small className="live-tag">Canlı</small></h2>
      <section className="kpi-row" aria-label="Servis sayıları">
        {[["Toplam servis", null, ""], ["Sağlıklı", "normal", " num--ok"], ["Sorunlu", "hata var", " num--bad"], ["Veri alınamayan", "veri yok", " num--warn"]].map(([label, st, tone]) => (
          <button type="button" key={label} className="kpi card-btn" aria-pressed={pick === label} onClick={() => setPick(pick === label ? "" : label)}>
            <span className="label">{label}</span><strong className={"num" + tone}>{st ? count(st) : data.service_count}</strong>
          </button>
        ))}
      </section>
      {pick && (
        <section className="chips" aria-label={pick}>
          {rows.filter((s) => (pick === "Toplam servis" ? true : s.state === ({ "Sağlıklı": "normal", "Sorunlu": "hata var", "Veri alınamayan": "veri yok" })[pick])).map((s) => (
            <button type="button" key={s.name} className="chip-btn" onClick={() => go("servis?servis=" + s.name)}>
              <span className={"status status--" + stateTone(s.state)}>{nameOf[s.name] || s.name}</span>
            </button>
          ))}
        </section>
      )}
    </>
  );
}
