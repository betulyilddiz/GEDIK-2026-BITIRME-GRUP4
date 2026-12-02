import { useEffect, useMemo, useState } from "react";
import { api, links } from "../api";
import { serviceName } from "../lib/labels";
import { Card, EmptyState, LinkButton, LoadingCard, PageHead, Segmented } from "../ui";

const size = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`);
const healthOptions = [{ value: "saglikli", label: "Sağlıklı (INFO)" }, { value: "sagliksiz", label: "Sağlıksız (WARN / ERROR)" }];

/** The daily log files RootLens writes every minute: payment and every other service apart, healthy and unhealthy apart. */
export default function LogFiles() {
  const [state, setState] = useState({ loading: true });
  const [day, setDay] = useState("");
  const [health, setHealth] = useState("sagliksiz");
  const [picked, setPicked] = useState("");
  const [text, setText] = useState("");
  const [view, setView] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = () => api.logFiles().then((data) => alive && setState({ data })).catch((error) => alive && setState({ error }));
    load();
    const timer = setInterval(load, 30000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const files = state.data?.files || [];
  const days = useMemo(() => [...new Set(files.map((f) => f.day))].sort().reverse(), [files]);
  const current = day || days[0] || "";
  const shown = files.filter((f) => f.day === current && f.health === health);
  const payment = shown.filter((f) => f.category === "odeme");
  const app = shown.filter((f) => f.category !== "odeme").sort((a, b) => b.bytes - a.bytes);
  const selected = shown.find((f) => f.path === picked) || payment[0] || app[0] || null;

  useEffect(() => {
    if (!selected) { setView(null); return undefined; }
    let alive = true;
    const load = () => api.logFileView(selected.path, 200, text).then((data) => alive && setView(data)).catch(() => alive && setView({ lines: [], error: true }));
    setView(null);
    load();
    const timer = setInterval(load, 30000);
    return () => { alive = false; clearInterval(timer); };
  }, [selected?.path, text]); // eslint-disable-line react-hooks/exhaustive-deps

  const head = <PageHead title="Log dosyaları" text="Ödeme ve uygulama içi hareketler · orijinal mesajlar · her dakika güncellenir · zamanlar UTC (Türkiye saati = UTC+3)" />;
  if (state.loading) return <>{head}<LoadingCard lines={4} /></>;
  if (state.error) return <>{head}<EmptyState icon="doc" title="Log dosyaları okunamadı" text={state.error.message} /></>;
  if (!files.length) return <>{head}<EmptyState icon="doc" title="Henüz log dosyası yok" text="RootLens her dakika yeni logları yazar; bir iki dakika sonra tekrar bak." /></>;

  const item = (f) => (
    <li key={f.path}>
      <button type="button" className="logfile" aria-pressed={selected?.path === f.path} onClick={() => setPicked(f.path)}>
        <span className="logfile__name">{f.category === "odeme" ? "Ödeme (payment)" : `${serviceName(f.service)} (${f.service})`}</span>
        <span className="logfile__size">{size(f.bytes)}</span>
      </button>
    </li>
  );

  return (
    <>
      {head}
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
        <p className="faint">Klasör: <code>{state.data.folder}</code> · son yazılan dakika {state.data.until ? new Date(state.data.until).toLocaleTimeString("tr-TR") : "—"} · dosyalar {state.data.keep_days} gün saklanır.</p>
      </section>

      <div className="logfiles">
        <Card title="Dosyalar" icon="doc">
          {!shown.length && <p className="muted">Bu gün ve durum için dosya yok{health === "sagliksiz" ? ": uyarı veya hata kaydı gelmemiş." : "."}</p>}
          {payment.length > 0 && <><p className="kicker">Ödeme hareketleri</p><ul className="logfile-list">{payment.map(item)}</ul></>}
          {app.length > 0 && <><p className="kicker">Uygulama içi hareketler</p><ul className="logfile-list">{app.map(item)}</ul></>}
        </Card>

        <Card title={selected ? (selected.category === "odeme" ? "Ödeme (payment)" : serviceName(selected.service)) : "Dosya seç"} icon="doc"
          headExtra={selected && <span className="row">
            <LinkButton size="sm" icon="download" href={links.logFileDownload(selected.path)}>.log indir</LinkButton>
            {selected.raw && <LinkButton size="sm" icon="download" href={links.logFileDownload(selected.path.replace(/\.log$/, ".jsonl"))}>Orijinal (.jsonl)</LinkButton>}
          </span>}>
          {selected && (
            <>
              <input className="input" type="search" placeholder="Satırlarda ara (ör. failed, trace kimliği)" value={text} onChange={(e) => setText(e.target.value)} aria-label="Satırlarda ara" />
              <p className="faint"><code>{selected.path}</code> · {size(selected.bytes)} · en yeni {view?.lines?.length ?? "…"} satır (en yenisi en altta)</p>
              {!view ? <p className="muted">Okunuyor…</p> : !view.lines.length ? <p className="muted">Satır yok.</p> : (
                <pre className="logfile-view">{view.lines.map((line, i) => {
                  const level = line.split(" | ")[1]?.trim();
                  return <span key={i} className={"logline-raw" + (level === "ERROR" ? " is-error" : level === "WARN" ? " is-warn" : "")}>{line + "\n"}</span>;
                })}</pre>
              )}
            </>
          )}
        </Card>
      </div>
    </>
  );
}
