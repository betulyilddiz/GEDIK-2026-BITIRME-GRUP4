import { useEffect, useState } from "react";
import Bars from "../charts/Bars";
import Donut from "../charts/Donut";
import HeatGrid from "../charts/HeatGrid";
import Ring from "../charts/Ring";
import ServiceMap from "../charts/ServiceMap";
import { api, links } from "../api";
import { alarmSlices, answerFor, heatData, isNormalRun, mapData, windowState } from "../lib/derive";
import { formatClock, number, percent, signalValue } from "../lib/format";
import { cellRates, gradeModel, measures } from "../lib/grade";
import { aiMethods, matrixColumns, methods, serviceName } from "../lib/labels";
import { AlarmModal, MinuteModal, ModelModal, ServiceModal, SourcesModal } from "../modals/ResultModals";
import { useSourceModels } from "../hooks/usePooled";
import { useStudy } from "../state/StudyContext";
import { Button, Card, Chip, EmptyState, LinkButton, LoadingCard, PageHead } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import RunJourney from "./Journey";
import { recordsLink } from "./Records";
import { ModelPicker, RunNotices, RunPicker, ServiceBadge, VerdictChip } from "./parts";
import ModelReport from "./ModelReport";
import { RankingTable, Validation } from "./ResultsDetail";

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
  const map = mapData(run, answer.bucket, model);
  const openService = (service) => openModal({ title: serviceName(service), icon: "box", content: <ServiceModal service={service} />, wide: true });

  return (
    <>
      <Card title={normal ? "Yanlış alarm var mı?" : "Sonuç ve kanıt"} icon="search" delay={2}>
        <Answer run={run} answer={answer} normal={normal} model={model} onService={openService} go={go} lab={lab} />
      </Card>

      <Card title="Servis haritası" icon="map" delay={4}
        headExtra={<span className="faint">{formatClock(answer.bucket?.window_start)} dakikası · adaylar: {answer.candidates.slice(0, 3).map((c, i) => `${i + 1}. ${serviceName(c.service)} (${number(c.rank_score)})`).join(" · ") || "yok"} · bir servise tıkla</span>}>
        {map.nodes.length ? <ServiceMap nodes={map.nodes} edges={map.edges} onNode={openService} label="Servisler ve birbirlerini çağırma ilişkisi" />
          : <p className="muted">Bu dakikada çizilecek çağrı ilişkisi yok.</p>}
      </Card>

      <Card title="Model raporu" icon="brain" delay={5} headExtra={<span className="faint">bu deneyin dakikaları</span>}>
        <RunSourceModels run={run} />
        <h3 className="modal-sub">Ekstra modeller <small className="faint">yalnız normal dakikalardan öğrenen · satıra tıkla, ayrıntısını gör</small></h3>
        <ModelReport cells={run.result.evaluation.methods}
          onOpen={(key) => openModal({ title: methods[key], icon: "brain", content: <ModelModal modelKey={key} /> })} />
      </Card>

      <Card title="Zaman çizelgesi" icon="grid" delay={6}
        headExtra={<span className="faint">Bir dakikaya tıkla, cevap ve harita o dakikaya geçsin</span>}>
        <Timeline run={run} model={model} selected={answer.bucket?.window_start} onCol={setWindowStart}
          onCell={(service, start) => openModal({ title: `${serviceName(service)} · ${formatClock(start)}`, icon: "clock", content: <MinuteModal service={service} windowStart={start} />, wide: true })} />
      </Card>


      <Card>
        <details className="more">
          <summary>Hesap ayrıntısı · aday puanları ve arızanın gerçekten uygulandığının kontrolü</summary>
          <h3 className="modal-sub">Aday sıralaması</h3>
          <RankingTable run={run} model={model} windowStart={windowStart} />
          <h3 className="modal-sub">Deney doğrulaması</h3>
          <Validation run={run} model={model} />
        </details>
      </Card>

      <div className="row results-actions">
        {!lab && <LinkButton icon="download" href={links.exportRun(run.id)}>Veriyi indir</LinkButton>}
      </div>
    </>
  );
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
      {!normal && <HybridVerdict run={run} />}
      {!normal && (
        <div className="stack-sm">
          <p className="kicker">Destekleyen gerçek ölçüm</p>
          <p>{evidence?.loading ? "Okunuyor…" : evidence?.text}</p>
        </div>
      )}
      <div className="row">
        <Button size="sm" onClick={() => openModal({ title: `${serviceName(lead.service)} · puan hesabı`, icon: "target", content: <ServiceModal service={lead.service} />, wide: true })}>Puan hesabı</Button>
        {!lab && <Button size="sm" icon="doc" onClick={() => go(recordsLink(run.id))}>Ham veriler</Button>}
      </div>
    </div>
  );
}

const groupTitles = { Metrik: "Metrik modelleri", Log: "Log modelleri", Trace: "Trace modeli", "Üçü birlikte": "Hibrit ve ensemble" };

/** The per-source models (offline leave-one-experiment-out study) on this experiment's minutes, if it was part of the study. */
function RunSourceModels({ run }) {
  const studied = useSourceModels().data;
  if (!studied?.available || isNormalRun(run)) return null;
  const mine = studied.per_run?.[run.id];
  if (!mine) return <p className="faint">Veri türüne göre modeller bu deneyi içermiyor (yalnız hesaba giren {studied.runs} deneyde ölçüldü).</p>;
  const items = Object.entries(studied.models).filter(([key]) => mine[key]?.windows)
    .map(([key, m]) => ({ key, label: m.title, group: groupTitles[m.group] || m.group }));
  return (
    <>
      <h3 className="modal-sub">Veri türüne göre modeller <small className="faint">bu deneyi hiç görmemiş, diğer deneylerle eğitilmiş modeller</small></h3>
      <ModelReport cells={mine} items={items} top1={Object.fromEntries(items.map((i) => [i.key, mine[i.key]?.top1]))} />
      {!mine.log_bert?.windows && <p className="faint">Bu deneyde log metni saklanmadığı için log modelleri (BERT, RoBERTa) ölçülemedi.</p>}
    </>
  );
}

/** What the best per-source model (Hibrit) named as the source in this experiment's last fault minute. */
function HybridVerdict({ run }) {
  const studied = useSourceModels().data;
  const minutes = studied?.per_run?.[run.id]?.hybrid?.minutes || [];
  const last = minutes[minutes.length - 1];
  if (!last?.top?.length) return null;
  const [service] = last.top[0];
  const right = last.position === 1;
  return (
    <p className="plain-line">Hibrit modele göre kaynak: <b>{serviceName(service)}</b> {right ? <Chip tone="good" icon="check">doğru</Chip> : <Chip tone="bad" icon="x">yanlış</Chip>}
      <span className="faint"> · arıza dakikalarının {minutes.filter((m) => m.position === 1).length}/{minutes.length} tanesinde doğru servisi ilk sıraya koydu</span></p>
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
