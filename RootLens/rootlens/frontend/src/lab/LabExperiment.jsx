import { useContext, useEffect, useRef, useState } from "react";
import Ring from "../charts/Ring";
import { isLab, isPreview, request } from "../api";
import { labScenarios } from "../lib/labels";
import { StudyContext } from "../state/StudyContext";
import { Banner, Button, Card, PageHead, Points, Stepper } from "../ui";
import Icon from "../ui/Icon";

const fields = [["normal_start", "Normal başlangıç"], ["normal_end", "Normal bitiş"], ["target_start", "Test başlangıcı"], ["target_end", "Test bitişi"]];
const livePhases = { starting: "Servisler hazırlanıyor", normal: "Normal trafik ölçülüyor", control: "Kontrol dakikası ölçülüyor", fault: "Arıza uygulanıyor", done: "Deney tamamlandı" };
const phaseStep = { starting: 0, normal: 1, control: 1, fault: 2, done: 3 };
const labServices = [["payment", "Ödeme servisi", "card"], ["order", "Sipariş servisi", "cart"]];
const localInput = (value) => {
  const date = new Date(value);
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
};

export default function LabExperiment({ go }) {
  const { analyze } = useContext(StudyContext);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [phase, setPhase] = useState(null);
  const [remaining, setRemaining] = useState(null);
  const [service, setService] = useState("payment");
  const [scenario, setScenario] = useState("down");
  const [times, setTimes] = useState({});
  const [bucket, setBucket] = useState(60);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  async function run(task) {
    setBusy(true); setError(""); setNotice("");
    try { await task(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const startLive = () => run(async () => {
    setPhase("starting");
    try {
      await request("/lab/experiment", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scenario, service }) });
      let failures = 0;
      while (alive.current) {
        let status;
        try { status = await request("/lab/experiment"); failures = 0; }
        catch (e) {
          // A single dropped poll must not abandon an experiment that keeps running on the server.
          if (++failures >= 10) throw e;
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        if (status.phase === "failed") throw new Error(status.message);
        if (status.phase === "idle") throw new Error("Sunucu yeniden başladığı için deney sonlandı. Deneyi yeniden başlatın.");
        if (status.phase === "done") {
          setPhase("done");
          await analyze(status.parameters, status, service, scenario);
          setNotice(`${status.normal_requests} normal, ${status.control_requests} kontrol ve ${status.fault_requests} arızalı istek ölçüldü.`);
          break;
        }
        setPhase(status.phase);
        setRemaining(status.ends_at ? Math.max(0, Math.ceil((new Date(status.ends_at) - Date.now()) / 1000)) : null);
        await new Promise((r) => setTimeout(r, 1000));
      }
    } finally { setRemaining(null); }
  });

  const loadExample = () => run(async () => {
    const preset = await request("/analysis/preset");
    setTimes(Object.fromEntries(fields.map(([key]) => [key, localInput(preset[key])])));
    setBucket(preset.bucket_seconds);
    await analyze(preset, null, "payment", "");
    setPhase("done");
  });

  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      await analyze({ ...Object.fromEntries(fields.map(([key]) => [key, new Date(times[key]).toISOString()])), bucket_seconds: bucket });
      setPhase("done");
    });
  };

  const step = phase ? phaseStep[phase] ?? 1 : 0;
  return (
    <>
      <PageHead title={isLab ? "Servis arızası deneyi" : "Örnek deney"} text={isLab ? "Bir servisi boz, etkisini gör." : "Hazır örnek veriyle prova."} />
      {isLab && <div className="card card--flat enter"><Stepper steps={[{ label: "Hazırlık" }, { label: "Normali ölç" }, { label: "Arızayı aç" }, { label: "Sonuç" }]} current={step} complete={step === 3} /></div>}
      {error && <Banner tone="bad">{error}</Banner>}
      {notice && <Banner tone="good">{notice}</Banner>}

      {isLab && (busy && phase && phase !== "done" ? (
        <Card className="running">
          <div className="running__main">
            <Ring value={phase === "starting" ? 0.05 : phase === "normal" ? 0.35 : phase === "control" ? 0.55 : 0.8} size={160} stroke={14} tone="accent" showTone={false} label={remaining != null ? `${remaining} sn` : ""} />
            <div className="stack">
              <h2 className="big-sm">{livePhases[phase] || "Deney sürüyor"}</h2>
              <p className="muted">Deney yaklaşık 90–100 saniye sürer. Bu sayfada kalabilirsin.</p>
            </div>
          </div>
        </Card>
      ) : (
        <>
          <Card title="1. Hangi servisi bozalım?" icon="target" delay={1}>
            <div className="tiles">
              {labServices.map(([key, label, icon]) => (
                <button type="button" key={key} className="tile" aria-pressed={service === key} disabled={busy} onClick={() => setService(key)}>
                  <Icon name={icon} size={30} />{label}
                </button>
              ))}
            </div>
          </Card>
          <Card title="2. Nasıl bozalım?" icon="bolt" delay={2}>
            <div className="pick-row">
              {Object.entries(labScenarios).map(([key, label]) => (
                <button type="button" key={key} className="pick" aria-pressed={scenario === key} disabled={busy} onClick={() => setScenario(key)}>
                  <Icon name={key === "down" ? "x-circle" : "clock"} size={16} />{label}
                </button>
              ))}
            </div>
            <Points items={["Önce normal siparişler ölçülür.", scenario === "down" ? "Sonra seçilen servis hata döndürür (HTTP 503)." : "Sonra seçilen servis her yanıtı 3 saniye bekletir.", "RootLens etkilenen servisleri ve kaynağı gösterir."]} />
          </Card>
          <div className="start-row">
            <Button variant="primary" size="lg" icon="play" disabled={busy} onClick={startLive}>{busy ? "Deney sürüyor…" : "Canlı deneyi başlat"}</Button>
          </div>
        </>
      ))}

      {isPreview && (
        <>
          <Card title="Hazır örnek" icon="sparkle" delay={1}>
            <p className="lead">Ödeme servisinin yavaşlayıp hata verdiği örnek telemetri.</p>
            <Button variant="primary" size="lg" icon="play" disabled={busy} onClick={loadExample}>{busy ? "İşleniyor…" : "Örnek ödeme deneyini aç"}</Button>
          </Card>
          <details className="card card--flat more">
            <summary>Kendi zaman aralığını gir</summary>
            <form className="stack" onSubmit={submit}>
              <div className="grid-2">
                {fields.map(([key, label]) => (
                  <label className="field" key={key}>{label}
                    <input type="datetime-local" step="1" required value={times[key] || ""} onChange={(e) => setTimes({ ...times, [key]: e.target.value })} />
                  </label>
                ))}
                <label className="field">Dakika uzunluğu (saniye)
                  <input type="number" min="10" max="3600" required value={bucket} onChange={(e) => setBucket(e.target.value)} />
                </label>
              </div>
              <p className="faint">One-Class SVM için servis başına en az altı tam normal dakika seçin.</p>
              <Button type="submit" variant="primary" disabled={busy}>{busy ? "İşleniyor…" : "Analizi çalıştır"}</Button>
            </form>
          </details>
        </>
      )}

      {phase === "done" && !busy && (
        <Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => go("sonuc")}>Sonucu gör</Button>
      )}
    </>
  );
}
