import { useEffect, useState } from "react";
import DotStrip from "../charts/DotStrip";
import Ring from "../charts/Ring";
import { links } from "../api";
import { stageCounts } from "../lib/derive";
import { formatDate, formatTime } from "../lib/format";
import { dataSources, faultTypes, presets, runLabel, serviceIcons, services } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, Card, PageHead, Points } from "../ui";
import { FaultExplainer } from "./parts";
import QueuePanel, { LiveCounters } from "./QueuePanel";
import { serviceCard } from "../lib/plain";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";

const IGNORED_FLAGS = ["loadGeneratorFloodHomepage", "emitRawPii"];

/** Choose a service and a fault, press one button. Everything else happens on its own. */
export default function Experiment({ go }) {
  const { liveRun, liveEntry, finishedRun, issue } = useStudy();
  const expired = !!liveRun?.integrity?.expired;
  let view;
  if (liveEntry && !liveRun) view = <Card><p className="muted">Açık deney yükleniyor…</p></Card>;
  else if (liveRun && expired) view = <Expired run={liveRun} />;
  else if (liveRun) view = <Running run={liveRun} />;
  else if (finishedRun?.phase === "complete") view = <Finished run={finishedRun} go={go} />;
  else view = <Setup stopped={finishedRun?.phase === "cancelled"} />;
  return (
    <>
      <PageHead title="Yeni deney" text="Bir servisi bozalım, RootLens bulabilecek mi görelim." />
      {issue && <Banner tone="bad">{issue}</Banner>}
      {view}
      <details className="fold">
        <summary>Otomatik deney kuyruğu ve geçmiş deneyler</summary>
        <QueuePanel />
        <button type="button" className="link-btn" onClick={() => go("deney")}>Geçmiş deneyleri aç →</button>
      </details>
    </>
  );
}

/** A plain vertical list: one choice, always visible, nothing hidden in a menu. */
function ChoiceList({ label, items, value, onPick, disabled }) {
  return (
    <ul className="choice-list" role="radiogroup" aria-label={label}>
      {items.map((item) => (
        <li key={item.key}>
          <button type="button" role="radio" aria-checked={value === item.key} disabled={disabled} onClick={() => onPick(item.key)}>
            <span className="choice-list__dot" aria-hidden="true" />
            <span><strong>{item.label}</strong>{item.note && <small>{item.note}</small>}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Setup({ stopped }) {
  const s = useStudy();
  const { service, variant } = s.form;
  const preset = presets[service];
  const types = faultTypes[service] || [];
  const type = types.find((item) => item.variants.some(([key]) => key === variant)) || types[0];
  const [problem, setProblem] = useState("");
  const [working, setWorking] = useState(false);
  useEffect(() => {
    const wanted = new URLSearchParams(location.hash.split("?")[1] || "").get("servis");
    if (wanted && services[wanted]) s.setService(wanted);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The data check used to be a separate step; now it runs by itself when the button is pressed.
  async function begin() {
    setProblem(""); setWorking(true);
    try {
      const data = await s.check();
      if (!data) return;
      const target = data.targets?.[service];
      const flags = (data.features?.active_flags || []).filter((f) => !IGNORED_FLAGS.includes(f.flag));
      if (!target?.all_sources_observed) {
        const missing = (target?.missing_sources || []).map((k) => dataSources.find((d) => d.key === k)?.plain || k).join(", ");
        setProblem(`${services[service]} servisinden şu veri gelmiyor: ${missing || "hedef servis"}. Mağazanın çalıştığından emin ol, bir iki dakika sonra tekrar dene.`);
        return;
      }
      if (flags.length) { setProblem("Önce açık arıza ayarlarını kapat: " + flags.map((f) => f.flag).join(", ")); return; }
      await s.start();
    } finally { setWorking(false); }
  }

  return (
    <>
      {stopped && <Banner tone="mid">Son deney durduruldu. Yeni bir deney başlatabilirsin.</Banner>}
      <Card title="1. Hangi parçaya test hatası verelim?" icon="target">
        <ChoiceList label="Parça" value={service} disabled={working || s.busy} onPick={s.setService}
          items={Object.entries(services).map(([key, label]) => ({ key, label, note: "" }))} />
      </Card>

      {service !== "normal" && (
        <Card title="2. Nasıl bir hata olsun?" icon="bolt">
          <ChoiceList label="Hata türü" value={type?.key} disabled={working || s.busy} onPick={(key) => s.setVariant(types.find((item) => item.key === key).variants[0][0])}
            items={types.map((item) => ({ key: item.key, label: item.label, note: item.note || "" }))} />
          {type && type.variants.length > 1 && (
            <>
              <p className="label">Ne kadar şiddetli?</p>
              <ChoiceList label="Şiddet" value={variant} disabled={working || s.busy} onPick={s.setVariant}
                items={type.variants.map(([key, label]) => ({ key, label, note: "" }))} />
            </>
          )}
          <FaultExplainer service={service} variant={variant} compact />
        </Card>
      )}

      {problem && <Banner tone="bad">{problem}</Banner>}
      <div className="start-row">
        <Button variant="primary" size="lg" icon="play" disabled={working || s.busy || !!s.liveEntry} onClick={begin}>
          {working || s.busy ? "Hazırlanıyor…" : "Deneyi başlat"}
        </Button>
        
      </div>
    </>
  );
}

function Expired({ run }) {
  const s = useStudy();
  return (
    <Card title="Eski bir deney açık kalmış" icon="alert">
      <p className="lead">{formatDate(run.started_at)} tarihinde başlayan deney tamamlanmamış. Yenisini başlatmak için önce bunu kapat. Kaydı silinmez.</p>
      <Button variant="primary" disabled={s.busy} onClick={() => s.act(run.id, "stop")}>Eski deneyi kapat</Button>
    </Card>
  );
}

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  return now;
}

function Running({ run }) {
  const s = useStudy();
  const { openModal, closeModal } = useModal();
  const now = useNow();
  const counts = stageCounts(run);
  const model = run.result?.model?.services?.[run.service];
  const ready = (run.service === "normal" || !!model) && run.result?.evaluation?.common_windows > 0 && !run.integrity?.expired;
  const manual = run.configuration?.fault_variant === "latency";
  const last = run.windows.at(-1);
  const end = last ? new Date(last.start).getTime() + (run.window_seconds + run.ingestion_grace_seconds) * 1000 : null;
  const remaining = end ? Math.max(0, Math.ceil((end - now) / 1000)) : 0;
  const step = run.phase === "baseline" ? 1 : 2;
  const headline = run.phase === "baseline" ? "Normal davranış ölçülüyor"
    : run.phase === "ready" ? (ready ? "Şimdi arızayı açabilirsin" : "Veri eksik, deney durdurulmalı") : "Arıza açık, ölçülüyor";
  const timing = run.phase === "ready" ? "Normal ölçüm bitti."
    : remaining ? `Tahmini bitiş saati ${formatTime(new Date(end).toISOString())}` : "Ölçümler işleniyor…";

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
      <Card className="running">
        <p className="steps-inline">
          <span className={step === 1 ? "is-now" : "is-done"}>1 · Normal ölçüm</span>
          <Icon name="chevron-right" size={14} />
          <span className={step === 2 ? "is-now" : ""}>2 · Arıza</span>
          <Icon name="chevron-right" size={14} />
          <span>3 · Sonuç</span>
        </p>
        <div className="running__main">
          <Ring value={counts.total ? counts.collected / counts.total : null} size={140} stroke={12} tone="accent" showTone={false} label={`${counts.collected}/${counts.total} dakika`} />
          <div className="stack">
            <p className="kicker">{runLabel(run, true)}</p>
            <h2 className="big-sm">{headline}</h2>
            <p className="muted" role="status">{timing}</p>
            <DotStrip windows={run.windows} legend={false} />
          </div>
        </div>
        {run.phase === "ready" && !ready && <Banner tone="bad">Eksik veri normal sayılmaz. Deneyi durdurup mağazanın çalıştığını kontrol et.</Banner>}
        <div className="row">
          {run.phase === "ready" && ready && !manual && (
            <Button variant="primary" size="lg" icon="bolt" disabled={s.busy} onClick={() => s.act(run.id, "apply-fault")}>
              {s.busy ? "Arıza doğrulanıyor…" : run.service === "normal" ? "Devam et" : "Arızayı aç"}
            </Button>
          )}
          <Button variant="ghost" icon="stop" disabled={s.busy} onClick={confirmStop}>Durdur</Button>
        </div>
      </Card>
      {run.fault_marked_at && <LiveCounters runId={run.id} remaining={remaining} />}
      {run.phase === "ready" && manual && <ManualLatency run={run} ready={ready} />}
      {run.control && ["conflict", "retry"].includes(run.control.state) && <Banner tone="bad">{run.control.last_error || "Arıza ayarı kontrol ediliyor."}</Banner>}
      {run.fault_marked_at && !run.control && (
        <Banner tone="mid">Bu arızayı elle açtın. Bitince <a href={links.featureFlags} target="_blank" rel="noreferrer">arıza ayarları sayfasında</a> <code>{run.flag}</code> ayarını kapat.</Banner>
      )}
    </>
  );
}

function ManualLatency({ run, ready }) {
  const s = useStudy();
  return (
    <Card title="Ödeme yavaşlatmayı elle uygula" icon="clock">
      <Points items={[
        <>Proje klasöründe <code>ODEME-YAVASLAT.cmd</code> dosyasını çalıştır.</>,
        "Pencerede “gecikme etkin” yazısını bekle.",
        <>Aşağıdaki düğmeye bas. Deney bitince <code>ODEME-NORMAL.cmd</code> ile gecikmeyi kaldır.</>,
      ]} />
      <Button variant="primary" icon="check" disabled={s.busy || !ready} onClick={() => s.act(run.id, "fault")}>Gecikmeyi uyguladım</Button>
    </Card>
  );
}

function Finished({ run, go }) {
  const { clearFinished } = useStudy();
  return (
    <Card className="finished">
      <svg className="finished__check" viewBox="0 0 80 80" aria-hidden="true">
        <circle cx="40" cy="40" r="36" />
        <path d="M24 41 l11 11 l21 -24" pathLength="1" />
      </svg>
      <h2 className="big-sm">Deney tamamlandı</h2>
      <p className="muted">{runLabel(run)} · {formatDate(run.started_at)}</p>
      <div className="row" style={{ justifyContent: "center" }}>
        <Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => go("analiz/" + run.id)}>Analize bak</Button>
        <Button variant="ghost" icon="refresh" onClick={clearFinished}>Yeni deney</Button>
      </div>
    </Card>
  );
}
