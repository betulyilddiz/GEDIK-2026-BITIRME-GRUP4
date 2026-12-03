import { useEffect, useMemo, useState } from "react";
import Donut from "../charts/Donut";
import { api, links } from "../api";
import { formatClock, formatTime, integer, number, percent } from "../lib/format";
import { dataSources, observabilityTools, runLabel, serviceName, sourceByKey } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, Card, Chip, EmptyState, LinkButton, LoadingCard, PageHead, Segmented } from "../ui";
import Icon from "../ui/Icon";
import { RunLogs } from "./LogFiles";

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
  const [rawOpen, setRawOpen] = useState(false);
  const [service, setService] = useState(query.get("servis") || "");
  const [minute, setMinute] = useState(query.get("dakika") || "");
  const [onlyProblems, setOnlyProblems] = useState(false);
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
  const rows = all.filter((r) => (!service || r.service === service) && (!onlyProblems || problem(r)));
  useEffect(() => { setShown(PAGE); }, [source, service, minute, onlyProblems]);

  const back = <button type="button" className="back-link" onClick={() => go(`sonuc/${runId || run?.id || ""}`)}><Icon name="arrow-left" size={16} />Sonuca dön</button>;
  const head = <PageHead title="Ham veriler" text={run ? `${runLabel(run, true)} · loglar, metrikler ve trace` : "Loglar, metrikler ve trace"} back={back} />;
  if (exported.loading) return <>{head}<LoadingCard lines={6} /></>;
  if (exported.error) {
    return <>{head}<EmptyState icon="clock" title={exported.error.message === "running" ? "Deney bitince açılır" : "Kayıtlar yüklenemedi"}
      text={exported.error.message === "running" ? "Kayıtlar deney tamamlanınca ya da durdurulunca görüntülenebilir." : "Analiz servisine ulaşılamadı."} /></>;
  }

  return (
    <>
      {head}
      <section className="card card--flat">
        <div className="row-between">
          <Segmented label="Kayıt türü" value={source} onChange={setSource} options={kinds} />
          {(runId || run?.id) && <LinkButton icon="download" href={links.exportLogs(runId || run.id)}>Bu deneyin logları (zip)</LinkButton>}
        </div>
      </section>
      {source === "OpenSearch" ? <RunLogs runId={runId || run?.id} service={service} /> : <>
      <PeriodGrid runId={runId || run?.id} source={source} target={run?.service}
        onPick={(svc) => { setService(svc); setOnlyProblems(true); setRawOpen(true); }} />
      <details className="more" open={rawOpen} onToggle={(e) => setRawOpen(e.currentTarget.open)}>
      <summary>Tüm satırlar (filtrelenebilir)</summary>
      <section className="card card--flat stack">
        <div className="row">
          <select className="select" value={service} onChange={(e) => setService(e.target.value)} aria-label="Servis">
            <option value="">Tüm servisler</option>
            {services.map((s) => <option key={s} value={s}>{serviceName(s)}</option>)}
          </select>
          <select className="select" value={minute} onChange={(e) => setMinute(e.target.value)} aria-label="Dakika">
            <option value="">Tüm dakikalar</option>
            {minutes.map((m) => <option key={m} value={m}>{formatClock(m)}</option>)}
          </select>
          {source !== "Prometheus" && (
            <label className="toggle"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
              Yalnız sorunlular</label>
          )}
        </div>
        <SourceExplainer source={source} />
      </section>

      <Summary source={source} rows={rows} />

      <section className="card card--flat stack">
        <div className="row-between"><h2 className="card__title">{integer(rows.length)} {source === "OpenSearch" ? "log kaydı" : source === "Jaeger" ? "trace" : "ölçüm"}</h2>
          {rows.length > shown && <span className="faint">İlk {shown} tanesi gösteriliyor</span>}</div>
        {!rows.length ? <p className="muted">Bu filtreye uyan kayıt yok.</p> : (
          <div className="table-wrap"><table className="table records">
            {source === "OpenSearch" && <LogRows rows={rows.slice(0, shown)} />}
            {source === "Jaeger" && <SpanRows rows={rows.slice(0, shown)} />}
            {source === "Prometheus" && <MetricRows rows={rows.slice(0, shown)} />}
          </table></div>
        )}
        {rows.length > shown && <Button onClick={() => setShown(shown + PAGE)}>{PAGE} tane daha göster</Button>}
      </section>
      </details>
      </>}
    </>
  );
}

const kinds = [{ value: "OpenSearch", label: "Loglar" }, { value: "Prometheus", label: "Metrikler" }, { value: "Jaeger", label: "Trace" }];

function SourceExplainer({ source }) {
  const info = sourceByKey[source];
  const text = {
    OpenSearch: "Log, bir servisin çalışırken yazdığı kısa nottur (“ödeme alındı”, “kart reddedildi” gibi). Her notun bir zamanı ve önem seviyesi vardır: bilgi, uyarı ya da hata. RootLens notların metnini değil, dakikada kaç not geldiğini ve kaçının uyarı/hata olduğunu kullanır.",
    Jaeger: "Trace, bir isteğin servisler arasındaki yolculuğudur. Her satır bir adımdır: hangi servis, ne kadar sürdü, hata verdi mi. Aynı iz kimliğine sahip satırlar aynı müşteri isteğine aittir.",
    Prometheus: "Metrikler, her servisin dakikalık özetidir: saniyede kaç istek geldi, kaçı hata verdi, ortalama kaç milisaniye sürdü.",
  }[source];
  return <Banner tone="accent" icon={info.icon}><strong>{info.plain} ({info.tech}, {info.tool}):</strong> {text}</Banner>;
}

function Summary({ source, rows }) {
  if (source === "OpenSearch") {
    const counts = { good: 0, mid: 0, bad: 0 };
    rows.forEach((r) => { counts[severityTone(r.payload?.document?.severity?.text || r.payload?.document?.severityText)] += 1; });
    return (
      <section className="card card--flat"><h2 className="card__title">Önem seviyesi</h2>
        <Donut label="Log önem seviyeleri" centerLabel="log" size={160} thickness={24} data={[
          { key: "good", label: "Bilgi", value: counts.good, color: "var(--series-1)" },
          { key: "mid", label: "Uyarı", value: counts.mid, color: "var(--mid)" },
          { key: "bad", label: "Hata", value: counts.bad, color: "var(--bad)" },
        ]} />
      </section>
    );
  }
  if (source === "Jaeger") {
    const errors = rows.filter((r) => r.payload?.status?.code === 2 || r.payload?.status?.code === "STATUS_CODE_ERROR").length;
    const durations = rows.map((r) => r.value).sort((a, b) => a - b);
    const median = durations.length ? durations[Math.floor(durations.length / 2)] : null;
    return (
      <section className="card card--flat"><h2 className="card__title">Çağrıların durumu</h2>
        <div className="row" style={{ gap: 32 }}>
          <Donut label="Çağrı durumu" centerLabel="çağrı" size={160} thickness={24} data={[
            { key: "ok", label: "Başarılı", value: rows.length - errors, color: "var(--good)" },
            { key: "err", label: "Hatalı", value: errors, color: "var(--bad)" },
          ]} />
          <div className="facts" style={{ flex: "1 1 220px" }}>
            <div className="fact"><small>Hatalı çağrı oranı</small><strong className="num">{percent(rows.length ? errors / rows.length : null)}</strong></div>
            <div className="fact"><small>Ortanca süre</small><strong className="num">{median == null ? "—" : `${number(median)} ms`}</strong></div>
            <div className="fact"><small>En uzun süre</small><strong className="num">{durations.length ? `${number(durations.at(-1))} ms` : "—"}</strong></div>
          </div>
        </div>
      </section>
    );
  }
  return null;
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


const metricCols = [["request_rate", "İstek hızı", "istek/sn"], ["error_rate", "Hata hızı", "hata/sn"], ["request_latency_ms", "Yanıt süresi", "ms"]];

/** Traces or metrics of one experiment as one table: a row per service, the normal period next to the fault period. */
function PeriodGrid({ runId, source, target, onPick }) {
  const [data, setData] = useState(null);
  const [stats, setStats] = useState(null);
  useEffect(() => {
    let alive = true;
    setData(null);
    api.samples(runId, { source, limit: 1 }).then((d) => alive && setData(d)).catch(() => alive && setData({ available: false }));
    if (source === "Jaeger") api.faultStats(runId).then((d) => alive && setStats(d)).catch(() => {});
    return () => { alive = false; };
  }, [runId, source]);
  if (!data) return <LoadingCard lines={4} />;
  if (!data.available) return <EmptyState icon="doc" title="Bu deneyde kayıt yok" text={data.reason || ""} />;
  const order = (a, b) => (b === target) - (a === target) || serviceName(a).localeCompare(serviceName(b));
  const fmt = (v) => (v == null ? "—" : number(v));
  if (source === "Jaeger") {
    const rows = Object.entries(data.by_service || {}).filter(([s]) => s && !observabilityTools.has(s)).sort(([a], [b]) => order(a, b));
    const t = data.by_service?.[target];
    return (
      <Card title="Servislerin trace kayıtları" icon="route" headExtra={<span className="faint">hatalı sayısına tıkla, o trace satırları aşağıda açılır</span>}>
        {stats?.operation ? (
          <p className="plain-line">Arızanın uygulandığı işlem <b>{serviceName(target)} · {stats.operation}</b>: arıza döneminde <b>{stats.requests}</b> istekten <b>{stats.failed}</b> tanesi hatalı
            {stats.observed_rate != null ? ` (gerçekleşen %${Math.round(stats.observed_rate * 100)}` : " ("}{stats.configured_rate != null ? `, ayarlanan %${Math.round(stats.configured_rate * 100)})` : ")"}
            {stats.effective === false ? " → arıza gerçekten uygulanamadı; bu deney hesaba katılmadı."
              : stats.failed > 0 ? " → arıza trace kayıtlarında görünüyor."
              : stats.requests === 0 ? " → bu işlem arıza döneminde hiç kayıt bırakmadı (servis yanıt vermedi ya da çağrılmadı); hata, onu çağıran servislerin trace kayıtlarında görünür."
              : stats.configured_rate == null ? " → bu arıza hata değil yavaşlama üretir; yanıt süresi için Metrikler sekmesine bak."
              : " → bu deneyde hatalı istek görülmedi."}</p>
        ) : t && <p className="plain-line"><b>{serviceName(target)}</b> (bozulan servis): hatalı trace normal dönemde <b>{t.healthy.failed}</b>, arıza döneminde <b>{t.fault.failed}</b>
          {t.fault.failed > t.healthy.failed ? " → arıza trace kayıtlarında görünüyor." : " → bu arıza trace kayıtlarında belirgin değil."}</p>}
        <div className="table-wrap"><table className="table log-grid">
          <thead>
            <tr><th rowSpan={2}>Servis</th><th colSpan={2} className="num">Normal dönem</th><th colSpan={2} className="num">Arıza dönemi</th></tr>
            <tr><th className="num">İstek (trace)</th><th className="num">Hatalı</th><th className="num">İstek (trace)</th><th className="num">Hatalı</th></tr>
          </thead>
          <tbody>{rows.map(([service, c]) => (
            <tr key={service} className={service === target ? "is-target" : ""}>
              <th scope="row">{serviceName(service)}{service === target && <small className="faint"> · bozulan servis</small>}</th>
              <td className="num">{c.healthy.total}</td>
              <td className="num">{c.healthy.failed ? <button type="button" className="count-btn is-bad" onClick={() => onPick(service)}>{c.healthy.failed}</button> : <span className="faint">0</span>}</td>
              <td className="num">{c.fault.total}</td>
              <td className="num">{c.fault.failed ? <button type="button" className="count-btn is-bad" onClick={() => onPick(service)}>{c.fault.failed}</button> : <span className="faint">0</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <p className="faint">Her trace bir isteğin servisler arasındaki yoludur; sayılar farklı trace sayısıdır. Hatalı: o serviste hata durumuyla biten trace. Deneyle kaydedilen trace örnekleri sayılır (Jaeger her isteği saklamaz).</p>
      </Card>
    );
  }
  const rows = Object.entries(data.metrics || {}).filter(([s]) => s && !observabilityTools.has(s)).sort(([a], [b]) => order(a, b));
  const up = (m) => m && m.healthy != null && m.fault != null && m.fault > m.healthy * 1.5 + 0.01;
  return (
    <Card title="Servislerin metrikleri" icon="gauge" headExtra={<span className="faint">her hücre: normal dönem → arıza dönemi (dakika ortalaması)</span>}>
      <div className="table-wrap"><table className="table log-grid">
        <thead><tr><th>Servis</th>{metricCols.map(([k, label, unit]) => <th key={k} className="num">{label} <small className="faint">({unit})</small></th>)}</tr></thead>
        <tbody>{rows.map(([service, m]) => (
          <tr key={service} className={service === target ? "is-target" : ""}>
            <th scope="row">{serviceName(service)}{service === target && <small className="faint"> · bozulan servis</small>}</th>
            {metricCols.map(([k]) => <td key={k} className={"num" + (up(m[k]) ? " is-up" : "")}>{fmt(m[k]?.healthy)} → <b>{fmt(m[k]?.fault)}</b>{k === "request_latency_ms" && Math.max(m[k]?.healthy ?? 0, m[k]?.fault ?? 0) > 10000 ? " *" : ""}</td>)}
          </tr>
        ))}</tbody>
      </table></div>
      <p className="faint">Kırmızı: arıza döneminde belirgin artış (1,5 katından fazla). Değerler Prometheus'tan olduğu gibi alınır.
        {rows.some(([, m]) => Math.max(m.request_latency_ms?.healthy ?? 0, m.request_latency_ms?.fault ?? 0) > 10000) && " * 10 saniyeden uzun ortalama: servisin uzun süre açık kalan bağlantıları (ör. sağlık kontrolü akışı) ortalamayı büyütüyor; tek tek isteklerin süresi değildir."}</p>
    </Card>
  );
}
