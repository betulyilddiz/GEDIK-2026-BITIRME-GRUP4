import { useEffect, useState, useRef } from "react";
import "./study.css";

const services = { payment: "Ödeme", cart: "Sepet", ad: "Reklam", shipping: "Kargo", normal: "Normal çalışma" };
const presets = {
 payment: { variants: {"25%": "%25 hata", "50%": "%50 hata", "100%": "%100 hata", latency: "Yavaşlatma · ağ gecikmesi (elle)", unreachable: "Erişilemez · servis çökmesi benzetimi"}, default: "100%", note: "Ödeme çağrıları başarısız olur veya yavaşlar; sipariş akışına etkisi izlenir. Yavaşlatma ODEME-YAVASLAT.cmd ile elle uygulanır." },
 normal: { variants: {none: "Arıza uygulanmaz"}, default: "none", note: "Arıza açmadan aynı ölçüm yapılır. Tüm servisler normal kabul edilir; yöntemlerin yanlış alarm oranını ölçer." },
 cart: { variants: {"25%": "%25 boşaltma hatası", "50%": "%50 boşaltma hatası", "100%": "%100 boşaltma hatası"}, default: "100%", note: "Yalnız sepeti boşaltma işlemi etkilenir; görüntüleme ve ürün ekleme etkilenmez." },
 ad: { variants: {on: "Rastlantısal hata (~%10)", highcpu: "Yüksek CPU · kaynak darboğazı"}, default: "on", note: "Rastlantısal hata: çağrı başına ~%10 olasılık, her dakikada garanti yok. Yüksek CPU: reklam servisi yavaşlar (kaynak darboğazı)." },
 shipping: { variants: {"5sec": "5 saniye gecikme", "10sec": "10 saniye gecikme"}, default: "5sec", note: "Yalnız ABD dışı gönderimler yavaşlar. Bu trafik yoksa etki gözlenmez." },
};
const serviceNames = { payment: "Ödeme", cart: "Sepet", checkout: "Siparişi tamamlama", currency: "Döviz", email: "E-posta", shipping: "Kargo", "product-catalog": "Ürün kataloğu", recommendation: "Öneri", ad: "Reklam", frontend: "Mağaza arayüzü", "frontend-proxy": "Mağaza giriş servisi", "image-provider": "Ürün görselleri", quote: "Fiyat teklifi", accounting: "Muhasebe", "fraud-detection": "Dolandırıcılık tespiti", kafka: "Sipariş kuyruğu (Kafka)", flagd: "Özellik bayrakları", "flagd-ui": "Bayrak paneli", "telemetry-docs": "Telemetri belgeleri", "load-generator": "Yük üreteci · analiz dışı", "frontend-web": "Kullanıcı tarayıcısı · analiz dışı" };
// Observability tools report about themselves; they are not shop services.
const observabilityTools = new Set(["jaeger", "otelcol-contrib", "otel-collector", "prometheus", "grafana", "opensearch"]);
const runLabel = item => {
  const variant = presets[item.service]?.variants?.[item.fault_variant] || item.fault_variant || "";
  return `${services[item.service] || item.service}${variant && item.service !== "normal" ? " · " + variant : ""}${item.load_profile === "high" ? " · yüksek yük" : ""}`;
};
const serviceTitle = name => serviceNames[name] ? `${serviceNames[name]} (${name})` : name;
const phases = {
  baseline: "Normal trafik ölçülüyor",
  ready: "Normal ölçüm tamamlandı",
  fault: "Arıza izleniyor",
  complete: "Deney tamamlandı",
  cancelled: "Deney durduruldu",
};
const stages = { reference: "Referans", control: "Normal kontrol", fault: "Arıza" };
const sources = ["Prometheus", "OpenSearch", "Jaeger"];
const methods = {
  OneClassSVM: "One-Class SVM", Fused: "Birleşik (M+L+T)",
  Prometheus: "Metrik", OpenSearch: "Log", Jaeger: "Trace",
  "Prometheus+OpenSearch": "Metrik+Log", "Prometheus+Jaeger": "Metrik+Trace", "OpenSearch+Jaeger": "Log+Trace",
};
const roles = { root_candidate: ["Kaynak adayı", "root"], affected: ["Etkilenen", "affected"], anomalous: ["Sapma var", "anomalous"] };
const date = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "medium" });
const time = new Intl.DateTimeFormat("tr-TR", { timeStyle: "medium" });
const percent = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 });
const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const active = (phase) => ["baseline", "ready", "fault"].includes(phase);

async function request(url, options) {
  let response;
  const timeout = AbortSignal.timeout(url.endsWith("/assistant/chat") ? 30000 : url.includes("/system/check") ? 55000 : 20000);
  try {
    response = await fetch(url, {...options, signal: options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout});
  } catch (error) {
    if (["TimeoutError", "AbortError"].includes(error.name) && url.endsWith("/assistant/chat")) throw new Error("AI isteği 30 saniyede tamamlanmadı. Analiz servisi bağlantısını kontrol et; deney sonuçların korunuyor.");
    if (timeout.aborted) throw new Error("İstek zamanında tamamlanmadı. İşlemin durumunu ekranı yenileyerek kontrol et; deney kaydın silinmedi.");
    throw error;
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => ({}))).detail;
    throw new Error(typeof detail === "string" ? detail : "RootLens isteği tamamlayamadı.");
  }
  return response.json();
}

export default function StudyPanel({ api, view = "study", onNavigate = () => {}, connectedSources = 0 }) {
  const [runs, setRuns] = useState([]);
  const [newExperiment, setNewExperiment] = useState(false);
  const [selected, setSelected] = useState("");
  const [run, setRun] = useState(null);
  const [service, setService] = useState("payment");
  const [variant, setVariant] = useState("100%");
  const [loadProfile, setLoadProfile] = useState("normal");
  const [operatorNote, setOperatorNote] = useState("");
  const [diagnostic, setDiagnostic] = useState(null);
  const [checkedService, setCheckedService] = useState("");
  const [busy, setBusy] = useState(false);
  const [analysisMethod, setAnalysisMethod] = useState("OneClassSVM");
  const [analysisWindow, setAnalysisWindow] = useState("");
  const [checking, setChecking] = useState(false);
  const [issue, setIssue] = useState("");
  const [connectionIssue, setConnectionIssue] = useState("");
  const currentId = selected || runs[0]?.id;
  const mutationVersion = useRef(0);
  useEffect(() => {
    const controller = new AbortController(); let timer;
    async function poll() {
      const version = mutationVersion.current;
      try {
        const entries = await request(api + "/study/runs", { signal: controller.signal });
        const id = selected || entries[0]?.id;
        const detail = id ? await request(api + "/study/runs/" + id, { signal: controller.signal }) : null;
        if (!controller.signal.aborted && version === mutationVersion.current) { setRuns(entries); setRun(detail); setConnectionIssue(""); }
      } catch {
        if (!controller.signal.aborted) setConnectionIssue("Analiz servisine ulaşılamıyor. Docker servislerini kontrol et; geçmiş sonuçlar canlı veri sayılmaz.");
      } finally { if (!controller.signal.aborted) timer = setTimeout(poll, 4000); }
    }
    poll(); return () => { controller.abort(); clearTimeout(timer); };
  }, [api, selected]);
  async function change(action) {
    mutationVersion.current += 1;
    setBusy(true); setIssue("");
    try {
      const options = { method: "POST" };
      if (action === "start") { options.headers = {"Content-Type":"application/json"}; options.body = JSON.stringify({service, fault_variant: variant, load_profile: loadProfile, operator_note: operatorNote}); }
      const updated = await request(api + (action === "start" ? "/study/runs" : `/study/runs/${run.id}/${action}`), options);
      setSelected(updated.id); setRun(updated);
      if (action === "start") setNewExperiment(false);
      setRuns(items => [updated, ...items.filter(x => x.id !== updated.id)]);
    } catch (error) { setIssue(error.message); } finally { mutationVersion.current += 1; setBusy(false); }
  }
  async function check() {
    const target = service; setChecking(true); setIssue("");
    try { setDiagnostic(await request(api + "/system/check?service=" + target)); setCheckedService(target); }
    catch (error) { setIssue(error.message); } finally { setChecking(false); }
  }
  const visibleRuns = runs.filter(item => item.phase !== "cancelled");
  const hasActive = runs.some(item => active(item.phase));
  const liveRun = runs.find(item => active(item.phase));
  const isActive = run && active(run.phase);
  const expired = !!run?.integrity?.expired;
  const model = run?.result?.model?.services?.[run.service];
  const ready = (run?.service === "normal" || !!model) && run?.result?.evaluation?.common_windows > 0 && !expired;
  const manualFault = run?.configuration?.fault_variant === "latency";
  const collected = run?.windows?.filter(w => w.collection).length || 0;
  const faultWindows = run?.windows?.filter(w => w.stage === "fault") || [];
  const observed = new Set(Object.values(diagnostic?.telemetry?.service_samples || {}).flatMap(items => Object.keys(items)).filter(name => !observabilityTools.has(name)));
  const hasCheck = diagnostic && checkedService === service;
  const coverage = hasCheck && diagnostic.targets[service]?.all_sources_observed;
  const activeFlags = diagnostic?.features?.active_flags?.filter(item => !["loadGeneratorFloodHomepage", "emitRawPii"].includes(item.flag)) || [];
  const step = expired ? 0 : run?.phase === "baseline" ? 1 : run?.phase === "ready" ? 2 : run?.phase === "fault" ? 2 : run?.phase === "complete" && !newExperiment ? 3 : 0;
  const titles = {study: ["CANLI ÇALIŞMA ALANI", "Deney", ""], studyResults: ["ÖLÇÜME DAYALI ANALİZ", "Deney sonuçları", ""], studyChat: ["AI ANALİZ ASİSTANI", "Analiz asistanı", ""]};
  const title = titles[view] || titles.study;
  return <div className={`study-workspace platform-workspace${view === "studyChat" ? " chat-mode" : ""}`}>
    {view !== "studyChat" && <header className="platform-heading"><div><h2>{title[1]}</h2>{title[2] && <p>{title[2]}</p>}</div></header>}
    {false && <div className="platform-statusbar" aria-label="Veri bağlantı durumu"><span className={connectedSources===3 ? "status-connected" : "status-pending"}>{connectedSources}/3 kaynak bağlı</span></div>}
    {connectionIssue && <p className="platform-alert" role="alert">{connectionIssue}</p>}
    {liveRun && run?.id !== liveRun.id && <div className="platform-archive-note study-live-notice">{services[liveRun.service]} deneyi arka planda sürüyor.<button className="platform-text-button" onClick={()=>{setSelected(liveRun.id);onNavigate("study");}}>Canlı deneye dön →</button></div>}
    {issue && <p className="platform-alert" role="alert">{issue}</p>}
    {view === "study" && <div className="platform-layout">
      <div className="platform-primary">
        <div className="platform-steps" aria-label="Deney aşamaları">{["Hazırlık", "Normal ölçüm", "Test arızası", "Sonuç"].map((label,i) => <span className={step === i ? "current" : ""} key={label}><b>{i+1}</b>{label}</span>)}</div>
        {run?.phase === "complete" && !newExperiment ? <section className="study-card platform-task platform-finished"><h3>Deney tamamlandı</h3><p>{runLabel({ service: run.service, fault_variant: run.configuration?.fault_variant, load_profile: run.configuration?.load_profile })} · {date.format(new Date(run.started_at))}</p><div className="platform-action-row"><button className="primary-button" onClick={()=>onNavigate("studyResults")}>Sonuçları aç →</button><a href={`${api}/study/runs/${run.id}/export`}>Veriyi indir</a><button className="refresh-button" onClick={()=>{setNewExperiment(true);setDiagnostic(null);setCheckedService("");}}>Yeni deney</button></div></section> : expired && isActive ? <section className="study-card platform-task expired"><span className="platform-kicker">ŞİMDİ YAPILACAK</span><h3>Eski deney yeni ölçümü engelliyor</h3><p>{date.format(new Date(run.started_at))} tarihinde başlayan deney açık kalmış. Eski referansla bugünkü arızayı karşılaştırmayacağız.</p><p>Kaydı silmeden kapat; sonra güncel veriyle yeni bir deney başlat.</p><button className="primary-button" disabled={busy} onClick={() => change("stop")}>Eski deneyi kapat</button></section>
        : isActive ? <section className="study-card platform-task">
          <header className="study-card-heading"><span className="platform-kicker">{services[run.service]}</span><span className="study-badge">{phases[run.phase]}</span></header>
          <h3>{run.phase === "baseline" ? "Normal davranış ölçülüyor" : run.phase === "ready" ? (ready ? "Hazır. Arızayı uygula." : "Veri eksik") : "Arıza ölçülüyor"}</h3>
          {run.phase === "ready" && !ready && <p>Eksik veriyi normal saymıyoruz. Deneyi durdurup kaynakları kontrol et.</p>}
          <div className="platform-progress"><progress value={collected} max={run.windows.length}/><span>{collected}/{run.windows.length} ölçüm aralığı</span></div>
          <RunTiming run={run}/>
          <div className="platform-action-row">{run.phase === "ready" && ready && !manualFault && <button className="primary-button" disabled={busy} onClick={() => change("apply-fault")}>{busy ? "Arıza doğrulanıyor…" : run.service === "normal" ? "Arıza açmadan ölçüme devam et" : "Test arızasını uygula"}</button>}<button className="refresh-button" disabled={busy} onClick={() => change("stop")}>Deneyi durdur</button>{run.result && <button className="platform-text-button" onClick={() => onNavigate("studyResults")}>Ara sonuçları gör →</button>}</div>
          {run.phase === "ready" && manualFault && <div className="platform-manual-steps"><h4>Ödeme yavaşlatmayı elle uygula</h4><ol><li>Proje klasöründe <code>ODEME-YAVASLAT.cmd</code> çalıştır (ödeme konteynerine ağ gecikmesi ekler).</li><li>Komut “gecikme etkin” dedikten sonra aşağıdaki düğmeye bas.</li><li>Deney bitince <code>ODEME-NORMAL.cmd</code> ile gecikmeyi kaldır.</li></ol><button className="primary-button" disabled={busy || !ready} onClick={() => change("fault")}>Gecikmeyi uyguladım</button></div>}
          {run.phase === "ready" && run.flag && !manualFault && <details className="platform-manual"><summary>Otomatik arıza bağlantısı çalışmıyorsa</summary><p><a href="http://localhost:8080/feature" target="_blank" rel="noreferrer">Arıza ayarları</a> sayfasında <code>{run.flag}</code> ayarını <strong>{run.configuration?.fault_variant}</strong> yap. Yalnız ayarı gerçekten uyguladıktan sonra bildir.</p><button className="refresh-button" disabled={busy || !ready} onClick={() => change("fault")}>Arızayı elle uyguladım</button></details>}
        </section> : <section className="study-card platform-task">
          <h3>Hangi servis test edilsin?</h3>
          <div className="platform-targets">{Object.entries(services).map(([key, label]) => <button key={key} className={service === key ? "selected" : ""} disabled={busy || checking || hasActive} onClick={() => {setService(key); setVariant(presets[key].default);}}><strong>{label}</strong></button>)}</div>
          <div className="platform-action-row"><button className="refresh-button" disabled={checking || busy} onClick={check}>{checking ? "Canlı veri kontrol ediliyor…" : "1. Canlı veriyi kontrol et"}</button><button className="primary-button" disabled={busy || hasActive || checking || !coverage || activeFlags.length > 0} onClick={() => change("start")}>2. Normal ölçümü başlat</button></div>
          {hasCheck && <p className={coverage && !activeFlags.length ? "platform-success" : "platform-alert"}>{coverage ? (activeFlags.length ? "Önce açık arıza ayarlarını kapat: " + activeFlags.map(f => f.flag).join(", ") : "Veri hazır. Normal ölçümü başlatabilirsin.") : "Eksik servis verisi: " + diagnostic.targets[service]?.missing_sources.map(s => methods[s]).join(", ") + ". Yük üretecini ve kaynakları kontrol et; sonra tekrar dene."}</p>}
          {hasCheck && !diagnostic.features.reachable && <p className="study-muted">Arıza ayarları otomatik okunamadı. Başlamadan önce feature sayfasında arızaların kapalı olduğunu doğrula.</p>}
          <details className="platform-options"><summary>Ayarlar</summary><div className="study-settings"><label>Arıza şiddeti<select value={variant} disabled={busy} onChange={e=>setVariant(e.target.value)}>{Object.entries(presets[service].variants).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>Yük etiketi<select value={loadProfile} onChange={e=>setLoadProfile(e.target.value)}><option value="normal">Normal yük</option><option value="high">Yüksek yük (manuel)</option></select></label><label>Deney notu<input value={operatorNote} maxLength={300} onChange={e=>setOperatorNote(e.target.value)} placeholder="Not (isteğe bağlı)"/></label></div></details>
          {hasActive && <p className="platform-alert">Başka bir deney açık. <button onClick={() => setSelected(runs.find(x=>active(x.phase)).id)}>Açık deneye dön</button></p>}
        </section>}
        {run?.control && !(run.phase === "complete" && run.control.state === "restored") && <ControlStatus control={run.control}/>}
        {run?.fault_marked_at && !run.control && <p className="platform-alert">Bu test arızasını elle açtın. Normal çalışmaya dönmek için <a href="http://localhost:8080/feature" target="_blank" rel="noreferrer">feature sayfasında</a> <code>{run.flag}</code> ayarını kapat. Elle açılan arıza otomatik geri alınmaz.</p>}

      </div>

    </div>}
    {view !== "study" && <div className="platform-context"><label>İncelenen deney<select value={currentId || ""} onChange={e=>setSelected(e.target.value)}>{!visibleRuns.length && <option value="">Henüz deney yok</option>}{visibleRuns.map(item=><option key={item.id} value={item.id}>{runLabel(item)} · {date.format(new Date(item.started_at))}</option>)}</select></label>{run && <span className="study-badge">{run.phase === "complete" ? "Tamamlandı" : "Tamamlanmamış deney"}</span>}</div>}
    {view === "study" && visibleRuns.length > 0 && <details className="study-card platform-history"><summary>Önceki deneyler · {visibleRuns.filter(item=>item.phase==="complete").length} kayıt</summary><div className="platform-history-list">{visibleRuns.map(item=><button key={item.id} onClick={()=>{setSelected(item.id);onNavigate("studyResults");}}><span>{runLabel(item)} · {date.format(new Date(item.started_at))}</span><small>{item.phase === "complete" ? "→" : phases[item.phase] + " →"}</small></button>)}</div></details>}
    {view === "studyResults" && (run?.result ? <>{!run.fault_marked_at && <p className="platform-alert">Bu deneyde henüz arıza ölçülmedi. Gördüğün analiz yalnız normal kontrol aralığına ait; kök neden başarısı göstermez.</p>}<section className="study-card"><StudyResults key={run.id} api={api} run={run} method={analysisMethod} setMethod={setAnalysisMethod} selectedTime={analysisWindow} setSelectedTime={setAnalysisWindow}/></section></> : <section className="study-card platform-task"><h3>Henüz sonuç yok</h3><button className="primary-button" onClick={()=>onNavigate("study")}>Deneye dön</button></section>)}
    {view === "studyChat" && <StudyChat key={run?.id || "general"} api={api} run={run} method={run?.result?.evaluation?.methods?.[analysisMethod] ? analysisMethod : "OneClassSVM"} windowStart={run?.result?.time_buckets?.some(b=>b.window_start===analysisWindow) ? analysisWindow : ""}/>}
  </div>;
}

function RunTiming({ run }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id=setInterval(()=>setNow(Date.now()),1000); return ()=>clearInterval(id); }, []);
  const last=run.windows.at(-1);
  if (!last) return null;
  const end=new Date(last.start).getTime()+(run.window_seconds+run.ingestion_grace_seconds)*1000;
  const isReady=run.phase==="ready";
  const transition=run.phase==="fault" && now<new Date(run.fault_start).getTime();
  const remaining=Math.max(0,Math.ceil((end-now)/1000));
  return <div className="study-timing" role="status"><strong>{isReady ? "Sıradaki adım: test arızasını uygula" : transition ? `Geçiş süresi · Arızalı ölçüm ${time.format(new Date(run.fault_start))} başlar` : remaining ? `Tahmini bitiş ${time.format(new Date(end))}` : "Ölçümler işleniyor"}</strong></div>;
}

function ControlStatus({control}) {
  return <p className={control.state === "restored" ? "platform-success" : ["conflict","retry"].includes(control.state) ? "platform-alert" : "platform-archive-note"}>{control.state === "restored" ? "✓ Test arızasının kapalı olduğu doğrulandı." : control.state === "applied" ? "Test arızası açık. Deney tamamlandığında veya durdurulduğunda geri alınacak." : control.last_error || "Test ayarı kontrol ediliyor."}</p>;
}

const metricCols = [["precision", "Precision", "alarmlar doğru mu?", false], ["recall", "Recall", "arızayı yakaladı mı?", false], ["f1", "F1", "genel denge", false], ["false_alarm_rate", "Yanlış alarm", "sağlam durumda alarm", true], ["top1", "Top-1", "ilk aday doğru mu?", false]];
const valClass = (v, invert) => v == null ? "na" : (invert ? 1 - v : v) >= 0.9 ? "ok" : (invert ? 1 - v : v) >= 0.5 ? "mid" : "bad";

function MetricTable({ rows, time }) {
  return <div className="analysis-table-scroll"><table className="analysis-table study-table tech-table">
    <thead><tr><th>Yöntem</th>{metricCols.map(([, name, hint]) => <th key={name}>{name}<small>{hint}</small></th>)}{time && <th>İlk tespit<small>kaç saniyede buldu</small></th>}</tr></thead>
    <tbody>{rows.map(([key, r]) => <tr key={key}><th scope="row">{methods[key] || key}</th>
      {metricCols.map(([field, , , invert]) => <td key={field}><span className={"val " + valClass(r[field], invert)}>{r[field] == null ? "—" : percent.format(r[field])}</span></td>)}
      {time && <td>{time[key] == null ? "—" : `${number.format(time[key])} sn`}</td>}</tr>)}</tbody></table></div>;
}

function lateChip(run) {
  const state = run.late_arrivals?.state;
  if (!state) return null;
  return state === "pending" ? ["mid", "⏳ Geç kayıt kontrolü sürüyor"] : state === "partial" ? ["bad", "⚠ Geç kayıt kontrolü eksik"] : ["ok", "✔ Geç kayıt kontrolü tamam"];
}

let reportCache = null;

function RunHeader({ api, run }) {
  const [report, setReport] = useState(reportCache);
  useEffect(() => {
    if (reportCache) return;
    let alive = true;
    request(api + "/study/report").then(data => { reportCache = data; if (alive) setReport(data); }).catch(() => {});
    return () => { alive = false; };
  }, [api]);
  const cfg = run.configuration || {};
  const key = `${run.service} / ${cfg.fault_variant} / ${cfg.load_profile || "normal"}`;
  const repeats = report?.conditions?.[key]?.including_one_class_svm?.runs;
  const excluded = report?.excluded_runs?.some(item => item.id === run.id);
  const minutes = run.completed_at ? Math.round((new Date(run.completed_at) - new Date(run.started_at)) / 60000) : null;
  const faultMinutes = (run.windows || []).filter(w => w.stage === "fault").length;
  const tiles = [
    ["Tekrar sayısı", report ? (repeats ? `${repeats} kez` : "—") : "…", ""],
    ["Toplam süre", minutes == null ? "—" : `${minutes} dk`, ""],
    ["Arıza ölçümü", run.service === "normal" ? "Arıza yok" : `${faultMinutes} dk`, ""],
  ];
  return <section className="run-header">
    <div><h3>{runLabel({ service: run.service, fault_variant: cfg.fault_variant, load_profile: cfg.load_profile })}</h3><p className="study-muted">{date.format(new Date(run.started_at))}</p></div>
    <div className="run-tiles">{tiles.map(([label, value, hint]) => <div className="run-tile" key={label}><small>{label}</small><strong>{value}</strong>{hint && <span>{hint}</span>}</div>)}</div>
  </section>;
}

const overviewMetrics = [["f1", "Arızayı bulma başarısı", false], ["false_alarm_rate", "Yanlış alarm", true], ["top1", "Doğru servisi gösterme", false]];
const overviewMethods = ["Prometheus", "OpenSearch", "Jaeger", "Fused", "OneClassSVM"];
const overviewOrder = ["payment / 100% / normal", "payment / 25% / normal", "payment / 100% / high", "payment / latency / normal", "payment / unreachable / normal", "cart / 100% / normal", "shipping / 5sec / normal", "ad / highcpu / normal", "normal / none / normal"];

function GenelOzet({ api }) {
  const [report, setReport] = useState(reportCache);
  const [metric, setMetric] = useState("f1");
  useEffect(() => {
    if (reportCache) return;
    let alive = true;
    request(api + "/study/report").then(data => { reportCache = data; if (alive) setReport(data); }).catch(() => {});
    return () => { alive = false; };
  }, [api]);
  if (!report) return <p className="study-muted">Genel özet hazırlanıyor…</p>;
  const invert = overviewMetrics.find(item => item[0] === metric)[2];
  const rank = cond => { const i = overviewOrder.indexOf(cond); return i < 0 ? 99 : i; };
  const rows = Object.entries(report.conditions).sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]));
  return <section className="overview">
    <div className="overview-head"><h3>Tüm deneylerin özeti</h3><span className="study-muted">{report.runs.length} deney · {rows.length} farklı senaryo</span></div>
    <div className="overview-metrics" role="tablist">{overviewMetrics.map(([id, name]) => <button key={id} role="tab" aria-selected={metric === id} className={metric === id ? "selected" : ""} onClick={() => setMetric(id)}>{name}</button>)}</div>
    <div className="analysis-table-scroll"><table className="analysis-table study-table tech-table overview-table">
      <thead><tr><th>Senaryo</th><th>Tekrar</th>{overviewMethods.map(key => <th key={key}>{methods[key]}</th>)}<th>En iyi</th></tr></thead>
      <tbody>{rows.map(([cond, cohorts]) => {
        const group = cohorts.including_one_class_svm;
        const isNormal = cond.startsWith("normal /");
        const usable = !(isNormal && metric !== "false_alarm_rate");
        const values = overviewMethods.map(key => usable ? (group.methods[key]?.[metric] ?? null) : null);
        const known = values.filter(v => v != null);
        const target = known.length ? (invert ? Math.min(...known) : Math.max(...known)) : null;
        const best = overviewMethods.filter((key, i) => target != null && values[i] === target).map(key => methods[key]);
        return <tr key={cond}>
          <th scope="row">{conditionTitle(cond)}{cond.endsWith("/ high") ? " · yüksek yük" : ""}</th>
          <td>{group.runs} kez</td>
          {values.map((v, i) => <td key={overviewMethods[i]}><span className={"val " + valClass(v, invert)}>{v == null ? "—" : percent.format(v)}</span></td>)}
          <td>{best.length === overviewMethods.length ? "Hepsi eşit" : best.length ? best.join(" + ") : "—"}</td>
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}

function StudyResults({ api, run, method, setMethod, selectedTime, setSelectedTime }) {
  const { evaluation, time_buckets } = run.result;
  const available = Object.entries(evaluation.methods);
  const selectedMethod = evaluation.methods[method] ? method : available[0]?.[0];
  const bucket = time_buckets.find((item) => item.window_start === selectedTime) || time_buckets.at(-1);
  const candidates = bucket?.rankings[selectedMethod] || [];
  const first = candidates[0];
  const tied = candidates.length > 1 && first.rank_score === candidates[1].rank_score && first.tie_strength === candidates[1].tie_strength;
  const [tab, setTab] = useState("ozet");
  const tabs = [["ozet", "Özet"], ["kaynak", "Kaynak servis"], ["tablo", "Ayrıntılı tablo"], ["genel", "Tüm deneyler"]];
  return <>
    <nav className="result-tabs" role="tablist" aria-label="Sonuç bölümleri">{tabs.map(([id, name]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}>{name}</button>)}</nav>
    {tab === "ozet" && <><RunHeader api={api} run={run}/>
    <RunSummary run={run}/></>}
    {tab === "kaynak" && bucket && <section className="rc-section">
      <header className="rc-head"><h3>Hangi servis arızanın kaynağı?</h3>
        <div className="rc-controls">
          <label>Zaman<select value={bucket.window_start} onChange={(event) => setSelectedTime(event.target.value)}>{time_buckets.map((item) => <option key={item.window_start} value={item.window_start}>{time.format(new Date(item.window_start))}</option>)}</select></label>
          <label>Yöntem<select value={selectedMethod} onChange={(event) => setMethod(event.target.value)}>{available.map(([key]) => <option key={key} value={key}>{methods[key]}</option>)}</select></label>
        </div>
      </header>
      <div className="rc-answer">
        <div><small>{first ? "En olası kaynak" : "Sonuç"}</small><strong>{first ? serviceTitle(first.service) : "Aday bulunamadı"}</strong></div>
        {run.service !== "normal" && bucket.expected_root && first && <span className={"chip " + (first.service === bucket.expected_root ? "ok" : "bad")}>{first.service === bucket.expected_root ? "✔ Test hedefiyle aynı" : `✖ Test hedefi: ${serviceTitle(bucket.expected_root)}`}</span>}
        {tied && <span className="chip mid">Eşit puanlı adaylar var</span>}
      </div>
      <div className="study-evidence-layout"><div className="study-evidence-ranking">
        {candidates.length ? <ol className="study-ranking">
          {candidates.slice(0, 5).map((candidate, index) => <li key={candidate.service}>
            <span className="study-rank-number">{index+1}.</span><strong>{serviceTitle(candidate.service)}{candidate.role && <span className={"study-role " + roles[candidate.role][1]}>{roles[candidate.role][0]}</span>}</strong>
            <progress aria-label={`${candidate.service} sıralama puanı`} value={candidate.rank_score} max={candidates[0].rank_score} />
            <span>{number.format(candidate.rank_score)}</span>
          </li>)}
        </ol> : <p className="study-muted">Bu aralıkta aday yok.</p>}
      </div><ServiceGraph bucket={bucket} windows={run.result.windows} method={selectedMethod}/></div>
      <ScoreChart run={run} method={selectedMethod} selected={bucket.window_start} onSelect={setSelectedTime}/>
    </section>}
    {tab === "tablo" && <section className="tech-section">
      <h4 className="tech-title">Yöntemlerin karşılaştırması</h4>
      <MetricTable rows={available} time={run.detection_seconds}/>
      {run.result.ablation && <><h4 className="tech-title">Hangi kaynak ne kadar işe yaradı? <small>{run.result.ablation.common_windows} ortak aralık · kaynak kombinasyonları</small></h4>
        <MetricTable rows={Object.entries(run.result.ablation.methods || {})}/></>}
      <div className="tech-chips">
        {run.result.timing_ms && <span className="chip na">Analiz süresi {number.format(run.result.timing_ms.total_ms)} ms</span>}
        <span className="chip na">{evaluation.common_windows} ortak etiketli aralık</span>
        {lateChip(run) && <span className={"chip " + lateChip(run)[0]}>{lateChip(run)[1]}</span>}
      </div>
      <ValidationSummary run={run} method={selectedMethod}/>
      <details className="platform-options"><summary>Formüller</summary><p>Precision = doğru alarm / tüm alarmlar. Recall = yakalanan arızalı aralık / tüm arızalı aralıklar. F1 = 2 × doğru alarm / (2 × doğru alarm + yanlış alarm + kaçırılan arıza). Yanlış alarm = alarm verilen normal aralık / tüm normal aralıklar. Top-1 = hedef servisin ilk sıraya girdiği arıza aralıklarının oranı. İlk tespit süresi, arıza bildiriminden ilk alarma kadar geçen süredir (veri toplama beklemeleri dahil). — işareti hesaplanamadı demektir.</p></details>
    </section>}
    {tab === "genel" && <GenelOzet api={api}/>}
  </>;
}

const summaryMethods = ["Prometheus", "OpenSearch", "Jaeger", "Fused", "OneClassSVM"];

// ✔ iyi, ◐ orta, ✖ kötü: kullanıcı yüzdeleri çözmeden tek bakışta okusun.
function summaryCells(r, isNormal) {
  const pct = v => percent.format(v);
  const found = r.recall == null ? ["na", "—"] : r.recall === 1 ? ["ok", "✔ Hepsini"] : r.recall >= 0.5 ? ["mid", `◐ Bir kısmını (${pct(r.recall)})`] : r.recall > 0 ? ["bad", `✖ Az (${pct(r.recall)})`] : ["bad", "✖ Hiç"];
  const fa = r.false_alarm_rate == null ? ["na", "—"] : r.false_alarm_rate === 0 ? ["ok", "✔ Yok"] : r.false_alarm_rate <= 0.1 ? ["mid", `◐ Az (${pct(r.false_alarm_rate)})`] : ["bad", `✖ Çok (${pct(r.false_alarm_rate)})`];
  const top = r.top1 == null ? ["na", "—"] : r.top1 === 1 ? ["ok", "✔ Her seferinde"] : r.top1 >= 0.5 ? ["mid", `◐ Çoğunlukla (${pct(r.top1)})`] : r.top1 > 0 ? ["bad", `✖ Ara sıra (${pct(r.top1)})`] : ["bad", "✖ Hiç"];
  let grade;
  if (isNormal) grade = r.false_alarm_rate == null ? ["na", "—", 0] : r.false_alarm_rate === 0 ? ["ok", "Çok iyi", 3] : r.false_alarm_rate <= 0.1 ? ["mid", "İyi", 2] : ["bad", "Zayıf", 1];
  else if (r.recall == null) grade = ["na", "—", 0];
  else if (r.recall >= 0.99 && r.false_alarm_rate <= 0.1) grade = r.top1 >= 0.99 ? ["ok", "Çok iyi", 4] : r.top1 >= 0.5 ? ["ok", "İyi", 3] : ["mid", "Orta", 2];
  else if (r.recall >= 0.5) grade = ["mid", "Orta", 2];
  else grade = ["bad", "Zayıf", 1];
  return { found, fa, top, grade };
}

function RunSummary({ run }) {
  const all = run.result.evaluation.methods;
  const isNormal = run.service === "normal";
  const rows = summaryMethods.filter(key => all[key]).map(key => ({ key, cells: summaryCells(all[key], isNormal), r: all[key] }))
    .sort((a, b) => b.cells.grade[2] - a.cells.grade[2] || (a.r.false_alarm_rate ?? 1) - (b.r.false_alarm_rate ?? 1) || (b.r.top1 ?? 0) - (a.r.top1 ?? 0));
  if (!rows.length) return null;
  const top = rows[0].cells.grade[2];
  const best = rows.filter(row => row.cells.grade[2] === top && top >= 3).map(row => methods[row.key]);
  const caught = rows.filter(row => row.r.recall === 1).length;
  const headline = isNormal
    ? "Arıza açmadan ölçtük; yöntemlerin normal çalışmaya yanlış alarm verip vermediğine bakıldı."
    : `${rows.length} yöntemden ${caught} tanesi arızayı kaçırmadan buldu.`;
  const verdict = best.length ? `En iyi sonuç: ${best.join(", ")}.` : "Hiçbir yöntem tam başarılı olmadı.";
  return <section className="run-summary" aria-label="Deney özeti">
    <h3 className="run-summary-headline">{headline}</h3>
    <p className="run-summary-verdict">{verdict}</p>
    <div className="analysis-table-scroll"><table className="analysis-table study-table run-summary-table">
      <thead><tr><th>Yöntem</th>{!isNormal && <th>Arızayı buldu mu?</th>}<th>Yanlış alarm?</th>{!isNormal && <th>Doğru servisi gösterdi mi?</th>}<th>Genel</th></tr></thead>
      <tbody>{rows.map(({ key, cells }) => <tr key={key}>
        <th scope="row">{methods[key]}</th>
        {!isNormal && <td><span className={"chip " + cells.found[0]}>{cells.found[1]}</span></td>}
        <td><span className={"chip " + cells.fa[0]}>{cells.fa[1]}</span></td>
        {!isNormal && <td><span className={"chip " + cells.top[0]}>{cells.top[1]}</span></td>}
        <td><span className={"chip grade " + cells.grade[0]}>{cells.grade[1]}</span></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function SuccessMetrics({ run, method }) {
  const result = run.result.evaluation.methods[method];
  if (!result) return null;
  const ratio = (numerator, denominator) => `${numerator}/${denominator}`;
  const cards = [
    ["Precision", result.precision, "Alarmların doğruluğu", `${ratio(result.tp, result.tp + result.fp)} · doğru alarm / tüm alarmlar`],
    ["Recall", result.recall, "Arızaları yakalama", `${ratio(result.tp, result.tp + result.fn)} · doğru tespit / arızalı aralıklar`],
    ["F1", result.f1, "Dengeli başarı", `${ratio(2 * result.tp, 2 * result.tp + result.fp + result.fn)} · 2TP / (2TP + FP + FN)`],
    ["Top-1", result.top1, "İlk adayın doğruluğu", "Hedef servisin ilk sırada olduğu arıza aralıklarının oranı. Tam eşitlik başarı sayılmaz."],
    ["Yanlış alarm", result.false_alarm_rate, "Normalde verilen alarm", `${ratio(result.fp, result.fp + result.tn)} · yanlış alarm / normal servis aralıkları`],
  ];
  return <section className="success-summary" aria-label="Başarı ölçütleri"><div className="success-cards">{cards.map(([name,value,description,formula])=><details key={name}><summary><span>{name}</span><strong>{value == null ? "—" : percent.format(value)}</strong><small>{description}</small></summary><p>{value == null ? "Hesaplamak için yeterli veri yok. " : ""}{formula}</p></details>)}</div><p className="study-muted">{methods[method]} · {run.result.evaluation.common_windows} ortak etiketli aralık · {result.tp} doğru tespit, {result.fp} yanlış alarm, {result.fn} kaçırma, {result.tn} doğru normal. İlk tespit: {run.detection_seconds[method] == null ? "yok" : `${number.format(run.detection_seconds[method])} sn (beklemeler dahil)`}.{run.late_arrivals?.state === "pending" ? " İlk sonuç; değişebilir." : ""}</p></section>;
}

function ValidationSummary({ run, method }) {
  const intervals = run.windows.filter(w => w.stage === "fault");
  if (!intervals.length) return null;
  const collected = intervals.filter(w=>w.collection).length;
  const detected = intervals.filter(b => (run.result.windows.find(w=>w.service===run.service && w.window_start===b.start)?.scores[method] ?? 0)>1).length;
  return <details className="study-validation" aria-label="Deney doğrulaması"><summary>Deney doğrulaması · {detected}/{intervals.length} aralıkta hedef tespit edildi</summary><p>{methods[method]} · {collected}/{intervals.length} aralık toplandı. Eksik veya değerlendirilemeyen aralıklar başarılı sayılmaz.</p><div className="analysis-table-scroll"><table className="analysis-table study-table"><thead><tr><th>Aralık</th><th>Hedef işlem kanıtı</th><th>Hedefte sapma</th><th>Hedefin sırası</th></tr></thead><tbody>{intervals.map(interval=>{
    const b=run.result.time_buckets.find(item=>item.window_start===interval.start) || {window_start:interval.start,rankings:{}};
    const window=run.result.windows.find(w=>w.service===run.service&&w.window_start===b.window_start);
    const audit=interval.collection?.operation_audit;
    const value=window?.scores[method];
    const ranking=b.rankings[method]||[];
    const index=ranking.findIndex(c=>c.service===run.service);
    const tied=index>=0 && ranking.some((c,i)=>i!==index&&c.rank_score===ranking[index].rank_score&&c.tie_strength===ranking[index].tie_strength);
    return <tr key={b.window_start}><th>{time.format(new Date(b.window_start))}</th><td>{!interval.collection ? "Ölçüm bekleniyor" : !audit ? "İşlem bilgisi kaydedilmemiş" : audit.observed_server_spans ? `${audit.expected_operation}: ${audit.observed_server_spans} span, ${audit.error_server_spans} hatalı` : `${audit.expected_operation}: gelen çağrı örneği gözlenmedi`}</td><td>{!interval.collection?"Bekliyor":value==null?"Veri yetersiz":value>1?"Tespit edildi":"Kaçırıldı"}</td><td>{index<0?"Aday listesinde yok":`${index+1}. sıra${tied?" · eşit puan":""}`}</td></tr>;
  })}</tbody></table></div><p className="study-muted">Log ve trace kayıtları örneklenmiştir; sıfır gözlem, işlemin yapılmadığını kanıtlamaz.</p></details>;
}

function StudyChat({ api, run, method = "OneClassSVM", windowStart = "" }) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState(() => {
    try { const saved = JSON.parse(sessionStorage.getItem("rootlens-chat-" + (run?.id || "general")) || "[]");
      return Array.isArray(saved) ? saved.filter(m => ["user", "assistant"].includes(m?.role) && typeof m.content === "string").slice(-20) : [];
    } catch { return []; }
  });
  useEffect(() => { try { sessionStorage.setItem("rootlens-chat-" + (run?.id || "general"), JSON.stringify(messages.slice(-20))); } catch {} }, [run?.id, messages]);
  const [status, setStatus] = useState(null);
  const [modelChoice, setModelChoice] = useState(() => {
    try { return localStorage.getItem("rootlens-explanation-model") || "gemini-3.5-flash-lite"; }
    catch { return "gemini-3.5-flash-lite"; }
  });
  function chooseModel(value) {
    setModelChoice(value); setVerified(false); setError("");
    try { localStorage.setItem("rootlens-explanation-model", value); } catch {}
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [verified, setVerified] = useState(false);
  const [verifying, setVerifying] = useState(false);
  async function verify() {
    if (busy || verifying) return;
    setVerifying(true); setError("");
    try { const response = await request(api + "/assistant/chat", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({purpose:"connection", model: status?.provider === "Gemini" ? modelChoice : undefined, question:"Görevini tek kısa cümleyle açıkla."})}); setVerified(!!response.text); }
    catch(e) {setError(e.message); setVerified(false);} finally {setVerifying(false);}
  }
  useEffect(() => {
    // Retry until the analyzer answers: it may still be starting when this screen opens.
    let disposed = false, timer;
    const load = () => request(api + "/assistant/status").then(x => { if (!disposed) setStatus(x); })
      .catch(() => { if (!disposed) timer = setTimeout(load, 5000); });
    load();
    return () => { disposed = true; clearTimeout(timer); };
  }, [api]);
  async function ask(event, prompt = question) {
    event?.preventDefault();
    if (!prompt.trim() || busy || verifying || !status?.configured) return;
    setBusy(true); setError("");
    try {
      const result = await request(api + "/assistant/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: prompt, model: status?.provider === "Gemini" ? modelChoice : undefined, study_id: run?.id, method, window_start: windowStart || undefined, history: messages.slice(-4).map(({ role, content }) => ({ role, content: content.slice(0, 1200) })) }) });
      setVerified(true);
      setMessages(old => [...old, { role: "user", content: prompt }, { role: "assistant", content: result.text, model: result.model, requested: result.requested_model }]); setQuestion("");
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const bottom = useRef(null);
  useEffect(() => { bottom.current?.scrollIntoView({block:"nearest", behavior:"smooth"}); }, [messages.length, busy]);
  return <section className="study-card study-chat">
    <header className="chat-toolbar"><strong>Analiz asistanı</strong><span className="study-badge">{verified ? "Yanıt doğrulandı" : status?.configured ? "Bağlı · yanıt bekleniyor" : "Bağlantı yok"}</span><details className="study-ai-settings"><summary>AI bağlantısı ve model ayarları</summary><p className="study-muted">{status?.configured ? `${status.provider} · ${status.provider === "Gemini" ? modelChoice : status.model}` : "Ölçüm ve anomali analizi, AI anahtarı olmadan da çalışır."}</p>{status?.provider === "Gemini" && <label className="study-model-choice">Açıklama modeli<select value={modelChoice} disabled={busy || verifying} onChange={e=>chooseModel(e.target.value)}>{[...new Set(["gemini-3.5-flash-lite", status.model, modelChoice])].filter(Boolean).map(name=><option key={name} value={name}>{name === "gemini-3.5-flash-lite" ? "Gemini 3.5 Flash-Lite · Hızlı açıklama" : name}</option>)}</select><small>Yalnız AI açıklamasını değiştirir; ölçüm ve kök neden puanları aynı kalır.</small></label>}<button className="refresh-button" disabled={busy || verifying || !status?.configured} onClick={verify}>{verifying ? "AI yanıtı bekleniyor…" : "AI bağlantısını sına"}</button></details></header>
    {!status?.configured && <p className="study-message">AI bağlantısı hazır değil. Kurulum için paketteki BASLA.md dosyasına bak.</p>}
    <div className="study-chat-messages" aria-live="polite" aria-label="Sohbet">
      {!messages.length && <div className="chat-welcome"><span className="chat-symbol">✦</span><h3>Bu deneyde neyi inceleyelim?</h3><p>{run ? runLabel({ service: run.service, fault_variant: run.configuration?.fault_variant, load_profile: run.configuration?.load_profile }) : "Önce bir deney seç."}</p><div className="study-prompts">{["Bu deneyde ne oldu?", "İlk aday neden bu servis?", "Veri eksik mi?"].map(prompt=><button key={prompt} disabled={busy || verifying || !status?.configured} onClick={()=>ask(null,prompt)}>{prompt}</button>)}</div></div>}
      {messages.map((m,i)=><article className={m.role} key={i}><strong>{m.role === "user" ? "Sen" : "RootLens"}</strong>{m.role === "assistant" ? <><AssistantText text={m.content}/></> : <p>{m.content}</p>}</article>)}
      {busy && <p className="chat-thinking" role="status">Yanıt hazırlanıyor…</p>}<div ref={bottom}/>
    </div>
    {error && <p className="study-message" role="alert">{error}</p>}
    <form onSubmit={ask} className="chat-composer"><label className="visually-hidden" htmlFor="study-question">Sorun</label><textarea id="study-question" maxLength={500} value={question} onChange={e=>setQuestion(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();ask(e);}}} placeholder="Bir soru sor…"/><button className="primary-button" disabled={busy || verifying || !question.trim() || !status?.configured}>{busy ? "Yanıt bekleniyor…" : "Gönder"}</button></form>
  </section>;
}

function AssistantText({ text }) {
  const inline = value => value.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part,i) => part.startsWith("**") ? <strong key={i}>{part.slice(2,-2)}</strong> : part.startsWith("`") ? <code key={i}>{part.slice(1,-1)}</code> : part);
  return text.split(/\n\s*\n/).map((paragraph,i)=>{
    const lines=paragraph.split("\n");
    return lines.every(line=>/^\s*[-*]\s+/.test(line)) ? <ul key={i}>{lines.map((line,j)=><li key={j}>{inline(line.replace(/^\s*[-*]\s+/,""))}</li>)}</ul> : <p key={i}>{lines.map((line,j)=><span key={j}>{j>0&&<br/>}{inline(line.replace(/^#{1,4}\s+/,""))}</span>)}</p>;
  });
}

function LateTraceNotice({ run }) {
  const late = run?.late_arrivals;
  if (!late) return null;
  return <p className="platform-archive-note" role="status">{late.state === "pending"
    ? `İlk sonuç · Geç tamamlanan çağrılar arka planda kontrol ediliyor (${late.total_windows - late.pending_windows}/${late.total_windows}). Sonuç değişebilir.`
    : late.state === "partial" ? "Geç kayıt kontrolü eksik kaldı. Bu deney toplu başarı raporuna alınmadı."
    : `Geç kayıt kontrolü tamamlandı · ${late.added_spans} ek span. Örnekleme nedeniyle tüm çağrıların görüldüğü garanti edilmez.`}</p>;
}

function ReportPanel({ api }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setError("");
    try { setReport(await request(api + "/study/report")); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <details className="study-card"><summary>Tüm deneylerin genel raporu · tekrarlar birleşik</summary><button className="refresh-button" disabled={busy} onClick={load}>{busy ? "Hazırlanıyor…" : "Raporu hazırla"}</button>
    {error && <p className="study-message" role="alert">{error}</p>}
    {report && <><p>{report.runs.length} tamamlanmış deney rapora alındı. {report.excluded_runs.length} deney kapsam dışında bırakıldı.</p>
      {report.history_truncated && <p className="study-message">Son 200 deney kaydı tarandı. Daha eski deneyleri CLI raporuyla ayrıca birleştirebilirsin.</p>}
      <div className="study-actions"><a href={api + "/study/report?format=csv"}>Karşılaştırma tablosunu indir · CSV</a><a href={api + "/study/report"} download>Raporu indir · JSON</a></div>
      {Object.entries(report.conditions).map(([condition, cohorts]) => { const group = cohorts.including_one_class_svm; const ablation = cohorts.ablation_all_sources; return <article className="study-report-group" key={condition}><h4>{conditionTitle(condition)}</h4><p>{group.runs} deney · {group.common_windows}/{group.planned_labeled_windows} ortak servis aralığı · {group.common_fault_windows} arızalı, {group.common_control_windows} normal</p>
        <MetricBars title="F1 (yüksek iyi)" rows={Object.entries(group.methods)} pick={v=>v.f1}/>
        <MetricBars title="Yanlış alarm oranı (düşük iyi)" rows={Object.entries(group.methods)} pick={v=>v.false_alarm_rate} invert/>
        <div className="analysis-table-scroll"><table className="analysis-table study-table"><thead><tr><th>Yöntem</th><th>Precision</th><th>Recall</th><th>F1</th><th>Yanlış alarm</th><th>AUROC</th><th>Top-1</th><th>Top-3</th><th>Medyan tespit</th><th>Tespit edilen deney</th></tr></thead><tbody>{Object.entries(group.methods).map(([key, value]) => <tr key={key}><th>{methods[key]}</th>{[value.precision, value.recall, value.f1, value.false_alarm_rate, value.auroc, value.top1, value.top3].map((v, i) => <td key={i}>{v == null ? "—" : percent.format(v)}</td>)}<td>{value.median_detection_seconds == null ? "—" : `${number.format(value.median_detection_seconds)} sn`}</td><td>{value.detected_runs}/{value.detection_eligible_runs}</td></tr>)}</tbody></table></div>
        {ablation && <details className="platform-options"><summary>Ablasyon · üç kaynağın da ölçüldüğü {ablation.common_windows} servis aralığı</summary><div className="analysis-table-scroll"><table className="analysis-table study-table"><thead><tr><th>Kaynaklar</th><th>Precision</th><th>Recall</th><th>F1</th><th>Yanlış alarm</th><th>AUROC</th><th>Top-1</th></tr></thead><tbody>{Object.entries(ablation.methods).map(([key, value]) => <tr key={key}><th>{methods[key]}</th>{[value.precision, value.recall, value.f1, value.false_alarm_rate, value.auroc, value.top1].map((v, i) => <td key={i}>{v == null ? "—" : percent.format(v)}</td>)}</tr>)}</tbody></table></div></details>}
      </article>; })}
      <p className="study-muted">0/0 veri yetersizliği demektir. Eksik aralıklar başarılı sayılmaz. Yük etiketi operatör beyanıdır. Üstünlük iddiası için yeterli sayıda tekrar ve farklı koşul gerekir.</p>
    </>}
  </details>;
}

function ServiceGraph({bucket, windows, method}) {
  const names = [...new Set(bucket.edges.flatMap(e=>[e.caller,e.callee]))].slice(0,8);
  if (!names.length) return <p className="study-muted">Bu aralıkta servisler arasında çizilebilecek çağrı ilişkisi bulunamadı.</p>;
  const root = bucket.rankings[method]?.[0]?.service;
  const values = Object.fromEntries(windows.filter(w=>w.window_start===bucket.window_start).map(w=>[w.service,w.scores[method]]));
  const points = Object.fromEntries(names.map((name,i)=> {const angle=2*Math.PI*i/names.length-Math.PI/2;return [name,{x:600+440*Math.cos(angle),y:420+320*Math.sin(angle)}];}));
  const xs=Object.values(points).map(p=>p.x), ys=Object.values(points).map(p=>p.y);
  const graphBounds=[Math.min(...xs)-120,Math.min(...ys)-55,Math.max(...xs)-Math.min(...xs)+240,Math.max(...ys)-Math.min(...ys)+110].join(" ");
  return <section className="platform-graph"><h4>Gözlenen servis çağrıları</h4><p className="study-muted">Ok: çağıran → çağrılan</p><svg viewBox={graphBounds} role="img" aria-label="Ölçülen servis çağrı grafiği"><defs><marker id="service-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L8,3 z" fill="#6b94c3"/></marker></defs>{bucket.edges.filter(e=>points[e.caller]&&points[e.callee]).slice(0,12).map(e=>{const a=points[e.caller],b=points[e.callee];const dx=b.x-a.x,dy=b.y-a.y,d=Math.sqrt(dx*dx+dy*dy);const x=b.x-dx/d*102,y=b.y-dy/d*34;return <g key={e.caller+e.callee}><title>{serviceTitle(e.caller)} → {serviceTitle(e.callee)} · {e.traces} iz</title><line x1={a.x} y1={a.y} x2={x} y2={y} stroke="#41678f" strokeWidth="1.8" markerEnd="url(#service-arrow)"/></g>;})}{names.map(name=>{const point=points[name],value=values[name];return <g key={name} transform={`translate(${point.x},${point.y})`}><title>{serviceTitle(name)} · {value==null ? "Veri yetersiz" : value>1 ? "Anormal" : "Normal"}</title><rect x="-100" y="-32" width="200" height="64" rx="10" fill={name===root ? "#1e4774" : "#102338"} stroke={name===root ? "#76b7ff" : value>1 ? "#d79c59" : "#3d617f"}/><text textAnchor="middle" y="-3" fill="#ecf5ff" fontSize="18" fontWeight="600">{serviceNames[name] || name}</text><text textAnchor="middle" y="20" fill="#b5cbe0" fontSize="14">{name===root ? "İlk aday" : value==null ? "Veri yetersiz" : value>1 ? "Anormal" : "Normal"}</text></g>;})}</svg></section>;
}

function conditionTitle(condition) {
  const [service, variant] = condition.split(" / ");
  const variantText = presets[service]?.variants?.[variant] || variant;
  return `${services[service] || service} · ${variantText}`;
}

function MetricBars({ title, rows, pick, invert = false }) {
  const values = rows.map(([key, value]) => [key, pick(value)]);
  if (!values.some(([, v]) => v != null)) return null;
  return <figure className="metric-bars"><figcaption>{title}</figcaption>{values.map(([key, v]) => <div key={key} className="metric-bar-row"><span>{methods[key] || key}</span><div className="metric-bar-track"><div className={"metric-bar-fill" + (invert ? " invert" : "")} style={{width: v == null ? 0 : `${Math.max(2, v * 100)}%`}}/></div><b>{v == null ? "—" : percent.format(v)}</b></div>)}</figure>;
}

function AblationTable({ ablation }) {
  const rows = Object.entries(ablation.methods || {});
  if (!rows.length) return null;
  return <details className="platform-options"><summary>Ablasyon · kaynak kombinasyonları ({ablation.common_windows} servis aralığında üç kaynak da ölçüldü)</summary>
    <p className="study-muted">Tek kaynak, iki kaynak ve üç kaynağın birlikte kullanımı yalnız üç kaynağın da ölçüldüğü aynı aralıklarda karşılaştırılır; eksik kaynak bir kombinasyonu iyi ya da kötü göstermez.</p>
    <div className="analysis-table-scroll"><table className="analysis-table study-table"><thead><tr><th>Kaynaklar</th><th>Precision</th><th>Recall</th><th>F1</th><th>Yanlış alarm</th><th>AUROC</th><th>Top-1</th></tr></thead>
    <tbody>{rows.map(([key, v]) => <tr key={key}><th>{methods[key] || key}</th>{[v.precision, v.recall, v.f1, v.false_alarm_rate, v.auroc, v.top1].map((value, i) => <td key={i}>{value == null ? "—" : percent.format(value)}</td>)}</tr>)}</tbody></table></div></details>;
}

function ScoreChart({ run, method, selected, onSelect }) {
  const buckets = run.result.time_buckets.map(b => b.window_start).sort();
  if (buckets.length < 2) return null;
  const byService = {};
  for (const w of run.result.windows) {
    const value = w.scores[method];
    if (value == null) continue;
    (byService[w.service] ||= {})[w.window_start] = value;
  }
  const peak = name => Math.max(...Object.values(byService[name] || {0: 0}));
  const target = run.service !== "normal" && byService[run.service] ? [run.service] : [];
  const others = Object.keys(byService).filter(name => !target.includes(name)).sort((a, b) => peak(b) - peak(a)).slice(0, 3);
  const shown = [...target, ...others];
  if (!shown.length) return null;
  const W = 640, H = 220, L = 40, R = 12, T = 14, B = 34, max = 4;
  const x = i => L + i * (W - L - R) / (buckets.length - 1);
  const y = v => T + (1 - Math.min(v, max) / max) * (H - T - B);
  const palette = ["#76b7ff", "#e9a25b", "#a58bf2", "#5fc6a4"];
  const faultStart = run.fault_start;
  return <figure className="score-chart"><figcaption>Servislerin sapması · {methods[method]} · 1 üstü = anormal</figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Zaman içinde servis anomali skorları">
      {faultStart && buckets.findIndex(b => b >= faultStart) >= 0 && <rect x={x(buckets.findIndex(b => b >= faultStart)) - 6} y={T} width={W - R - x(buckets.findIndex(b => b >= faultStart)) + 6} height={H - T - B} fill="#d79c59" opacity="0.08"/>}
      {[0, 1, 2, 3, 4].map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 1 ? "#d79c59" : "#26394d"} strokeDasharray={v === 1 ? "5 4" : ""}/><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#8aa3bb">{v}</text></g>)}
      {buckets.map((b, i) => <text key={b} x={x(i)} y={H - 12} textAnchor={i === buckets.length - 1 ? "end" : i === 0 ? "start" : "middle"} fontSize="11" fill={b === selected ? "#ecf5ff" : "#8aa3bb"} style={{cursor: "pointer"}} onClick={() => onSelect(b)}>{time.format(new Date(b)).slice(0, 5)}</text>)}
      {shown.map((name, k) => ({ name, k })).reverse().map(({ name, k }) => { const points = buckets.map((b, i) => byService[name][b] == null ? null : [x(i), y(byService[name][b])]).filter(Boolean); return <g key={name}><polyline points={points.map(p => p.join(",")).join(" ")} fill="none" stroke={palette[k]} strokeWidth={k === 0 && target.length ? 4 : 2} strokeDasharray={k === 0 && target.length ? undefined : "7 5"}/>{points.map(([px, py], i) => <circle key={i} cx={px} cy={py} r="3.5" fill={palette[k]}/>)}</g>; })}
    </svg>
    <div className="score-legend">{shown.map((name, k) => <span key={name}><i style={{background: palette[k]}}/>{serviceTitle(name)}{k === 0 && target.length ? " · test hedefi" : ""}</span>)}<span><i className="dash"/>Eşik (1)</span>{faultStart && <span><i className="fault"/>Arıza aralığı</span>}</div>
  </figure>;
}
