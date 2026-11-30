import { useEffect, useMemo, useState } from "react";
import { links } from "../api";
import { formatClock, formatTime, integer, number, percent } from "../lib/format";
import { dataSources, observabilityTools, runLabel, serviceName, sourceByKey } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import LogsView from "./LogsView";
import { Banner, Button, Chip, EmptyState, LoadingCard, PageHead, Segmented } from "../ui";
import Icon from "../ui/Icon";

// The export holds every collected record of a finished run (several MB). Keep only the last one.
let cached = { id: null, data: null };

export const recordsLink = (runId, { source, service, minute } = {}) => {
  const query = new URLSearchParams(Object.entries({ kaynak: source, servis: service, dakika: minute }).filter(([, v]) => v));
  return `sonuc/${runId}/kayitlar${query.size ? "?" + query : ""}`;
};

const metricNames = {
  request_rate: "İstek hızı", error_rate: "Hata hızı", request_latency_ms: "Yanıt süresi",
  payment_success_rate: "Başarılı ödeme hızı", up: "Çalışıyor mu", log_event: "Log kaydı", span_duration_ms: "Çağrı süresi",
};
const unitText = { per_second: "/sn", ms: "ms", boolean: "" };
const severityTone = (text = "") => (/err|fatal|crit/i.test(text) ? "bad" : /warn/i.test(text) ? "mid" : "good");
const severityWord = { bad: "Hata", mid: "Uyarı", good: "Bilgi" };
const spanKinds = { 1: "iç işlem", 2: "gelen çağrı", 3: "giden çağrı", 4: "mesaj gönderme", 5: "mesaj alma" };
const PAGE = 150;

function parse(row) {
  const payload = typeof row.payload === "string" ? JSON.parse(row.payload || "{}") : row.payload || {};
  return { ...row, payload };
}

function useExport(runId) {
  const [state, setState] = useState(() => (cached.id === runId ? { data: cached.data } : { loading: true }));
  useEffect(() => {
    if (!runId) return undefined;
    if (cached.id === runId) { setState({ data: cached.data }); return undefined; }
    let alive = true;
    setState({ loading: true });
    fetch(links.exportRun(runId))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status === 404 ? "running" : "failed"))))
      .then((data) => { cached = { id: runId, data }; if (alive) setState({ data }); })
      .catch((error) => { if (alive) setState({ error }); });
    return () => { alive = false; };
  }, [runId]);
  return state;
}

export default function Records({ go, runId }) {
  const { resultRun: run, selectRun, selectedId } = useStudy();
  useEffect(() => { if (runId && runId !== selectedId) selectRun(runId); }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = new URLSearchParams(location.hash.split("?")[1] || "");
  const [source, setSource] = useState(query.get("kaynak") || "OpenSearch");
  const [service, setService] = useState(query.get("servis") || "");
  const [minute, setMinute] = useState(query.get("dakika") || "");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [stage, setStage] = useState("all");
  const [picked, setPicked] = useState(!!query.get("servis"));
  // Open on the service we broke, unless the link already names one.
  useEffect(() => { if (!picked && run?.service && run.service !== "normal") { setService(run.service); setPicked(true); } }, [run?.service]); // eslint-disable-line react-hooks/exhaustive-deps
  const stageOf = useMemo(() => Object.fromEntries((run?.windows || []).map((w) => [w.start, w.stage])), [run]);
  const groupOf = (start) => (stageOf[start] === "fault" ? "fault" : "healthy");
  const [shown, setShown] = useState(PAGE);
  const exported = useExport(runId || run?.id);

  const minutes = useMemo(() => Object.keys(exported.data?.samples_by_window || {}).sort(), [exported.data]);
  const all = useMemo(() => {
    if (!exported.data) return [];
    return Object.entries(exported.data.samples_by_window)
      .filter(([start]) => !minute || start === minute)
      .flatMap(([start, rows]) => rows.filter((r) => r.source === source).map((r) => ({ ...parse(r), minute: start })));
  }, [exported.data, source, minute]);
  const services = useMemo(() => [...new Set(all.map((r) => r.service))].filter((s) => !observabilityTools.has(s)).sort(), [all]);
  const problem = (r) => (source === "OpenSearch" ? severityTone(r.payload?.document?.severity?.text || r.payload?.document?.severityText) !== "good"
    : source === "Jaeger" ? r.payload?.status?.code === 2 || r.payload?.status?.code === "STATUS_CODE_ERROR" : false);
  const byService = all.filter((r) => !service || r.service === service);
  const rows = byService.filter((r) => (stage === "all" || groupOf(r.minute) === stage) && (!onlyProblems || problem(r)));
  useEffect(() => { setShown(PAGE); }, [source, service, minute, onlyProblems, stage]);

  const back = <button type="button" className="back-link" onClick={() => go(`sonuc/${runId || run?.id || ""}`)}><Icon name="arrow-left" size={16} />Sonuca dön</button>;
  const head = <PageHead title="Ham kayıtlar" text={run ? `${runLabel(run, true)} · RootLens'in topladığı her kayıt` : "RootLens'in topladığı her kayıt"} back={back} />;
  if (exported.loading) return <>{head}<LoadingCard lines={6} /></>;
  if (exported.error) {
    return <>{head}<EmptyState icon="clock" title={exported.error.message === "running" ? "Deney bitince açılır" : "Kayıtlar yüklenemedi"}
      text={exported.error.message === "running" ? "Ham kayıtlar deney tamamlanınca ya da durdurulunca görüntülenebilir." : "Analiz servisine ulaşılamadı."} /></>;
  }

  return (
    <>
      {head}
      <section className="card card--flat stack">
        <div className="row">
          <Segmented label="Veri türü" value={source} onChange={setSource}
            options={dataSources.map((s) => ({ value: s.key, label: s.plain }))} />
          <select className="select" value={service} onChange={(e) => setService(e.target.value)} aria-label="Servis">
            <option value="">Tüm servisler</option>
            {services.map((s) => <option key={s} value={s}>{serviceName(s)}</option>)}
          </select>
          <select className="select" value={minute} onChange={(e) => setMinute(e.target.value)} aria-label="Dakika">
            <option value="">Tüm dakikalar</option>
            {minutes.map((m) => <option key={m} value={m}>{formatClock(m)}</option>)}
          </select>
          <Segmented label="Dönem" value={stage} onChange={setStage} options={[{ value: "all", label: "Hepsi" }, { value: "healthy", label: "Sağlıklı" }, { value: "fault", label: "Arıza" }]} />
          {source !== "Prometheus" && (
            <label className="toggle"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
              Yalnız sorunlular</label>
          )}
        </div>
        <SourceExplainer source={source} />
      </section>

      {source === "OpenSearch" && <LogsView runId={runId || run?.id} service={service} group={stage} minute={minute} onlyProblems={onlyProblems} />}
      {source !== "OpenSearch" && <SideBySide source={source} rows={byService} groupOf={groupOf} stageKnown={Object.keys(stageOf).length > 0} service={service} />}

      {source !== "OpenSearch" && <section className="card card--flat stack">
        <div className="row-between"><h2 className="card__title">{integer(rows.length)} {source === "OpenSearch" ? "log kaydı" : source === "Jaeger" ? "çağrı izi" : "ölçüm"}</h2>
          {rows.length > shown && <span className="faint">İlk {shown} tanesi gösteriliyor</span>}</div>
        {!rows.length ? <p className="muted">Bu filtreye uyan kayıt yok.</p> : (
          <div className="table-wrap"><table className="table records">
            {source === "OpenSearch" && <LogRows rows={rows.slice(0, shown)} />}
            {source === "Jaeger" && <SpanRows rows={rows.slice(0, shown)} />}
            {source === "Prometheus" && <MetricRows rows={rows.slice(0, shown)} />}
          </table></div>
        )}
        {rows.length > shown && <Button onClick={() => setShown(shown + PAGE)}>{PAGE} tane daha göster</Button>}
      </section>}
    </>
  );
}

function SourceExplainer({ source }) {
  const info = sourceByKey[source];
  const text = {
    OpenSearch: "Log, bir servisin çalışırken yazdığı kısa nottur (“ödeme alındı”, “kart reddedildi” gibi). Her notun bir zamanı ve önem seviyesi vardır: bilgi, uyarı ya da hata. RootLens analizde notların metnini değil, dakikada kaç not geldiğini ve kaçının uyarı/hata olduğunu sayar; metinleri bu sayfada olduğu gibi okuyabilirsin.",
    Jaeger: "Çağrı izi, bir isteğin servisler arasındaki yolculuğudur. Her satır bir adımdır: hangi servis, ne kadar sürdü, hata verdi mi. Aynı iz kimliğine sahip satırlar aynı müşteri isteğine aittir.",
    Prometheus: "Sayılar, her servisin dakikalık özetidir: saniyede kaç istek geldi, kaçı hata verdi, ortalama kaç milisaniye sürdü.",
  }[source];
  return <Banner tone="accent" icon={info.icon}><strong>{info.plain} ({info.tech}, {info.tool}):</strong> {text}</Banner>;
}

const isProblem = (source, r) => (source === "OpenSearch" ? severityTone(r.payload?.document?.severity?.text || r.payload?.document?.severityText) !== "good"
  : source === "Jaeger" ? r.payload?.status?.code === 2 || r.payload?.status?.code === "STATUS_CODE_ERROR" : false);

/** Healthy minutes and fault minutes of the chosen service, side by side. */
function SideBySide({ source, rows, groupOf, stageKnown, service }) {
  if (!stageKnown) return null;
  const build = (group) => {
    const own = rows.filter((r) => groupOf(r.minute) === group);
    const minutes = new Set(own.map((r) => r.minute)).size;
    const bad = own.filter((r) => isProblem(source, r)).length;
    const errorRates = own.filter((r) => r.metric === "error_rate").map((r) => r.value);
    return { total: own.length, minutes, bad, perMinute: minutes ? own.length / minutes : null,
      meanError: errorRates.length ? errorRates.reduce((a, b) => a + b, 0) / errorRates.length : null };
  };
  const columns = [["healthy", "Sağlıklıyken", "good"], ["fault", "Bozukken", "bad"]].map(([key, title, tone]) => ({ key, title, tone, d: build(key) }));
  const unit = source === "OpenSearch" ? "log kaydı" : source === "Jaeger" ? "çağrı izi" : "ölçüm";
  const problemWord = source === "OpenSearch" ? "uyarı veya hata logu" : "hatalı çağrı";
  return (
    <section className="card card--flat stack">
      <h2 className="card__title">{service ? serviceName(service) : "Tüm servisler"}: sağlıklı ve bozuk yan yana</h2>
      <div className="stage-compare">
        {columns.map(({ key, title, tone, d }) => (
          <section key={key} className={`stage-compare__col tone-${tone}`}>
            <header><Chip tone={tone}>{title}</Chip><small>{d.minutes} dakika</small></header>
            <ul className="stage-compare__rows">
              <li><span>Toplam</span><b className="num">{integer(d.total)}</b><small>{unit}</small></li>
              <li><span>Dakikada ortalama</span><b className="num">{d.perMinute == null ? "—" : number(d.perMinute)}</b><small>{unit}</small></li>
              {source !== "Prometheus" && <li><span>{problemWord}</span><b className="num">{integer(d.bad)}</b><small>{d.total ? percent(d.bad / d.total) : "—"}</small></li>}
              {source === "Prometheus" && <li><span>Hata hızı (ortalama)</span><b className="num">{d.meanError == null ? "—" : number(d.meanError)}</b><small>/sn</small></li>}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

function LogRows({ rows }) {
  return (
    <>
      <thead><tr><th>Saat</th><th>Servis</th><th>Seviye</th><th>Depo</th><th>Kayıt no</th></tr></thead>
      <tbody>{rows.map((r, i) => {
        const doc = r.payload?.document || {};
        const level = doc.severity?.text || doc.severityText || "—";
        const tone = severityTone(level);
        return (
          <tr key={r.payload?.id || i}>
            <td className="num">{formatTime(doc["@timestamp"] || r.minute)}</td>
            <th scope="row">{serviceName(r.service)}</th>
            <td><Chip tone={tone}>{severityWord[tone]} · {level}</Chip></td>
            <td className="note">{r.payload?.index || "—"}</td>
            <td><code>{(r.payload?.id || "").slice(0, 12)}</code></td>
          </tr>
        );
      })}</tbody>
    </>
  );
}

function SpanRows({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.value || 0));
  return (
    <>
      <thead><tr><th>Saat</th><th>Servis</th><th>Tür</th><th>Süre</th><th>Durum</th><th>İz</th></tr></thead>
      <tbody>{rows.map((r, i) => {
        const p = r.payload || {};
        const failed = p.status?.code === 2 || p.status?.code === "STATUS_CODE_ERROR";
        const started = p.start_time_unix_nano ? new Date(Number(BigInt(p.start_time_unix_nano) / 1000000n)).toISOString() : r.minute;
        return (
          <tr key={(p.span_id || "") + i}>
            <td className="num">{formatTime(started)}</td>
            <th scope="row">{serviceName(r.service)}</th>
            <td className="note">{p.name || spanKinds[p.kind] || "—"}</td>
            <td><span className="records__dur"><span style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} className={failed ? "is-bad" : ""} /></span><span className="num">{number(r.value)} ms</span></td>
            <td><Chip tone={failed ? "bad" : "good"}>{failed ? "Hatalı" : "Başarılı"}</Chip></td>
            <td>{p.trace_id ? <a href={`http://localhost:8080/jaeger/ui/trace/${p.trace_id}`} target="_blank" rel="noreferrer" title="Jaeger'de aç"><code>{p.trace_id.slice(0, 10)}</code> <Icon name="external" size={13} /></a> : "—"}</td>
          </tr>
        );
      })}</tbody>
    </>
  );
}

function MetricRows({ rows }) {
  return (
    <>
      <thead><tr><th>Dakika</th><th>Servis</th><th>Ölçüm</th><th className="num">Değer</th></tr></thead>
      <tbody>{rows.map((r, i) => (
        <tr key={i}>
          <td className="num">{formatClock(r.minute)}</td>
          <th scope="row">{serviceName(r.service)}</th>
          <td>{metricNames[r.metric] || r.metric} <span className="note">({r.metric})</span></td>
          <td className="num">{r.metric === "up" ? (r.value ? "Evet" : "Hayır") : `${number(r.value)} ${unitText[r.unit] ?? r.unit ?? ""}`}</td>
        </tr>
      ))}</tbody>
    </>
  );
}

