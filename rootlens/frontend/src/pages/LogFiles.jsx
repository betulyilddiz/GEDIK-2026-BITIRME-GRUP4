import { useEffect, useMemo, useState } from "react";
import { api, links } from "../api";
import { formatDate } from "../lib/format";
import { runLabel, serviceName } from "../lib/labels";
import { Card, EmptyState, LinkButton, LoadingCard, PageHead, Segmented } from "../ui";

const size = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`);
const healthOptions = [{ value: "sagliksiz", label: "Sağlıksız (WARN / ERROR)" }, { value: "saglikli", label: "Sağlıklı (INFO)" }];
const periodOptions = [{ value: "ariza_donemi", label: "Arıza dönemi" }, { value: "normal_donem", label: "Normal dönem" }];
const modeOptions = [{ value: "deney", label: "Deney logları" }, { value: "gunluk", label: "Günlük loglar" }];

function usePoll(load, deps, every = 30000) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    const run = () => load().then((data) => alive && setState({ data })).catch((error) => alive && setState({ error }));
    run();
    const timer = setInterval(run, every);
    return () => { alive = false; clearInterval(timer); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/** The newest lines of one file, unchanged, with a search box and download links. */
function Viewer({ file, title }) {
  const [text, setText] = useState("");
  const [view, setView] = useState(null);
  useEffect(() => {
    if (!file) { setView(null); return undefined; }
    let alive = true;
    setView(null);
    api.logFileView(file.path, 200, text).then((data) => alive && setView(data)).catch(() => alive && setView({ lines: [] }));
    return () => { alive = false; };
  }, [file?.path, text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card title={title || "Dosya seç"} icon="doc"
      headExtra={file && <span className="row">
        <LinkButton size="sm" icon="download" href={links.logFileDownload(file.path)}>.log indir</LinkButton>
        {file.raw && <LinkButton size="sm" icon="download" href={links.logFileDownload(file.path.replace(/\.log$/, ".jsonl"))}>Orijinal (.jsonl)</LinkButton>}
      </span>}>
      {!file ? <p className="muted">Soldan bir dosya seç.</p> : (
        <>
          <input className="input" type="search" placeholder="Satırlarda ara (ör. failed, trace kimliği)" value={text} onChange={(e) => setText(e.target.value)} aria-label="Satırlarda ara" />
          <p className="faint"><code>{file.path}</code>{file.note ? ` · ${file.note}` : ""} · en yeni {view?.lines?.length ?? "…"} satır (en yenisi en altta) · kalın saat Türkiye saati, devamı dosyadaki orijinal satır (UTC)</p>
          {!view ? <p className="muted">Okunuyor…</p> : !view.lines.length ? <p className="muted">Bu dosyada satır yok.</p> : (
            <pre className="logfile-view">{view.lines.map((line, i) => {
              const level = line.split(" | ")[1]?.trim();
              const stamp = new Date(line.split(" | ")[0]);
              const local = Number.isNaN(stamp.getTime()) ? "" : stamp.toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
              return <span key={i} className={"logline-raw" + (level === "ERROR" ? " is-error" : level === "WARN" ? " is-warn" : "")}>{local && <b className="logline-local">{local}  </b>}{line + "\n"}</span>;
            })}</pre>
          )}
        </>
      )}
    </Card>
  );
}

function FileList({ payment, app, selected, onPick, empty }) {
  const item = (f) => (
    <li key={f.path}>
      <button type="button" className="logfile" aria-pressed={selected?.path === f.path} onClick={() => onPick(f.path)}>
        <span className="logfile__name">{f.name}</span>
        <span className="logfile__size">{f.note}</span>
      </button>
    </li>
  );
  return (
    <Card title="Dosyalar" icon="doc">
      {!payment.length && !app.length && <p className="muted">{empty}</p>}
      {payment.length > 0 && <><p className="kicker">Ödeme hareketleri</p><ul className="logfile-list">{payment.map(item)}</ul></>}
      {app.length > 0 && <><p className="kicker">Uygulama içi hareketler</p><ul className="logfile-list">{app.map(item)}</ul></>}
    </Card>
  );
}

const fileName = (category, service) => (category === "odeme" ? "Ödeme (payment)" : `${serviceName(service)} (${service})`);

/** Logs of one experiment: normal period and fault period apart, payment and every other service apart. */
export function RunLogs({ runId: pinned, service: focus }) {
  const runs = usePoll(() => api.logRuns(), [], 60000);
  const [runId, setRunId] = useState("");
  const [period, setPeriod] = useState("ariza_donemi");
  const [health, setHealth] = useState("sagliksiz");
  const [picked, setPicked] = useState("");
  const list = runs.data?.runs || [];
  const run = list.find((r) => r.id === (pinned || runId)) || (pinned ? null : list[0]);
  const allFiles = useMemo(() => Object.entries(run?.counts || {})
    .map(([key, count]) => {
      const [p, ...rest] = key.split("/");
      const health_ = rest.pop().replace(".log", "");
      const folder = rest.join("/");
      const service = folder === "odeme" ? "payment" : folder.split("/")[1];
      return { path: `${run.folder}/${key}`, period: p, health: health_, category: folder.split("/")[0], service, count,
        name: fileName(folder.split("/")[0], service), note: `${count} satır`, raw: folder === "odeme" || health_ === "sagliksiz" };
    }).filter((f) => f.count > 0), [run]);
  const files = allFiles.filter((f) => f.period === period && f.health === health);
  // Opened for one service (e.g. from the service map): show that service's file, faulty period and unhealthy lines first.
  const [focused, setFocused] = useState("");
  useEffect(() => {
    if (!focus || !run || focused === run.id) return;
    const order = [["ariza_donemi", "sagliksiz"], ["ariza_donemi", "saglikli"], ["normal_donem", "sagliksiz"], ["normal_donem", "saglikli"]];
    for (const [p, h] of order) {
      const hit = allFiles.find((f) => f.service === focus && f.period === p && f.health === h);
      if (hit) { setPeriod(p); setHealth(h); setPicked(hit.path); break; }
    }
    setFocused(run.id);
  }, [focus, run?.id, allFiles]); // eslint-disable-line react-hooks/exhaustive-deps
  const payment = files.filter((f) => f.category === "odeme");
  const app = files.filter((f) => f.category !== "odeme").sort((a, b) => b.count - a.count);
  const selected = files.find((f) => f.path === picked) || payment[0] || app[0] || null;

  if (runs.loading) return <LoadingCard lines={4} />;
  if (!list.length || !run) return <EmptyState icon="doc" title="Bu deneyin logları hazırlanıyor" text="Biten her deneyin logları birkaç dakika içinde dosyaya yazılır." />;
  const total = (p, h) => Object.entries(run.counts).filter(([k]) => k.startsWith(p + "/") && k.endsWith(`/${h}.log`)).reduce((s, [, n]) => s + n, 0);
  return (
    <>
      <section className="card card--flat">
        <div className="row">
          {!pinned && <select className="select" value={run.id} onChange={(e) => { setRunId(e.target.value); setPicked(""); }} aria-label="Deney">
            {list.map((r) => <option key={r.id} value={r.id}>{runLabel(r, true)} · {formatDate(r.started_at)}</option>)}
          </select>}
          <Segmented label="Dönem" value={period} onChange={(v) => { setPeriod(v); setPicked(""); }} options={periodOptions} />
          <Segmented label="Durum" value={health} onChange={(v) => { setHealth(v); setPicked(""); }} options={healthOptions} />
        </div>
        <p className="faint">Sağlıksız kayıt: arıza döneminde <b>{total("ariza_donemi", "sagliksiz")}</b>, normal dönemde <b>{total("normal_donem", "sagliksiz")}</b> satır
          {run.source === "deney_kaydi" ? " · OpenSearch bu günleri silmiş; deneyle saklanan kayıtlar kullanıldı" : ""} · klasör <code>rootlens/log_kayitlari/{run.folder}</code></p>
      </section>
      <div className="logfiles">
        <FileList payment={payment} app={app} selected={selected} onPick={setPicked}
          empty={health === "sagliksiz" ? "Bu dönemde uyarı veya hata seviyesinde log yok." : "Bu dönemde log yok."} />
        <Viewer file={selected} title={selected ? selected.name : null} />
      </div>
    </>
  );
}

/** Logs of every day, written each minute. */
export function DailyLogs() {
  const state = usePoll(() => api.logFiles(), []);
  const [day, setDay] = useState("");
  const [health, setHealth] = useState("sagliksiz");
  const [picked, setPicked] = useState("");
  const all = state.data?.files || [];
  const days = useMemo(() => [...new Set(all.map((f) => f.day))].sort().reverse(), [all]);
  const current = day || days[0] || "";
  const shown = all.filter((f) => f.day === current && f.health === health).map((f) => ({ ...f, name: fileName(f.category, f.service), note: size(f.bytes) }));
  const payment = shown.filter((f) => f.category === "odeme");
  const app = shown.filter((f) => f.category !== "odeme").sort((a, b) => b.bytes - a.bytes);
  const selected = shown.find((f) => f.path === picked) || payment[0] || app[0] || null;
  if (state.loading) return <LoadingCard lines={4} />;
  if (state.error) return <EmptyState icon="doc" title="Log dosyaları okunamadı" text={state.error.message} />;
  return (
    <>
      <section className="card card--flat">
        <div className="row-between">
          <div className="row">
            <select className="select" value={current} onChange={(e) => { setDay(e.target.value); setPicked(""); }} aria-label="Gün">
              {days.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <Segmented label="Durum" value={health} onChange={(v) => { setHealth(v); setPicked(""); }} options={healthOptions} />
          </div>
          <LinkButton icon="download" href={links.exportRecentLogs(60)}>Son 1 saat (zip)</LinkButton>
        </div>
        <p className="faint">Her dakika yazılır · son dakika {state.data?.until ? new Date(state.data.until).toLocaleTimeString("tr-TR") : "—"} · günlük dosyalar {state.data?.keep_days} gün saklanır (deney logları silinmez).</p>
      </section>
      <div className="logfiles">
        <FileList payment={payment} app={app} selected={selected} onPick={setPicked}
          empty={health === "sagliksiz" ? "Bu gün uyarı veya hata seviyesinde log yok." : "Bu gün için dosya yok."} />
        <Viewer file={selected} title={selected ? selected.name : null} />
      </div>
    </>
  );
}

export default function LogFiles() {
  const [mode, setMode] = useState("deney");
  return (
    <>
      <PageHead title="Log dosyaları" text="Orijinal log mesajları · ödeme ve her servis ayrı · sağlıklı ve sağlıksız ayrı · zamanlar UTC (Türkiye saati = UTC+3)"
        actions={<Segmented label="Görünüm" value={mode} onChange={setMode} options={modeOptions} />} />
      {mode === "deney" ? <RunLogs /> : <DailyLogs />}
    </>
  );
}
