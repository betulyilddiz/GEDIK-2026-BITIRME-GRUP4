import { useEffect, useState } from "react";
import { api } from "../api";
import { duration, formatDate, formatClock, integer, percent } from "../lib/format";
import { useStudy } from "../state/StudyContext";
import { LiveTraces } from "./LivePanel";

const status = { pending: "bekliyor", running: "çalışıyor", done: "bitti", failed: "başarısız", cancelled: "durduruldu" };
const label = (item) => `${item.service === "normal" ? "Normal (arızasız)" : item.service} · ${item.fault_variant}`;

function useQueue() {
  const [state, setState] = useState({ data: null, error: null });
  const refresh = () => api.queue().then((data) => setState({ data, error: null })).catch((error) => setState((c) => ({ ...c, error })));
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 4000);
    return () => clearInterval(timer);
  }, []);
  return [state, refresh];
}

/** Counters of the running experiment: configured vs observed fault rate, successful and failed requests. */
function LiveCounters({ runId, service }) {
  const [stats, setStats] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => api.faultStats(runId).then((data) => alive && setStats(data)).catch(() => {});
    load();
    const timer = setInterval(load, 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [runId]);
  if (!stats) return null;
  return (
    <section className="panel-plain">
      <header className="panel-plain__head"><h2>Şu anki deney sayaçları</h2><span className="faint">{stats.operation || service} işlemi · her dakika güncellenir</span></header>
      <dl className="counters">
        <div><dt>Toplam istek</dt><dd className="num">{integer(stats.requests)}</dd></div>
        <div><dt>Başarılı</dt><dd className="num">{integer(stats.success)}</dd></div>
        <div><dt>Başarısız</dt><dd className="num">{integer(stats.failed)}</dd></div>
        <div><dt>Ayarlanan hata oranı</dt><dd className="num">{stats.configured_rate == null ? "—" : percent(stats.configured_rate)}</dd></div>
        <div><dt>Gözlenen hata oranı</dt><dd className="num">{stats.observed_rate == null ? "—" : percent(stats.observed_rate)}</dd></div>
      </dl>
      <p className="faint">{stats.note}</p>
      <h3 className="sub-title">Canlı hatalı istekler (Jaeger)</h3>
      <LiveTraces service={service} initialFailed />
    </section>
  );
}

/** Automatic experiments: pick scenarios once, the server runs them one after another, even if this page is closed. */
export default function QueuePanel() {
  const [{ data, error }, refresh] = useQueue();
  const { liveEntry } = useStudy();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [repeats, setRepeats] = useState(3);
  const act = async (call) => {
    setBusy(true); setMessage("");
    try { await call(); await refresh(); } catch (failure) { setMessage(failure.message); } finally { setBusy(false); }
  };
  if (error && !data) return <p className="faint">{error.message}</p>;
  if (!data) return null;
  const active = data.running + data.pending > 0;
  const current = data.current;
  return (
    <>
      <section className="panel-plain">
        <header className="panel-plain__head"><h2>Otomatik deney kuyruğu</h2>
          <span className="faint num">{data.done + data.failed + data.cancelled} / {data.total} tamamlandı</span></header>
        {data.total > 0 && (
          <div className="queue-progress">
            <progress max="100" value={Math.round(data.progress * 100)} aria-label="Kuyruk ilerlemesi" />
            <span className="num">%{Math.round(data.progress * 100)}</span>
            <span className="faint num">{active ? `kalan ≈ ${duration(data.remaining_minutes * 60)}` : "bitti"}{data.paused ? " · duraklatıldı" : ""}</span>
          </div>
        )}
        {data.last_error && <p className="faint">Son uyarı: {data.last_error}</p>}
        {message && <p className="faint">{message}</p>}
        <div className="queue-actions">
          <label className="faint">Tekrar <select value={repeats} onChange={(event) => setRepeats(Number(event.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></label>
          <button type="button" className="btn" disabled={busy || !!liveEntry} onClick={() => act(() => api.queueAdd({ scope: "all", repeats }))}>Tüm senaryoları kuyruğa ekle</button>
          {data.paused
            ? <button type="button" className="btn" disabled={busy} onClick={() => act(() => api.queueAct("resume"))}>Devam et</button>
            : <button type="button" className="btn" disabled={busy || !active} onClick={() => act(() => api.queueAct("pause"))}>Duraklat</button>}
          <button type="button" className="btn btn--quiet" disabled={busy || !active} onClick={() => window.confirm("Kuyruk durdurulsun mu? Çalışan deney iptal edilir, arıza geri alınır.") && act(() => api.queueAct("stop"))}>Durdur</button>
        </div>
        {current && <p className="num">Şu an: <b>{label(current)}</b>{current.stage ? ` · ${current.stage}` : ""} · başladı {formatClock(current.started_at)}</p>}
        {data.items.length > 0 && (
          <details>
            <summary>Tüm sıra ({data.items.length})</summary>
            <div className="table-wrap"><table className="table">
              <thead><tr><th>#</th><th>Senaryo</th><th>Durum</th><th>Başladı</th></tr></thead>
              <tbody>{data.items.map((item) => (
                <tr key={item.id}><td className="num">{item.seq}</td><th scope="row">{label(item)}</th>
                  <td>{status[item.status] || item.status}{item.error ? <small className="faint"> · {item.error}</small> : null}</td>
                  <td className="num">{item.started_at ? formatDate(item.started_at) : "—"}</td></tr>
              ))}</tbody>
            </table></div>
          </details>
        )}
        <p className="faint">Gecikme (netem) senaryosu elle koşulur; kuyruğa alınamaz.</p>
      </section>
      {current?.run_id && <LiveCounters runId={current.run_id} service={current.service === "normal" ? "checkout" : current.service} />}
    </>
  );
}
