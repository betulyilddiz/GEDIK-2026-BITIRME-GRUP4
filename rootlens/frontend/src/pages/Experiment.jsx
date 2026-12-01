import { useEffect, useState } from "react";
import DotStrip from "../charts/DotStrip";
import Ring from "../charts/Ring";
import { api, links } from "../api";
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
import { RunFacts } from "./details";

const IGNORED_FLAGS = ["loadGeneratorFloodHomepage", "emitRawPii"];

const tabsDef = [["yeni", "Yeni deney"], ["calisan", "Çalışan deney"]];

/** Four separate places: start one, watch the running one, look back, or let the queue run them. */
export default function Experiment({ go, tab }) {
  const { liveRun, liveEntry, finishedRun, issue } = useStudy();
  const current = tabsDef.some(([key]) => key === tab) ? tab : liveEntry ? "calisan" : "yeni";
  const expired = !!liveRun?.integrity?.expired;
  let body;
  if (current === "yeni") {
    body = liveEntry
      ? <div className="empty-state"><p>Şu anda çalışan bir deney var. Yeni deney, çalışan bitince başlatılabilir.</p><Button variant="primary" onClick={() => go("deney/calisan")}>Çalışan deneye git</Button></div>
      : <Setup stopped={finishedRun?.phase === "cancelled"} />;
  } else if (current === "calisan") {
    if (liveEntry && !liveRun) body = <p className="faint">Çalışan deney yükleniyor…</p>;
    else if (liveRun && expired) body = <Expired run={liveRun} />;
    else if (liveRun) body = <Running run={liveRun} />;
    else if (finishedRun?.phase === "complete") body = <Finished run={finishedRun} go={go} />;
    else body = <div className="empty-state"><p>Çalışan deney yok.</p><Button variant="primary" onClick={() => go("deney/yeni")}>Yeni deney</Button></div>;
  } else if (current === "gecmis") {
    body = <History go={go} />;
  } else {
    body = <QueuePanel />;
  }
  return (
    <>
      <h1 className="page-title">Deney Laboratuvarı</h1>
      {issue && <Banner tone="bad">{issue}</Banner>}
      <nav className="lab-tabs lab-tabs--mobile" role="tablist" aria-label="Deney">
        {tabsDef.map(([key, label]) => (
          <button type="button" role="tab" key={key} aria-selected={current === key} onClick={() => go("deney/" + key)}>{label}{key === "calisan" && liveEntry ? " ●" : ""}</button>
        ))}
      </nav>
      {(current === "gecmis" || current === "kuyruk") && (
        <button type="button" className="link-btn lab-back" onClick={() => go("deney")}>← {liveEntry ? "Çalışan deney" : "Yeni deney"}</button>
      )}
      {body}
    </>
  );
}

/** Every finished experiment, newest first. Its records live on the service page; this only points there. */
function History({ go }) {
  const { runs } = useStudy();
  const { openModal, closeModal } = useModal();
  const [shown, setShown] = useState(15);
  const list = (runs || []).filter((r) => r.phase === "complete" || (r.phase === "cancelled" && r.started_at));
  if (!list.length) return <div className="empty-state"><p>Henüz deney yok.</p></div>;
  return (
    <div className="stack">
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Deney</th><th>Başlangıç</th><th>Durum</th><th /></tr></thead>
        <tbody>{list.slice(0, shown).map((r) => (
          <tr key={r.id} className="is-click" tabIndex={0}
            onClick={() => openModal({ title: runLabel(r), icon: "flask", side: true, content: <RunFacts run={r} go={go} close={closeModal} /> })}>
            <th scope="row">{runLabel(r, true)}</th>
            <td className="num">{formatDate(r.started_at)}</td>
            <td>{r.phase === "complete" ? "Tamamlandı" : "Durduruldu"}</td>
            <td className="row-actions"><Icon name="chevron-right" size={16} /></td>
          </tr>
        ))}</tbody>
      </table></div>
      {list.length > shown && <button type="button" className="link-btn" onClick={() => setShown(shown + 15)}>Daha fazla ({shown} / {list.length})</button>}
    </div>
  );
}

/** A plain vertical list: one choice, always visible, nothing hidden in a menu. */
function ChoiceList({ label, items, value, onPick, disabled, pills }) {
  return (
    <ul className={"choice-list" + (pills ? " choice-list--pills" : "")} role="radiogroup" aria-label={label}>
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

const meaning = {
  payment: { "25%": "Ödeme isteklerinin %25'i hata verir.", "50%": "Ödeme isteklerinin %50'si hata verir.", "100%": "Bütün ödeme istekleri hata verir.",
    unreachable: "Ödeme servisi hiç yanıt vermez; bütün ödeme istekleri hata verir.", latency: "Ödeme istekleri 500 ms gecikir. Elle uygulanır, kuyruğa eklenemez." },
  cart: { "25%": "Sepeti boşaltma isteklerinin %25'i hata verir.", "50%": "Sepeti boşaltma isteklerinin %50'si hata verir.", "100%": "Sepeti boşaltma isteklerinin hepsi hata verir." },
  ad: { on: "Reklam isteklerinin yaklaşık %10'u hata verir.", highcpu: "Reklam servisi işlemciyi aşırı kullanır, yanıtlar yavaşlar." },
  shipping: { "5sec": "ABD dışındaki siparişlerde kargo teklifi 5 sn gecikir.", "10sec": "ABD dışındaki siparişlerde kargo teklifi 10 sn gecikir." },
  normal: { none: "Arıza uygulanmaz; sistemin normal hâli ölçülür." },
};

/** What the chosen fault means in one sentence, and how many real requests it touches (measured rate x fault duration x failing share). */
function FaultMeaning({ service, variant }) {
  const [impact, setImpact] = useState(null);
  useEffect(() => {
    setImpact(null);
    let alive = true;
    api.faultImpact(service, variant).then((d) => alive && setImpact(d)).catch(() => alive && setImpact({ countable: false }));
    return () => { alive = false; };
  }, [service, variant]);
  const round = (n) => Math.max(0, Math.round(n));
  return (
    <div className="setup-meaning" aria-live="polite">
      <p><b>{meaning[service]?.[variant] || ""}</b></p>
      {impact?.countable && (
        <p className="faint num">
          Şu an dakikada ≈{round(impact.per_minute)} {impact.noun} geliyor. Arıza {impact.fault_minutes} dk sürer:
          ≈{round(impact.requests)} istekten ≈{round(impact.affected)}'{round(impact.affected) === 1 ? "i" : "i"} bozulur.
        </p>
      )}
    </div>
  );
}

function Setup({ stopped }) {
  const s = useStudy();
  const { service, variant } = s.form;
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

  const variants = Object.entries(presets[service]?.variants || {});
  return (
    <>
      {stopped && <Banner tone="mid">Son deney durduruldu. Yeni bir deney başlatabilirsin.</Banner>}
      <section className="setup-card" aria-label="Yeni deney">
        <h2>Yeni deney</h2>
        <div className="setup-row">
          <span className="setup-row__label">Servis</span>
          <ChoiceList pills label="Servis" value={service} disabled={working || s.busy} onPick={s.setService}
            items={Object.entries(services).map(([key, label]) => ({ key, label: key === "normal" ? "Arıza yok (kontrol)" : label }))} />
        </div>
        <div className="setup-row">
          <span className="setup-row__label">Arıza türü</span>
          {service === "normal"
            ? <p className="faint">Arıza uygulanmaz; yanlış alarm oranı ölçülür.</p>
            : <ChoiceList pills label="Arıza" value={variant} disabled={working || s.busy} onPick={s.setVariant} items={variants.map(([key, label]) => ({ key, label }))} />}
        </div>
        <FaultMeaning service={service} variant={variant} />
        {problem && <Banner tone="bad">{problem}</Banner>}
        <div className="setup-foot">
          <Button variant="primary" size="lg" icon="play" disabled={working || s.busy || !!s.liveEntry} onClick={begin}>
            {working || s.busy ? "Hazırlanıyor…" : "Deneyi başlat"}
          </Button>
        </div>
      </section>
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
    : remaining ? `Tahmini kalan süre ${Math.max(1, Math.ceil(remaining / 60))} dk · bitiş saati ${formatTime(new Date(end).toISOString())}` : "Ölçümler işleniyor…";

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
