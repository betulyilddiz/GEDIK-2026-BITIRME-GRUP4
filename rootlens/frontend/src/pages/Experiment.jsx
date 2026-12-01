import { useEffect, useState } from "react";
import DotStrip from "../charts/DotStrip";
import Ring from "../charts/Ring";
import { api, links } from "../api";
import { stageCounts } from "../lib/derive";
import { formatDate, formatTime } from "../lib/format";
import { dataSources, presets, runLabel, serviceIcons, services, variantIcons } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, Card, Chip, LinkButton, PageHead, Points, Stepper } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";

const steps = [{ label: "Hazırlık" }, { label: "Normali öğren" }, { label: "Arızayı aç" }, { label: "Sonuç" }];
const IGNORED_FLAGS = ["loadGeneratorFloodHomepage", "emitRawPii"];

export default function Experiment({ go }) {
  const { liveRun, liveEntry, finishedRun, issue } = useStudy();
  const expired = !!liveRun?.integrity?.expired;
  let view, current;
  if (liveEntry && !liveRun) { view = <Card><p className="muted">Açık deney yükleniyor…</p></Card>; current = 1; }
  else if (liveRun && expired) { view = <Expired run={liveRun} />; current = 0; }
  else if (liveRun) { view = <Running run={liveRun} go={go} />; current = liveRun.phase === "baseline" ? 1 : 2; }
  else if (finishedRun?.phase === "complete") { view = <Finished run={finishedRun} go={go} />; current = 3; }
  else { view = <Setup stopped={finishedRun?.phase === "cancelled"} />; current = 0; }
  return (
    <>
      <PageHead title="Yeni deney" text="Bir servisi boz, RootLens bulsun." />
      <div className="card card--flat enter"><Stepper steps={steps} current={current} complete={current === 3} /></div>
      {issue && <Banner tone="bad">{issue}</Banner>}
      {view}
    </>
  );
}

function Setup({ stopped }) {
  const s = useStudy();
  const { openModal } = useModal();
  const { service, variant } = s.form;
  const preset = presets[service];
  const hasCheck = s.diagnostic && s.checkedService === service;
  const target = hasCheck ? s.diagnostic.targets?.[service] : null;
  const coverage = !!target?.all_sources_observed;
  const activeFlags = (s.diagnostic?.features?.active_flags || []).filter((f) => !IGNORED_FLAGS.includes(f.flag));
  const blocked = s.busy || !!s.liveEntry || s.checking || !coverage || activeFlags.length > 0;
  // The readiness check used to be a separate button press; it now runs by itself for the chosen service.
  useEffect(() => {
    if (!s.liveEntry && !s.checking && !s.busy && s.checkedService !== service) s.check();
  }, [service]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {stopped && <Banner tone="mid">Son deney durduruldu. Kaydı silinmedi; yeni bir deney başlatabilirsin.</Banner>}
      <Card title="1. Hangi servisi bozalım?" icon="target" delay={1}>
        <div className="tiles">
          {Object.entries(services).map(([key, label]) => (
            <button type="button" key={key} className="tile" aria-pressed={service === key} disabled={s.busy || s.checking}
              onClick={() => s.setService(key)}>
              <Icon name={serviceIcons[key]} size={30} />{label}
              {key === "normal" && <small>arıza yok</small>}
            </button>
          ))}
        </div>
      </Card>
      {service !== "normal" && (
        <Card title="2. Nasıl bozalım?" icon="bolt" delay={2} onOpen={() => openModal({ title: "Bu arıza ne yapar?", icon: "bolt", content: <p className="lead">{preset.note}</p> })} hint="Ne yapar?">
          <div className="pick-row">
            {Object.keys(preset.variants).map((key) => (
              <button type="button" key={key} className="pick" aria-pressed={variant === key} disabled={s.busy} onClick={() => s.setVariant(key)}
                title={preset.variants[key]}>
                <Icon name={variantIcons[key] || "bolt"} size={16} />{preset.short[key]}
              </button>
            ))}
          </div>
          <FaultImpact service={service} variant={variant} fallback={preset.variants[variant]} />
        </Card>
      )}
      <Card title={`${service === "normal" ? 2 : 3}. Veri geliyor mu?`} icon="gauge" delay={3} headExtra={<span className="faint">kendiliğinden kontrol edilir</span>}>
        <div className="lights">
          {dataSources.map((src, i) => {
            const missing = target?.missing_sources?.includes(src.key);
            const state = s.checking ? "checking" : !hasCheck ? "idle" : missing ? "bad" : "good";
            return (
              <div key={src.key} className={`light is-${state}`} style={{ "--i": i }}>
                <span className="light__bulb"><Icon name={state === "good" ? "check" : state === "bad" ? "x" : src.icon} size={20} strokeWidth={state === "good" || state === "bad" ? 3 : 2} /></span>
                <strong>{src.plain}</strong>
                <small>{state === "good" ? "Geliyor" : state === "bad" ? "Gelmiyor" : state === "checking" ? "Bakılıyor…" : "Kontrol edilmedi"}</small>
              </div>
            );
          })}
        </div>
        {hasCheck && (coverage
          ? (activeFlags.length ? <Banner tone="bad">Önce açık arıza ayarlarını kapat: {activeFlags.map((f) => f.flag).join(", ")}</Banner>
            : <Banner tone="good">Veri hazır. Deneyi başlatabilirsin.</Banner>)
          : <Banner tone="bad">Eksik veri: {target?.missing_sources?.map((k) => dataSources.find((d) => d.key === k)?.plain || k).join(", ") || "hedef servis"}. Yük üretecini ve kaynakları kontrol et, sonra tekrar dene.</Banner>)}
        {hasCheck && !s.diagnostic.features?.reachable && <p className="faint">Arıza ayarları otomatik okunamadı. Başlamadan önce <a href={links.featureFlags} target="_blank" rel="noreferrer">arıza ayarları sayfasında</a> arızaların kapalı olduğunu doğrula.</p>}
        {s.checking && <p className="faint">Son bir dakikanın verisine bakılıyor; bu bir dakikaya kadar sürebilir.</p>}
        <div className="row">
          <Button icon="search" disabled={s.checking || s.busy} onClick={s.check}>{s.checking ? "Kontrol ediliyor…" : "Tekrar kontrol et"}</Button>
          <Button variant="ghost" icon="tune" onClick={() => openModal({ title: "Gelişmiş ayarlar", icon: "tune", content: <Advanced /> })}>Gelişmiş</Button>
        </div>
      </Card>
      <div className="start-row enter" style={{ "--delay": "calc(4 * var(--stagger))" }}>
        <Button variant="primary" size="lg" icon="play" disabled={blocked} onClick={s.start}>
          {s.busy ? "Başlatılıyor…" : "Deneyi başlat"}
        </Button>
        <span className="faint">{!hasCheck || s.checking ? "Veri kontrol ediliyor…" : blocked && !s.busy ? "Veri gelince açılır." : `${services[service]} · ${service === "normal" ? "arıza yok" : preset.short[variant]}`}</span>
      </div>
    </>
  );
}

const meaning = {
  payment: { "25%": "Ödeme isteklerinin %25'i hata verir.", "50%": "Ödeme isteklerinin %50'si hata verir.", "100%": "Bütün ödeme istekleri hata verir.",
    unreachable: "Ödeme servisi hiç yanıt vermez; bütün ödeme istekleri hata verir.", latency: "Ödeme istekleri 500 ms gecikir (elle uygulanır)." },
  cart: { "25%": "Sepeti boşaltma isteklerinin %25'i hata verir.", "50%": "Sepeti boşaltma isteklerinin %50'si hata verir.", "100%": "Sepeti boşaltma isteklerinin hepsi hata verir." },
  ad: { on: "Reklam isteklerinin yaklaşık %10'u hata verir.", highcpu: "Reklam servisi işlemciyi aşırı kullanır, yanıtlar yavaşlar." },
  shipping: { "5sec": "ABD dışı siparişlerde kargo teklifi 5 sn gecikir.", "10sec": "ABD dışı siparişlerde kargo teklifi 10 sn gecikir." },
};

/** What the chosen fault means, and how many real requests it touches (measured request rate x fault duration x failing share). */
function FaultImpact({ service, variant, fallback }) {
  const [impact, setImpact] = useState(null);
  useEffect(() => {
    setImpact(null);
    let alive = true;
    api.faultImpact(service, variant).then((d) => alive && setImpact(d)).catch(() => alive && setImpact({ countable: false }));
    return () => { alive = false; };
  }, [service, variant]);
  const round = (n) => Math.max(0, Math.round(n));
  return (
    <div className="impact-note">
      <p><b>{meaning[service]?.[variant] || fallback}</b></p>
      {impact?.countable && (
        <p className="faint">Şu an dakikada ≈{round(impact.per_minute)} {impact.noun} geliyor. Arıza {impact.fault_minutes} dk sürer: ≈{round(impact.requests)} istekten ≈{round(impact.affected)} tanesi bozulur.</p>
      )}
    </div>
  );
}

function Advanced() {
  const s = useStudy();
  return (
    <div className="stack">
      <label className="field">Yük etiketi
        <select value={s.form.loadProfile} onChange={(e) => s.setLoadProfile(e.target.value)}>
          <option value="normal">Normal yük</option>
          <option value="high">Yüksek yük (manuel)</option>
        </select>
      </label>
      <label className="field">Deney notu
        <input value={s.form.note} maxLength={300} onChange={(e) => s.setNote(e.target.value)} placeholder="Not (isteğe bağlı)" />
      </label>
      <p className="faint">Yük etiketi operatör beyanıdır; yük üretecinin hızını değiştirmez.</p>
    </div>
  );
}

function Expired({ run }) {
  const s = useStudy();
  return (
    <Card title="Eski deney yeni ölçümü engelliyor" icon="alert">
      <p className="lead">{formatDate(run.started_at)} tarihinde başlayan deney açık kalmış.</p>
      <Points items={["Eski “normal” ölçümüyle bugünkü arızayı karşılaştırmayacağız.", "Kaydı silmeden kapat, sonra yeni deney başlat."]} />
      <Button variant="primary" disabled={s.busy} onClick={() => s.act(run.id, "stop")}>Eski deneyi kapat</Button>
    </Card>
  );
}

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  return now;
}

function Running({ run, go }) {
  const s = useStudy();
  const { openModal, closeModal } = useModal();
  const now = useNow();
  const counts = stageCounts(run);
  const model = run.result?.model?.services?.[run.service];
  const ready = (run.service === "normal" || !!model) && run.result?.evaluation?.common_windows > 0 && !run.integrity?.expired;
  const manual = run.configuration?.fault_variant === "latency";
  const last = run.windows.at(-1);
  const end = last ? new Date(last.start).getTime() + (run.window_seconds + run.ingestion_grace_seconds) * 1000 : null;
  const transition = run.phase === "fault" && run.fault_start && now < new Date(run.fault_start).getTime();
  const remaining = end ? Math.max(0, Math.ceil((end - now) / 1000)) : 0;
  const headline = run.phase === "baseline" ? "Normal davranış öğreniliyor"
    : run.phase === "ready" ? (ready ? "Hazır! Şimdi arızayı aç" : "Veri eksik") : "Arıza izleniyor";
  const timing = run.phase === "ready" ? "Sıradaki adım: arızayı aç"
    : transition ? `Geçiş süresi · arızalı ölçüm ${formatTime(run.fault_start)} başlar`
      : remaining ? `Tahmini bitiş ${formatTime(new Date(end).toISOString())}` : "Ölçümler işleniyor";
  const confirmStop = () => openModal({
    title: "Deney durdurulsun mu?", icon: "stop",
    content: (
      <>
        <p className="lead">Ölçüm burada kesilir. Kayıt silinmez ama sonuç eksik kalır.</p>
        <div className="modal__foot">
          <Button variant="ghost" onClick={() => closeModal()}>Vazgeç</Button>
          <Button variant="danger" icon="stop" onClick={() => closeModal(() => s.act(run.id, "stop"))}>Durdur</Button>
        </div>
      </>
    ),
  });

  return (
    <>
      <Card className="running" delay={1}>
        <div className="running__main">
          <Ring value={counts.total ? counts.collected / counts.total : null} size={170} stroke={14} tone="accent" showTone={false}
            label={`${counts.collected}/${counts.total} dakika`} />
          <div className="stack">
            <div className="row"><Chip tone="accent" icon={serviceIcons[run.service]}>{runLabel(run, true)}</Chip><span className="live-dot" />canlı</div>
            <h2 className="big-sm">{headline}</h2>
            <p className="muted" role="status">{timing}</p>
            <DotStrip windows={run.windows} size="lg" />
          </div>
        </div>
        {run.phase === "ready" && !ready && <Banner tone="bad">Eksik veri normal sayılmaz. Deneyi durdurup kaynakları kontrol et.</Banner>}
        <div className="row">
          {run.phase === "ready" && ready && !manual && (
            <Button variant="primary" size="lg" icon="bolt" disabled={s.busy} onClick={() => s.act(run.id, "apply-fault")}>
              {s.busy ? "Arıza doğrulanıyor…" : run.service === "normal" ? "Arıza açmadan devam et" : "Arızayı aç"}
            </Button>
          )}
          {run.result && <Button iconRight="arrow-right" onClick={() => go(`sonuc/${run.id}`)}>Ara sonuçları gör</Button>}
          <Button variant="ghost" icon="stop" disabled={s.busy} onClick={confirmStop}>Durdur</Button>
          {run.phase === "ready" && run.flag && !manual && (
            <Button variant="ghost" icon="info" onClick={() => openModal({ title: "Otomatik bağlantı çalışmıyorsa", icon: "tune", content: <ManualFlag run={run} /> })}>Elle uygulama</Button>
          )}
        </div>
      </Card>
      {run.phase === "ready" && manual && <ManualLatency run={run} ready={ready} />}
      {run.control && <ControlStatus control={run.control} />}
      {run.fault_marked_at && !run.control && (
        <Banner tone="mid">Bu arızayı elle açtın. Normale dönmek için <a href={links.featureFlags} target="_blank" rel="noreferrer">arıza ayarları sayfasında</a> <code>{run.flag}</code> ayarını kapat. Elle açılan arıza otomatik geri alınmaz.</Banner>
      )}
    </>
  );
}

function ManualFlag({ run }) {
  const s = useStudy();
  const { closeModal } = useModal();
  return (
    <>
      <Points items={[
        <><a href={links.featureFlags} target="_blank" rel="noreferrer">Arıza ayarları</a> sayfasını aç.</>,
        <><code>{run.flag}</code> ayarını <strong>{run.configuration?.fault_variant}</strong> yap.</>,
        "Yalnız ayarı gerçekten uyguladıktan sonra aşağıdaki düğmeye bas.",
      ]} />
      <div className="modal__foot"><Button variant="primary" disabled={s.busy} onClick={() => closeModal(() => s.act(run.id, "fault"))}>Arızayı elle uyguladım</Button></div>
    </>
  );
}

function ManualLatency({ run, ready }) {
  const s = useStudy();
  return (
    <Card title="Ödeme yavaşlatmayı elle uygula" icon="clock" delay={2}>
      <ol className="manual-steps">
        <li><span>1</span><div>Proje klasöründe <code>ODEME-YAVASLAT.cmd</code> dosyasını çalıştır.</div></li>
        <li><span>2</span><div>Pencerede “gecikme etkin” yazısını bekle.</div></li>
        <li><span>3</span><div>Aşağıdaki düğmeye bas. Deney bitince <code>ODEME-NORMAL.cmd</code> ile gecikmeyi kaldır.</div></li>
      </ol>
      <Button variant="primary" icon="check" disabled={s.busy || !ready} onClick={() => s.act(run.id, "fault")}>Gecikmeyi uyguladım</Button>
    </Card>
  );
}

function ControlStatus({ control }) {
  if (control.state === "restored") return <Banner tone="good">Arızanın kapalı olduğu doğrulandı.</Banner>;
  if (control.state === "applied") return <Banner tone="accent" icon="bolt">Arıza açık. Deney bitince veya durdurulunca geri alınacak.</Banner>;
  if (["conflict", "retry"].includes(control.state)) return <Banner tone="bad">{control.last_error || "Arıza ayarı kontrol ediliyor."}</Banner>;
  return <Banner tone="accent">{control.last_error || "Arıza ayarı kontrol ediliyor."}</Banner>;
}

function Finished({ run, go }) {
  const { clearFinished } = useStudy();
  return (
    <Card className="finished" delay={1}>
      <svg className="finished__check" viewBox="0 0 80 80" aria-hidden="true">
        <circle cx="40" cy="40" r="36" />
        <path d="M24 41 l11 11 l21 -24" pathLength="1" />
      </svg>
      <h2 className="big-sm">Deney tamamlandı</h2>
      <p className="muted">{runLabel(run)} · {formatDate(run.started_at)}</p>
      {run.control?.state && run.control.state !== "restored" && <ControlStatus control={run.control} />}
      <div className="row" style={{ justifyContent: "center" }}>
        <Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => go(`sonuc/${run.id}`)}>Sonucu gör</Button>
        <LinkButton icon="download" href={links.exportRun(run.id)}>Veriyi indir</LinkButton>
        <Button variant="ghost" icon="refresh" onClick={clearFinished}>Yeni deney</Button>
      </div>
    </Card>
  );
}
