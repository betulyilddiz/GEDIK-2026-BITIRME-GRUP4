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

const clock = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("tr-TR"); };

/** One log file: each distinct message once with its count (original text), then the original lines on request. */
function Viewer({ file, title }) {
  const [text, setText] = useState("");
  const [view, setView] = useState(null);
  const [summary, setSummary] = useState(null);
  const [raw, setRaw] = useState(false);
  useEffect(() => {
    setSummary(null); setText(""); setRaw(false);
    if (!file) return undefined;
    let alive = true;
    api.logFileSummary(file.path).then((d) => alive && setSummary(d)).catch(() => alive && setSummary({ messages: [] }));
    return () => { alive = false; };
  }, [file?.path]);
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
          {!summary ? <p className="muted">Mesajlar okunuyor…</p> : summary.messages.length > 0 && (
            <div className="table-wrap"><table className="table log-messages">
              <thead><tr><th>Mesaj (orijinal)</th><th className="num">Kaç kez</th><th className="num">İlk</th><th className="num">Son</th></tr></thead>
              <tbody>{summary.messages.map((m) => (
                <tr key={m.level + m.pattern} className="is-click" tabIndex={0} title="Bu mesajın satırlarını göster"
                  onClick={() => { setText(m.example.slice(0, 40)); setRaw(true); }}>
                  <td><span className={"lvl-tag" + (m.level === "ERROR" ? " is-error" : m.level === "WARN" ? " is-warn" : "")}>{m.level}</span> {m.example ? <code>{m.example}</code> : <span className="faint">(bu eski deneyde log metni saklanmamış)</span>}</td>
                  <td className="num">{m.count}</td>
                  <td className="num">{clock(m.first)}</td>
                  <td className="num">{clock(m.last)}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {summary && summary.distinct > summary.messages.length && <p className="faint">En sık {summary.messages.length} mesaj gösteriliyor ({summary.distinct} farklı mesaj).</p>}
          <details className="more" open={raw} onToggle={(e) => setRaw(e.currentTarget.open)}>
          <summary>Satır satır orijinal log</summary>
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
          </details>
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

/**
 * Logs of one experiment as one table: a row per service, the normal period next to the fault period,
 * healthy (INFO) and unhealthy (WARN / ERROR) lines counted apart. Clicking a number shows those original lines below.
 */
export function RunLogs({ runId: pinned, service: focus }) {
  const runs = usePoll(() => api.logRuns(), [], 60000);
  const [runId, setRunId] = useState("");
  const [picked, setPicked] = useState("");
  const list = runs.data?.runs || [];
  const run = list.find((r) => r.id === (pinned || runId)) || (pinned ? null : list[0]);
  const files = useMemo(() => Object.entries(run?.counts || {}).map(([key, count]) => {
    const [period, ...rest] = key.split("/");
    const health = rest.pop().replace(".log", "");
    const folder = rest.join("/");
    const category = folder.split("/")[0];
    const service = folder === "odeme" ? "payment" : folder.split("/")[1];
    return { path: `${run.folder}/${key}`, period, health, category, service, count, name: fileName(category, service), raw: folder === "odeme" || health === "sagliksiz" };
  }), [run]);
  const rows = useMemo(() => {
    const by = {};
    for (const f of files) (by[f.service] ||= { service: f.service, name: f.name, cells: {} }).cells[`${f.period}/${f.health}`] = f;
    const bad = (r) => (r.cells["ariza_donemi/sagliksiz"]?.count || 0);
    return Object.values(by).filter((r) => Object.values(r.cells).some((c) => c.count > 0))
      .sort((a, b) => (b.service === run?.service) - (a.service === run?.service) || (b.service === "payment") - (a.service === "payment") || bad(b) - bad(a) || a.name.localeCompare(b.name));
  }, [files, run?.service]);
  // First view: the chosen (or broken) service, its fault-period errors if it has any.
  const preferred = useMemo(() => {
    const target = focus || run?.service;
    const order = ["ariza_donemi/sagliksiz", "ariza_donemi/saglikli", "normal_donem/sagliksiz", "normal_donem/saglikli"];
    const row = rows.find((r) => r.service === target) || rows[0];
    for (const key of order) if (row?.cells[key]?.count) return row.cells[key].path;
    return "";
  }, [rows, focus, run?.service]);
  const selected = files.find((f) => f.path === (picked || preferred)) || null;

  if (runs.loading) return <LoadingCard lines={4} />;
  if (!list.length || !run) return <EmptyState icon="doc" title="Bu deneyin logları hazırlanıyor" text="Biten her deneyin logları birkaç dakika içinde dosyaya yazılır." />;
  const total = (key) => files.filter((f) => `${f.period}/${f.health}` === key).reduce((s, f) => s + f.count, 0);
  const cell = (row, key, tone) => {
    const f = row.cells[key];
    if (!f || !f.count) return <td className="num faint">0</td>;
    return <td className="num"><button type="button" className={"count-btn" + (tone ? " is-" + tone : "")} aria-pressed={selected?.path === f.path} onClick={() => setPicked(f.path)}>{f.count}</button></td>;
  };
  return (
    <>
      {!pinned && (
        <section className="card card--flat">
          <select className="select" value={run.id} onChange={(e) => { setRunId(e.target.value); setPicked(""); }} aria-label="Deney">
            {list.map((r) => <option key={r.id} value={r.id}>{runLabel(r, true)} · {formatDate(r.started_at)}</option>)}
          </select>
        </section>
      )}
      <Card title="Servislerin logları" icon="doc" headExtra={<span className="faint">sayıya tıkla, o satırlar aşağıda açılır</span>}>
        <p className="faint"><b>Dönem</b> = arızayı açtık mı (normal dönem: önce, arıza dönemi: açıkken) · <b>Sağlıklı / Hatalı</b> = logun kendi seviyesi, servis yazar (INFO / WARN-ERROR). Normal dönemde de birkaç hata olabilir; önemli olan bozulan servisin hatalılarının artması.</p>
        {(() => {
          const row = rows.find((r) => r.service === run.service);
          if (!row) return null;
          const before = row.cells["normal_donem/sagliksiz"]?.count || 0;
          const after = row.cells["ariza_donemi/sagliksiz"]?.count || 0;
          return <p className="plain-line"><b>{row.name}</b> (bozulan servis): hatalı log normal dönemde <b>{before}</b>, arıza döneminde <b>{after}</b>
            {after > before ? " → arıza loglarda görünüyor." : " → bu arıza loglarda görünmüyor; Trace sekmesine bak."}</p>;
        })()}
        <div className="table-wrap"><table className="table log-grid">
          <thead>
            <tr><th rowSpan={2}>Servis</th><th colSpan={2} className="num">Normal dönem</th><th colSpan={2} className="num">Arıza dönemi</th></tr>
            <tr><th className="num">Sağlıklı</th><th className="num">Hatalı</th><th className="num">Sağlıklı</th><th className="num">Hatalı</th></tr>
          </thead>
          <tbody>{rows.map((row) => (
            <tr key={row.service} className={row.service === run.service ? "is-target" : ""}>
              <th scope="row">{row.name}{row.service === run.service && <small className="faint"> · bozulan servis</small>}</th>
              {cell(row, "normal_donem/saglikli")}{cell(row, "normal_donem/sagliksiz", "bad")}
              {cell(row, "ariza_donemi/saglikli")}{cell(row, "ariza_donemi/sagliksiz", "bad")}
            </tr>
          ))}</tbody>
          <tfoot><tr><th>Toplam</th><td className="num">{total("normal_donem/saglikli")}</td><td className="num">{total("normal_donem/sagliksiz")}</td><td className="num">{total("ariza_donemi/saglikli")}</td><td className="num">{total("ariza_donemi/sagliksiz")}</td></tr></tfoot>
        </table></div>
        <p className="faint">Sağlıklı: INFO seviyesindeki loglar. Hatalı: WARN veya ERROR seviyesindeki loglar. Seviye logun kendisinde yazar, değiştirilmez.{run.source === "deney_kaydi" ? " Bu deneyin günleri OpenSearch'ten silinmiş; deneyle saklanan loglar kullanıldı." : ""}</p>
      </Card>
      <Viewer file={selected} title={selected ? `${selected.name} · ${selected.period === "ariza_donemi" ? "arıza dönemi" : "normal dönem"} · ${selected.health === "sagliksiz" ? "hatalı" : "sağlıklı"} loglar` : null} />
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
