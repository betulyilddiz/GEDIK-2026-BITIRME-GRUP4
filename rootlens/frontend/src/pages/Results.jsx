import { useEffect, useState } from "react";
import Bars from "../charts/Bars";
import Donut from "../charts/Donut";
import HeatGrid from "../charts/HeatGrid";
import Ring from "../charts/Ring";
import ServiceMap from "../charts/ServiceMap";
import { api, links } from "../api";
import { alarmSlices, answerFor, heatData, isNormalRun, mapData, story, windowState } from "../lib/derive";
import { formatClock, formatDate, number, percent, signalValue } from "../lib/format";
import { cellRates, gradeModel, measures } from "../lib/grade";
import { aiMethods, matrixColumns, methods, runLabel, serviceName } from "../lib/labels";
import { AlarmModal, MinuteModal, ModelModal, ServiceModal, SourcesModal, StoryModal } from "../modals/ResultModals";
import { useStudy } from "../state/StudyContext";
import { Button, Card, Chip, EmptyState, LinkButton, LoadingCard, PageHead } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import RunJourney from "./Journey";
import { recordsLink } from "./Records";
import { ModelPicker, RunNotices, RunPicker, ServiceBadge, VerdictChip } from "./parts";

export default function Results({ go, runId }) {
  const study = useStudy();
  const { resultRun: run, resultId, selectRun, loadingRuns, runs } = study;
  useEffect(() => { if (runId && runId !== study.selectedId) selectRun(runId); }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps

  const head = (
    <PageHead title="Bu deneyde ne oldu?" text="Arızayı kim buldu, nerede?"
      actions={<><RunPicker value={resultId} onPick={(id) => go(`sonuc/${id}`)} /><ModelPicker /></>} />
  );
  if (loadingRuns || (resultId && !run)) return <>{head}<LoadingCard lines={4} /></>;
  if (!runs?.length || !run) {
    return <>{head}<EmptyState icon="target" title="Henüz sonuç yok" text="Bir deney bitince sonucu burada göreceksin."
      action={<Button variant="primary" onClick={() => go("deney")} iconRight="arrow-right">Deneye git</Button>} /></>;
  }
  if (!run.result) {
    return <>{head}<EmptyState icon="clock" title="Sonuç hazırlanıyor" text="Bu deney için ölçüm henüz analiz edilmedi."
      action={<Button onClick={() => go("deney")}>Deneye dön</Button>} /></>;
  }
  return <>{head}<RunNotices run={run} /><ResultBody run={run} go={go} /></>;
}

export function ResultBody({ run, go, lab = false }) {
  const { model, windowStart, setWindowStart } = useStudy();
  const { openModal } = useModal();
  const answer = answerFor(run, model, windowStart);
  const normal = isNormalRun(run);
  const steps = story(run, model, answer);
  const map = mapData(run, answer.bucket, model);
  const openService = (service) => openModal({ title: serviceName(service), icon: "box", content: <ServiceModal service={service} />, wide: true });

  return (
    <>
      <Card title={normal ? "Yanlış alarm var mı?" : "Sonuç ve kanıt"} icon="search" delay={2}>
        <Answer run={run} answer={answer} normal={normal} model={model} onService={openService} go={go} lab={lab} />
      </Card>

      <StoryStrip steps={steps.filter((s) => s.key !== "found")} normal={normal} onOpen={(key, title) => openModal({ title, icon: "flow", content: <StoryModal step={key} /> })} />

      <details className="more-detail">
        <summary>Daha fazla ayrıntı <span className="faint">veri şeması, servis haritası, alarmlar, dakika dakika durum, model karneleri</span></summary>
        <div className="stack">
        <Card title="Bu sonuç nereden geldi?" icon="flow" delay={1} headExtra={<span className="faint">Veriden sonuca, bu deneyin gerçek sayılarıyla · kutulara tıkla</span>}>
          <RunJourney go={go} embedded />
        </Card>

        <Card title="Alarmlar nasıldı?" icon="pie" delay={3} onOpen={() => openModal({ title: "Alarmlar nasıldı?", icon: "pie", content: <AlarmModal modelKey={model} /> })}>
          <Donut data={alarmSlices(run.result.evaluation.methods[model])} size={170} thickness={26} centerLabel="dakika" label="Alarm sonuçları" />
        </Card>

        <Card title="Servis haritası" icon="map" delay={4}
          headExtra={<span className="faint">{formatClock(answer.bucket?.window_start)} dakikası · bir servise tıkla</span>}>
          {map.nodes.length ? <ServiceMap nodes={map.nodes} edges={map.edges} onNode={openService} label="Servisler ve birbirlerini çağırma ilişkisi" />
            : <p className="muted">Bu dakikada çizilecek çağrı ilişkisi yok.</p>}
        </Card>

        <Card title="Model karneleri" icon="brain" delay={5} headExtra={<span className="faint">Tıkla, ayrıntısını gör</span>}>
          <div className="grid-3">
            {aiMethods.map((key) => <ModelCard key={key} run={run} modelKey={key} selected={key === model}
              onOpen={() => openModal({ title: methods[key], icon: "brain", content: <ModelModal modelKey={key} /> })} />)}
          </div>
        </Card>

        <Card title="Zaman çizelgesi" icon="grid" delay={6}
          headExtra={<span className="faint">Bir dakikaya tıkla, cevap ve harita o dakikaya geçsin</span>}>
          <Timeline run={run} model={model} selected={answer.bucket?.window_start} onCol={setWindowStart}
            onCell={(service, start) => openModal({ title: `${serviceName(service)} · ${formatClock(start)}`, icon: "clock", content: <MinuteModal service={service} windowStart={start} />, wide: true })} />
        </Card>

        {!normal && (
          <Card title="Hangi veri yakaladı?" icon="layers" delay={6} onOpen={() => openModal({ title: "Hangi veri yakaladı?", icon: "layers", content: <SourcesModal modelKey={model} /> })}>
            <SourceBars run={run} model={model} />
          </Card>
        )}
        </div>
      </details>

      <div className="row results-actions">
        <Button icon="chat" onClick={() => go("asistan")}>Asistana sor</Button>
        <Button variant="primary" iconRight="arrow-right" onClick={() => go(`sonuc/${run.id}/ayrinti`)}>Tüm ayrıntılar</Button>
        {!lab && <LinkButton icon="download" href={links.exportRun(run.id)}>Veriyi indir</LinkButton>}
      </div>
    </>
  );
}

const stepTitles = { learn: "Normal ölçüm", fault: "Arıza", seen: "İlk alarm", found: "Kaynak bulundu" };
const stepIcons = { learn: "brain", fault: "bolt", seen: "search", found: "target" };

function StoryStrip({ steps, normal, onOpen }) {
  const titles = normal ? { ...stepTitles, fault: "Arıza açmadık", seen: "Alarm kontrolü", found: "İlk aday" } : stepTitles;
  return (
    <ol className="story enter" aria-label="Deneyin hikâyesi">
      {steps.map((step, i) => (
        <li key={step.key} className={"story__step" + (step.done ? " is-done" : "")} style={{ "--i": i }}>
          <button type="button" onClick={() => onOpen(step.key, titles[step.key])}>
            <span className="story__icon"><Icon name={stepIcons[step.key]} size={22} /></span>
            <span className="story__title">{titles[step.key]}</span>
            <span className="story__value">
              {step.key === "found" ? (step.value ? serviceName(step.value) : "—") : step.value === "Görülmedi" ? "Verilmedi" : step.value}
              {step.key === "found" && step.verdict && <VerdictIcon verdict={step.verdict} />}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function VerdictIcon({ verdict }) {
  const map = { right: ["check", "good", "doğru"], wrong: ["x", "bad", "yanlış"], tied: ["half", "mid", "kararsız"] };
  const [icon, tone, word] = map[verdict];
  return <Icon name={icon} size={16} strokeWidth={3} className={`tone-text-${tone}`} title={word} />;
}

/** The strongest real measurement behind the answer: failed-call rate before and during the fault, else the model's top deviating signal. */
function useEvidence(run, answer, model, normal) {
  const [stats, setStats] = useState(undefined);
  useEffect(() => {
    setStats(undefined);
    if (normal || !run?.id) return undefined;
    let alive = true;
    api.faultStats(run.id).then((d) => alive && setStats(d)).catch(() => alive && setStats(null));
    return () => { alive = false; };
  }, [run?.id, normal]);
  if (normal) return null;
  if (stats === undefined) return { loading: true };
  if (stats && stats.observed_rate != null && stats.control_rate != null && stats.observed_rate > stats.control_rate) {
    return { text: <>{serviceName(run.service)}: hatalı çağrı oranı normalde <b>{percent(stats.control_rate)}</b>, arıza sırasında <b>{percent(stats.observed_rate)}</b> ({stats.failed} / {stats.requests} çağrı).</> };
  }
  const leadService = answer.lead?.service;
  const window = (run.result?.windows || []).find((w) => leadService && w.service === leadService && w.window_start === answer.bucket?.window_start);
  const feature = window?.explain?.[model]?.features?.[0];
  if (feature && answer.verdict === "right" && Math.abs(feature.value - feature.typical) > 0.1 * Math.max(Math.abs(feature.typical), 1e-9)) {
    return { text: <>{serviceName(leadService)}: “{feature.name}” normalde <b>{signalValue(feature.name, feature.typical)}</b> iken <b>{signalValue(feature.name, feature.value)}</b> oldu.</> };
  }
  return { text: "Bu deneyde tek bir güçlü ölçüm kanıtı bulunamadı; puan hesabına bak." };
}

function Answer({ run, answer, normal, model, onService, go, lab }) {
  const { openModal } = useModal();
  const { lead, candidates, verdict } = answer;
  const evidence = useEvidence(run, answer, model, normal);
  if (!lead) return <p className="lead">Bu dakikada tuhaflık gösteren servis yok.</p>;
  const rest = candidates.slice(1, 3);
  return (
    <div className="answer">
      <div className="answer__main">
        <ServiceBadge service={lead.service} size={54} />
        <div>
          <p className="kicker">{normal ? "En yüksek sapma" : answer.tied ? "Eşit puanlı ilk aday: kesin kaynak yok" : "Model şu servisi işaretledi"}</p>
          <p className="big-sm">{serviceName(lead.service)}</p>
        </div>
      </div>
      <div className="row"><VerdictChip verdict={verdict} size="lg" />
        {verdict === "wrong" && <span className="faint">Bozulan servis: {serviceName(answer.expected)}</span>}
        {normal && <span className="faint">Bu deneyde hiçbir servis bozulmadı.</span>}
      </div>
      {!normal && (
        <div className="stack-sm">
          <p className="kicker">Destekleyen gerçek ölçüm</p>
          <p>{evidence?.loading ? "Okunuyor…" : evidence?.text}</p>
        </div>
      )}
      <div className="row">
        <Button size="sm" onClick={() => openModal({ title: `${serviceName(lead.service)} · puan hesabı`, icon: "target", content: <ServiceModal service={lead.service} />, wide: true })}>Puan hesabı</Button>
        {!lab && <Button size="sm" icon="doc" onClick={() => go(recordsLink(run.id))}>Ham kayıtlar</Button>}
      </div>
      {rest.length > 0 && (
        <details className="fold">
          <summary>Diğer adaylar</summary>
          <Bars format={number} max={candidates[0].rank_score || 1} label="Diğer adaylar" onSelect={onService}
            rows={rest.map((c, i) => ({ key: c.service, label: `${i + 2}. ${serviceName(c.service)}`, value: c.rank_score, tone: "none" }))} />
        </details>
      )}
      <p className="faint">{runLabel(run, true)} · {formatDate(run.started_at)}</p>
    </div>
  );
}

function ModelCard({ run, modelKey, selected, onOpen }) {
  const r = run.result.evaluation.methods[modelKey];
  const normal = isNormalRun(run);
  const grade = gradeModel(r, normal);
  const keys = normal ? ["false_alarm_rate"] : ["recall", "false_alarm_rate", "top1"];
  return (
    <div role="button" tabIndex={0} className={"model-card" + (selected ? " is-selected" : "")} onClick={onOpen}
      aria-label={`${methods[modelKey]}: ${grade.label}. Ayrıntıyı aç`}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(); } }}>
      <span className="model-card__head">
        <strong>{methods[modelKey]}</strong>
        <Chip tone={grade.tone}>{grade.label}</Chip>
      </span>
      <span className="model-card__rings">
        {keys.map((key) => <Ring key={key} value={r?.[key] ?? null} invert={measures[key].invert} size={74} stroke={8}
          label={measures[key].plain} showTone={false} />)}
      </span>
      <span className="model-card__more">Ayrıntı <Icon name="chevron-right" size={13} /></span>
    </div>
  );
}

function Timeline({ run, model, selected, onCol, onCell }) {
  const [all, setAll] = useState(false);
  const data = heatData(run, model);
  const rows = all ? data.rows : data.rows.slice(0, 8);
  const tones = { anomaly: ["bad", "x"], normal: ["good", null], missing: ["empty", null], absent: ["empty", null] };
  const words = { anomaly: "Tuhaf", normal: "Normal", missing: "Veri yetersiz", absent: "Ölçüm yok" };
  return (
    <div className="stack-sm">
      <HeatGrid label="Servislerin dakika dakika durumu" rowHead="Servis"
        cols={data.cols.map((c) => ({ key: c.window_start, label: formatClock(c.window_start), fault: c.fault, selected: c.window_start === selected }))}
        rows={rows.map((r) => ({ key: r.service, label: serviceName(r.service), service: r.service, cells: r.cells, note: r.service === run.service ? "bozulan servis" : undefined }))}
        onCol={onCol}
        onCell={(row, col) => onCell(row.service, col.key)}
        cell={(row, col) => {
          const { state, mismatch } = windowState(row.cells.get(col.key), model);
          return {
            tone: tones[state][0], icon: tones[state][1],
            mark: mismatch ? (mismatch === "false_alarm" ? "Yanlış alarm" : "Kaçırıldı") : null,
            title: `${row.label} · ${col.label}: ${words[state]}${mismatch ? " · " + (mismatch === "false_alarm" ? "yanlış alarm" : "kaçırıldı") : ""}`,
          };
        }} />
      <div className="row-between">
        <ul className="legend legend--row">
          <li><i className="legend__dot tone-good" />Normal</li>
          <li><i className="legend__dot tone-bad" />Tuhaf</li>
          <li><i className="legend__dot tone-none" />Veri yok</li>
          <li><i className="legend__swatch" style={{ background: "var(--serious)", height: 4 }} />Arıza dakikası</li>
          <li><i className="legend__dot" style={{ background: "var(--text)" }} />Yanlış alarm / kaçırma</li>
        </ul>
        {data.rows.length > 8 && <button type="button" className="link-btn" onClick={() => setAll(!all)}>{all ? "Daha az servis" : `Diğer ${data.rows.length - 8} servis`}</button>}
      </div>
    </div>
  );
}

function SourceBars({ run, model }) {
  const row = run.result.model_matrix?.rows?.[model];
  if (!row) return <p className="muted">Bu model için veri türü karşılaştırması yok.</p>;
  return (
    <Bars showTone label="Veri türüne göre yakalama"
      rows={matrixColumns.map((c) => ({ key: c.key, label: c.plain, value: cellRates(row[c.key]).recall }))} />
  );
}
