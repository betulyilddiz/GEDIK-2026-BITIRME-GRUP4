import { useState } from "react";
import Bars from "../charts/Bars";
import Donut from "../charts/Donut";
import LineChart from "../charts/LineChart";
import { useSources } from "../hooks/usePooled";
import { alarmSlices, answerFor, buckets, isNormalRun, scoreOf, stageCounts, windowState } from "../lib/derive";
import { duration, formatClock, formatTime, number, percent, signalValue } from "../lib/format";
import { cellRates, gradeModel, measures } from "../lib/grade";
import { matrixColumns, methods, roles, runLabel, serviceName, serviceTitle, sourceByKey, variantLabel } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, Chip, Fact, Points, Segmented } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import ServiceJourney from "./ServiceJourney";
import { ConfusionMatrix } from "../pages/ModelReport";

const stateChip = {
  anomaly: ["bad", "Tuhaf (normalden saptı)"],
  normal: ["good", "Normal"],
  missing: ["none", "Veri yetersiz"],
  absent: ["none", "Ölçüm yok"],
};
const mismatchText = { false_alarm: "Yanlış alarm: bu dakika aslında normaldi", missed: "Kaçırıldı: bu dakikada arıza vardı" };

/** Why a service looked strange: one bar per data source, threshold at 1. */
export function EvidenceList({ window }) {
  const entries = Object.entries(window?.evidence || {}).sort((a, b) => (b[1].score ?? 0) - (a[1].score ?? 0));
  if (!entries.length) return <p className="muted">Bu dakika için kanıt kaydı yok.</p>;
  return (
    <ul className="evidence">
      {entries.map(([source, item]) => {
        const info = sourceByKey[source];
        const strange = (item.score ?? 0) > 1;
        return (
          <li key={source} className={strange ? "is-strange" : ""}>
            <span className="evidence__src"><Icon name={info?.icon || "box"} size={16} />{info?.plain || source}</span>
            <span className="evidence__text"><strong>{item.signal}</strong>: {signalValue(item.signal, item.value)}
              <small> · eşik {signalValue(item.signal, item.threshold)}</small></span>
            <span className="evidence__bar" title={`Sapma puanı ${number(item.score)} (1'in üstü tuhaf)`}>
              <span className="evidence__fill" style={{ width: `${Math.min(100, ((item.score ?? 0) / 4) * 100)}%` }} />
              <span className="evidence__limit" />
            </span>
            <Chip tone={strange ? "bad" : "good"}>{strange ? "Tuhaf" : "Normal"}</Chip>
          </li>
        );
      })}
    </ul>
  );
}

function DetailLink() {
  return null;   // the separate technical-details page was removed; its useful parts are on the result page
}

function OldDetailLink({ run, anchor }) {
  const { closeModal } = useModal();
  return (
    <div className="modal__foot">
      <Button variant="primary" iconRight="arrow-right"
        onClick={() => closeModal(() => { location.hash = `#/sonuc/${run.id}/ayrinti${anchor ? "?" + anchor : ""}`; })}>
        Tüm ayrıntılar
      </Button>
    </div>
  );
}

export function ServiceModal({ service }) {
  const { resultRun: run, model, windowStart } = useStudy();
  if (!run?.result) return <p className="muted">Sonuç yükleniyor…</p>;
  const answer = answerFor(run, model, windowStart);
  const bucket = answer.bucket;
  const { window } = scoreOf(run, service, bucket?.window_start, model);
  const { state, mismatch } = windowState(window, model);
  const place = answer.candidates.findIndex((c) => c.service === service);
  const candidate = answer.candidates[place];
  const role = place === 0 && !answer.tied ? "root_candidate" : candidate?.role === "root_candidate" ? "anomalous" : candidate?.role;
  const cols = buckets(run);
  const values = cols.map((b) => scoreOf(run, service, b.window_start, model).score ?? null);
  const bandFrom = cols.findIndex((b) => run.fault_start && b.window_start >= run.fault_start);
  const callers = (bucket?.edges || []).filter((e) => e.callee === service);
  const callees = (bucket?.edges || []).filter((e) => e.caller === service);
  return (
    <>
      <div className="row">
        {role && <Chip tone={roles[role].tone} size="lg">{roles[role].label}</Chip>}
        <Chip tone={stateChip[state][0]}>{stateChip[state][1]}</Chip>
        {mismatch && <Chip tone="mid" icon="alert">{mismatchText[mismatch]}</Chip>}
      </div>
      <p className="faint">{methods[model]} · {formatClock(bucket?.window_start)} dakikası · teknik adı <code>{service}</code></p>
      <section className="stack-sm">
        <h3 className="modal-sub">Bu servisin verisi nereden geldi, ne oldu?</h3>
        <ServiceJourney run={run} service={service} windowStart={bucket?.window_start} model={model} />
      </section>
      {values.some((v) => v != null) && (
        <section className="stack-sm">
          <h3 className="modal-sub">Zaman içinde ne kadar tuhaftı?</h3>
          <LineChart xLabels={cols.map((b) => formatClock(b.window_start))} bandFrom={bandFrom}
            selected={cols.findIndex((b) => b.window_start === bucket?.window_start)} thresholdLabel="Tuhaflık eşiği"
            series={[{ key: service, label: serviceName(service), color: "var(--series-1)", values, strong: true }]}
            label={`${serviceName(service)} sapma puanı`} />
        </section>
      )}
      <section className="stack-sm">
        <h3 className="modal-sub">Neden?</h3>
        <EvidenceList window={window} />
      </section>
      {(callers.length > 0 || callees.length > 0) && (
        <section className="stack-sm">
          <h3 className="modal-sub">Kimlerle konuşuyor?</h3>
          <Points items={[
            ...callers.map((e) => ({ icon: "arrow-right", text: <><strong>{serviceName(e.caller)}</strong> bunu çağırdı · {e.traces} trace</> })),
            ...callees.map((e) => ({ icon: "arrow-right", text: <>Bu, <strong>{serviceName(e.callee)}</strong> servisini çağırdı · {e.traces} trace</> })),
          ]} />
        </section>
      )}
      {candidate && (
        <div className="facts">
          <Fact label="Aday sırası" value={`${place + 1}. sıra`} />
          <Fact label="Sıralama puanı" value={number(candidate.rank_score)} />
          <Fact label="Sapma puanı" value={number(candidate.score)} />
        </div>
      )}
      <div className="modal__foot">
        <Button icon="doc" onClick={() => { location.hash = `#/sonuc/${run.id}/kayitlar?servis=${encodeURIComponent(service)}`; }}>{serviceName(service)} servisinin logları</Button>
      </div>
    </>
  );
}

export function MinuteModal({ service, windowStart }) {
  const { resultRun: run, model } = useStudy();
  const { window } = scoreOf(run, service, windowStart, model);
  const { state, mismatch } = windowState(window, model);
  return (
    <>
      <div className="row">
        <Chip tone={stateChip[state][0]} size="lg">{stateChip[state][1]}</Chip>
        {window?.expected && <Chip tone="none" icon="info">Deneyde: {window.expected === "anomaly" ? "arızalı" : "normal"}</Chip>}
        {mismatch && <Chip tone="mid" icon="alert">{mismatchText[mismatch]}</Chip>}
      </div>
      <p className="faint">{serviceTitle(service)} · {formatTime(windowStart)} · {methods[model]}</p>
      <ServiceJourney run={run} service={service} windowStart={windowStart} model={model} />
      {window && (
        <Points items={[
          { icon: "check", text: <>Gelen veri: <strong>{window.sources_present.map((s) => sourceByKey[s]?.plain || s).join(", ") || "yok"}</strong></> },
          window.sources_missing.length > 0 && { icon: "x", text: <>Eksik veri: <strong>{window.sources_missing.map((s) => sourceByKey[s]?.plain || s).join(", ")}</strong></> },
        ]} />
      )}
    </>
  );
}

export function ModelModal({ modelKey }) {
  const { resultRun: run } = useStudy();
  const r = run?.result?.evaluation?.methods?.[modelKey];
  if (!r) return <p className="muted">Bu model için sonuç yok.</p>;
  const normal = isNormalRun(run);
  const grade = gradeModel(r, normal);
  const keys = normal ? ["false_alarm_rate"] : ["precision", "recall", "f1", "false_alarm_rate", "top1"];
  const seconds = run.detection_seconds?.[modelKey];
  return (
    <>
      <div className="row"><Chip tone={grade.tone} size="lg">{grade.label}</Chip><span className="faint">{runLabel(run, true)}</span></div>
      <h3 className="modal-sub">Karmaşıklık matrisi</h3>
      <ConfusionMatrix c={r} />
      <Bars showTone label="Ölçütler" rows={keys.map((key) => ({
        key, label: measures[key].plain, note: measures[key].explain(r), value: r[key], tone: undefined,
      }))} invert={false} />
      <p className="faint">
        {keys.includes("false_alarm_rate") && "Yanlış alarmda düşük değer iyidir. "}
        {!normal && modelKey in (run.detection_seconds || {}) && `İlk fark etme: ${seconds == null ? "yok" : duration(seconds) + " (veri toplama beklemeleri dahil)"}. `}
        Tek deneyde dakika sayısı az olduğu için yüzdeler yuvarlak görünebilir.
      </p>
      <DetailLink run={run} />
    </>
  );
}

export function AlarmModal({ modelKey }) {
  const { resultRun: run } = useStudy();
  const r = run?.result?.evaluation?.methods?.[modelKey];
  if (!r) return null;
  const slices = alarmSlices(r);
  return (
    <>
      <Donut data={slices} size={180} centerLabel="dakika" label="Alarm sonuçları" />
      <Points items={slices.map((s) => ({ icon: "chevron-right", text: <><strong>{s.label}:</strong> {s.text} · <span className="num">{s.value}</span></> }))} />
      <p className="faint">{methods[modelKey]} · {run.result.evaluation.common_windows} dakika her modelde ortak değerlendirildi.</p>
    </>
  );
}

export function SourcesModal({ modelKey }) {
  const { resultRun: run, completedCount } = useStudy();
  const [scope, setScope] = useState("run");
  const pooled = useSources(completedCount || null);
  const matrix = scope === "run" ? run?.result?.model_matrix : pooled.data;
  const row = matrix?.rows?.[modelKey];
  return (
    <>
      <Segmented label="Kapsam" value={scope} onChange={setScope}
        options={[{ value: "run", label: "Bu deney" }, { value: "all", label: `Tüm deneyler${pooled.data ? " (" + pooled.data.runs + ")" : ""}` }]} />
      {!row ? <p className="muted">{scope === "all" && pooled.loading ? "Yükleniyor…" : "Bu model için veri yok."}</p> : (
        <>
          <h3 className="modal-sub">Yakaladı</h3>
          <Bars showTone label="Veri türüne göre yakalama" rows={matrixColumns.map((c) => ({ key: c.key, label: c.plain, value: cellRates(row[c.key]).recall }))} />
          <h3 className="modal-sub">Yanlış alarm <small className="faint">(düşük iyi)</small></h3>
          <Bars showTone invert label="Veri türüne göre yanlış alarm" rows={matrixColumns.map((c) => ({ key: c.key, label: c.plain, value: cellRates(row[c.key]).false_alarm_rate }))} />
        </>
      )}
      <p className="faint">{methods[modelKey]} yalnız o veri türüyle çalıştırılıp karşılaştırıldı. {scope === "run" && "Tek deneyde sayılar az olduğu için yuvarlak görünebilir."}</p>
    </>
  );
}

export function StoryModal({ step }) {
  const { resultRun: run, model, windowStart } = useStudy();
  if (!run) return null;
  const counts = stageCounts(run);
  const answer = answerFor(run, model, windowStart);
  if (step === "learn") return (
    <>
      <p className="lead">RootLens önce her şey yolundayken servisleri izledi ve “normal”in neye benzediğini öğrendi.</p>
      <div className="facts">
        <Fact label="Normali öğrenme" value={`${counts.reference} dk`} />
        <Fact label="Kontrol" value={`${counts.control} dk`} />
        <Fact label="Başlangıç" value={formatClock(run.started_at)} />
      </div>
    </>
  );
  if (step === "fault") return (
    <>
      <p className="lead">{isNormalRun(run) ? "Bu deneyde bilerek hiçbir şey bozulmadı." : "Sonra bilerek bir servisi bozduk."}</p>
      <div className="facts">
        <Fact label="Servis" value={serviceName(run.service)} />
        {!isNormalRun(run) && <Fact label="Arıza" value={variantLabel(run.service, run.configuration?.fault_variant, true)} />}
        <Fact label="Açılma" value={formatClock(run.fault_marked_at)} />
        <Fact label="Arıza ölçümü" value={`${counts.fault} dk`} />
      </div>
      {run.flag && <Points items={[
        { icon: "tune", text: <>Ayar: <code>{run.flag}</code> = <code>{run.flag_value ?? run.configuration?.fault_variant}</code></> },
        run.control && { icon: run.control.state === "restored" ? "check" : "info", text: run.control.state === "restored" ? "Deney bitince arıza kapatıldı ve doğrulandı." : run.control.last_error || `Durum: ${run.control.state}` },
      ]} />}
    </>
  );
  if (step === "seen") {
    const seconds = run.detection_seconds?.[model];
    return (
      <>
        <p className="lead">{methods[model]}, servislerin davranışı normalden ne zaman saptı diye baktı.</p>
        <div className="facts">
          <Fact label="İlk fark etme" value={seconds == null ? "Yok" : duration(seconds)} />
          <Fact label="Fark edilen dakika" value={run.result?.evaluation?.methods?.[model]?.tp ?? "—"} />
        </div>
        <p className="faint">Süre, arızanın açıldığı andan ilk alarma kadardır; veri toplama beklemeleri dahildir.</p>
      </>
    );
  }
  return (
    <>
      <p className="lead">Tuhaflık gösteren servisler, birbirlerini çağırma ilişkisine göre sıralandı. En üstteki “arızanın kaynağı” sayıldı.</p>
      {answer.lead ? <Bars format={number} max={answer.candidates[0].rank_score || 1} label="Aday sıralaması"
        rows={answer.candidates.slice(0, 5).map((c, i) => ({ key: c.service, label: `${i + 1}. ${serviceName(c.service)}`, value: c.rank_score, tone: i === 0 ? "bad" : "mid" }))} />
        : <Banner tone="mid">Bu dakikada aday çıkmadı.</Banner>}
    </>
  );
}
