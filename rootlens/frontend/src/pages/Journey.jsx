import Bars from "../charts/Bars";
import DotStrip from "../charts/DotStrip";
import { FlowArrow, FlowNode } from "../charts/Flow";
import LineChart from "../charts/LineChart";
import ServiceMap from "../charts/ServiceMap";
import { answerFor, buckets, isNormalRun, mapData, scoreOf, sourceTotals, stageCounts } from "../lib/derive";
import { formatClock, integer } from "../lib/format";
import { dataSources, methods, observabilityTools, outsideAnalysis, runLabel, serviceName, sourceByKey, variantLabel } from "../lib/labels";
import { StoryModal } from "../modals/ResultModals";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, Chip, Points } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { recordsLink } from "./Records";

/**
 * The whole data journey of one experiment, from shop traffic to the answer, filled with that run's real numbers.
 * Used on the "Nasıl çalışır?" page and, embedded, on the result page.
 */
export default function RunJourney({ go, embedded = false }) {
  const study = useStudy();
  const { dashboard, dashboardError, resultRun: run, model, windowStart } = study;
  const { openModal } = useModal();
  const status = Object.fromEntries((dashboard?.sources || []).map((s) => [s.name, s.status]));
  const totals = sourceTotals(run);
  const counts = stageCounts(run);
  const shopServices = (run?.result?.services || []).filter((s) => !observabilityTools.has(s));
  const answer = run?.result ? answerFor(run, model, windowStart) : null;
  // On a finished result the arrows show that data did arrive for this run; on the live page they show the sources now.
  // The lab build has no per-source counts; there the analysis itself proves the data arrived.
  const hasCounts = Object.keys(totals).length > 0;
  const collected = (key) => (embedded ? (!hasCounts || (totals[key] || 0) > 0) : status[key] === "connected");
  const anyLive = embedded ? dataSources.some((s) => collected(s.key)) : !dashboardError && dataSources.some((s) => status[s.key] === "connected");
  const allLive = dataSources.every((s) => collected(s.key));
  const open = (title, icon, content, wide) => openModal({ title, icon, content, wide });

  return (
    <div className={"flow" + (embedded ? " flow--embedded" : "")} role="list" aria-label="Verinin yolu: mağazadan sonuca">
      <div className="flow__col" role="listitem">
        <FlowNode icon="users" title="Müşteri trafiği" text="Sahte müşteriler alışveriş yapar" delay={0}
          value={run?.configuration?.load_profile === "high" ? "Yüksek yük" : null}
          onOpen={() => open("Müşteri trafiği", "users", <TrafficInfo run={run} />)} />
        <FlowNode icon="bolt" title="Deneme arızası" text="Bilerek bir servisi bozarız" delay={1}
          value={run ? (isNormalRun(run) ? "Arıza yok" : variantLabel(run.service, run.configuration?.fault_variant, true)) : null}
          onOpen={() => open("Deneme arızası", "bolt", run ? <StoryModal step="fault" /> : <p className="muted">Bir deney seç.</p>)} />
      </div>
      <FlowArrow live={anyLive} />
      <div className="flow__col" role="listitem">
        <FlowNode step="1" icon="store" title="Mağaza" text="Birbirini çağıran servisler" delay={2}
          value={shopServices.length ? `${shopServices.length} servis` : null}
          onOpen={() => open("Mağazanın servisleri", "store", <ServicesInfo names={shopServices} />)} />
      </div>
      <FlowArrow live={anyLive} />
      <div className="flow__col" role="listitem">
        <FlowNode step="2" icon="funnel" title="Toplayıcı" text="Her servisten veri toplar" delay={3}
          onOpen={() => open("Toplayıcı", "funnel", <CollectorInfo />)} />
      </div>
      <FlowArrow live={anyLive} />
      <div className="flow__col" role="listitem">
        {dataSources.map((s, i) => {
          const state = status[s.key];
          const tone = embedded ? (!hasCounts ? undefined : collected(s.key) ? "good" : "bad")
            : dashboardError ? "none" : state === "connected" ? "good" : state === "unavailable" ? "bad" : "none";
          return (
            <FlowNode key={s.key} step={i === 0 ? "3" : undefined} icon={s.icon} title={s.plain} text={s.text} tone={tone} delay={4 + i}
              value={totals[s.key] != null ? `${integer(totals[s.key])} kayıt` : null}
              onOpen={() => open(s.plain, s.icon, <SourceInfo sourceKey={s.key} />)} />
          );
        })}
      </div>
      <FlowArrow live={allLive} />
      <div className="flow__col flow__col--rootlens" role="listitem">
        <div className="flow-box enter" style={{ "--delay": "calc(7 * var(--stagger))" }}>
          <p className="flow-box__title"><span className="flow-node__step">4</span><Icon name="brain" size={20} />RootLens</p>
          <SubStep letter="a" title="Dakikalara böler" onOpen={() => open("Dakikalara böler", "clock", <MinutesInfo run={run} />)}>
            {run && <DotStrip windows={run.windows} legend={false} size="sm" />}
          </SubStep>
          <SubStep letter="b" title="Normali öğrenir" value={run ? `${counts.reference} dk izledi` : null}
            onOpen={() => open("Normali öğrenir", "brain", <TrainingInfo run={run} />)} />
          <SubStep letter="c" title="Tuhaflığı fark eder" value={answer ? `${countStrange(run, model, answer)} servis tuhaf` : null}
            onOpen={() => open("Tuhaflığı fark eder", "search", <StrangeInfo run={run} model={model} />, true)} />
          <SubStep letter="d" title="Kaynağı sıralar" value={answer?.lead ? `1. ${serviceName(answer.lead.service)}` : null}
            onOpen={() => open("Kaynağı sıralar", "ranking", <RankInfo run={run} model={model} windowStart={windowStart} />, true)} />
        </div>
      </div>
      <FlowArrow live={!!answer?.lead} />
      <div className="flow__col" role="listitem">
        <FlowNode step="5" icon="target" title="Sonuç" delay={8} tone={answer?.verdict === "right" ? "good" : answer?.verdict === "wrong" ? "bad" : undefined}
          text={answer?.lead ? (answer.verdict === "right" ? "Doğru servisi buldu" : answer.verdict === "wrong" ? "Yanlış servisi gösterdi" : answer.verdict === "tied" ? "Kararsız kaldı" : "Arızanın kaynağı + karne") : "Bir deney seç ya da başlat"}
          value={answer?.lead ? serviceName(answer.lead.service) : null}
          onOpen={() => (embedded ? open("Kaynak bulundu", "target", <StoryModal step="found" />) : run ? go(`sonuc/${run.id}`) : go("deney"))} />
        <FlowNode icon="chat" title="Asistan" text="Sor, anlatsın" delay={9} onOpen={() => go("asistan")} />
      </div>
    </div>
  );
}

function countStrange(run, model, answer) {
  return (run.result.windows || []).filter((w) => w.window_start === answer.bucket?.window_start && (w.scores?.[model] ?? 0) > 1).length;
}

function SubStep({ letter, title, value, onOpen, children }) {
  return (
    <button type="button" className="sub-step" onClick={onOpen}>
      <span className="sub-step__letter">{letter}</span>
      <span className="grow"><strong>{title}</strong>{value && <small>{value}</small>}{children}</span>
      <Icon name="chevron-right" size={16} />
    </button>
  );
}

function TrafficInfo({ run }) {
  return (
    <Points items={[
      "Yük üreteci, gerçek müşteri gibi ürünlere bakar, sepete ekler, ödeme yapar.",
      "Böylece servisler sürekli çalışır ve veri üretir.",
      run && `Bu deneyin yük etiketi: ${run.configuration?.load_profile === "high" ? "yüksek yük (operatör beyanı)" : "normal yük"}.`,
    ]} />
  );
}

function ServicesInfo({ names }) {
  if (!names.length) return <p className="muted">Bir deney seçince servis listesi görünür.</p>;
  return (
    <>
      <p className="lead">Mağaza, her biri tek bir işi yapan küçük servislerden oluşur.</p>
      <ul className="svc-grid">
        {names.map((name) => (
          <li key={name} className={outsideAnalysis.has(name) ? "is-outside" : ""}><Icon name="box" size={16} />{serviceName(name)}
            {outsideAnalysis.has(name) && <small>analiz dışı</small>}</li>
        ))}
      </ul>
    </>
  );
}

function CollectorInfo() {
  return (
    <Points items={[
      { icon: "gauge", text: <><strong>Sayılar</strong>: istek hızı, hata oranı, yanıt süresi → Prometheus</> },
      { icon: "doc", text: <><strong>Kayıtlar</strong>: servislerin yazdığı mesajlar → OpenSearch</> },
      { icon: "route", text: <><strong>Çağrı izleri</strong>: hangi servis hangisini çağırdı → Jaeger</> },
      { icon: "info", text: "Toplayıcının adı OpenTelemetry Collector. RootLens bu üç depoyu yalnız okur, hiçbir şeyi değiştirmez." },
    ]} />
  );
}

const whatIs = {
  Prometheus: "Sayı (metrik): her servisin dakikalık özeti. Saniyede kaç istek geldi, kaçı hata verdi, ne kadar sürdü.",
  OpenSearch: "Kayıt (log): servisin çalışırken yazdığı kısa not. Her notun zamanı ve önem seviyesi (bilgi, uyarı, hata) vardır. RootLens dakikada kaç not geldiğine ve kaçının uyarı/hata olduğuna bakar.",
  Jaeger: "Çağrı izi (trace): bir müşteri isteğinin servisler arasındaki yolu. Her adımda hangi servis, ne kadar sürdü, hata verdi mi yazar.",
};

function SourceInfo({ sourceKey }) {
  const { dashboard, resultRun: run, collectNow, collecting } = useStudy();
  const { closeModal } = useModal();
  const info = sourceByKey[sourceKey];
  const browsable = run && ["complete", "cancelled"].includes(run.phase) && !run.lab;
  const source = dashboard?.sources?.find((s) => s.name === sourceKey);
  const minutes = (run?.windows || []).filter((w) => w.collection);
  const max = Math.max(1, ...minutes.map((w) => w.collection.counts?.[sourceKey] || 0));
  const issues = minutes.flatMap((w) => (w.collection.issues || []).filter((i) => String(i).includes(sourceKey)).map((i) => `${formatClock(w.start)}: ${i}`));
  return (
    <>
      <div className="row">
        <Chip tone={source?.status === "connected" ? "good" : source?.status === "unavailable" ? "bad" : "none"} size="lg">
          {source?.status === "connected" ? "Bağlı" : source?.status === "unavailable" ? "Ulaşılamıyor" : "Bekliyor"}
        </Chip>
        <span className="faint">{info.tool} · {info.tech}</span>
      </div>
      {source?.detail && <p className="muted">{source.detail}</p>}
      <Points items={[{ icon: "info", text: whatIs[sourceKey] }]} />
      {minutes.length > 0 && (
        <>
          <h3 className="modal-sub">Bu deneyde dakika başına kayıt</h3>
          <Bars format={integer} max={max} label="Dakika başına kayıt"
            rows={minutes.map((w) => ({ key: w.start, label: formatClock(w.start), value: w.collection.counts?.[sourceKey] ?? null, tone: w.collection.sources?.[sourceKey] === "ok" ? "accent" : "bad" }))} />
        </>
      )}
      {issues.length > 0 && <Banner tone="mid">{issues.slice(0, 4).join(" · ")}</Banner>}
      <div className="modal__foot">
        <Button icon="refresh" disabled={collecting} onClick={collectNow}>{collecting ? "Kontrol ediliyor…" : "Şimdi yenile"}</Button>
        {browsable && <Button variant="primary" iconRight="arrow-right" onClick={() => closeModal(() => { location.hash = "#/" + recordsLink(run.id, { source: sourceKey }); })}>Kayıtları tek tek gör</Button>}
      </div>
    </>
  );
}

function MinutesInfo({ run }) {
  if (!run) return <p className="muted">Bir deney seç.</p>;
  const counts = stageCounts(run);
  return (
    <>
      <p className="lead">Veriler 1 dakikalık parçalara bölünür. Her nokta bir dakika.</p>
      <DotStrip windows={run.windows} size="lg" />
      <Points items={[
        `${counts.reference} dakika her şey normalken izlendi (öğrenme).`,
        `${counts.control} dakika kontrol için ayrıldı.`,
        isNormalRun(run) ? "Bu deneyde arıza açılmadı." : `${counts.fault} dakika arıza açıkken ölçüldü.`,
        `${counts.collected}/${counts.total} dakikanın verisi toplandı.`,
      ]} />
    </>
  );
}

function TrainingInfo({ run }) {
  const services = Object.entries(run?.result?.model?.services || {});
  if (!services.length) return <p className="muted">{run ? "Bu deneyde eğitim için yeterli normal dakika yok." : "Bir deney seç."}</p>;
  return (
    <>
      <p className="lead">Her servis için “normal” davranış öğrenildi: hangi hızda, ne kadar hatayla, ne kadar sürede çalışıyor.</p>
      <Bars format={(v) => `${integer(v)} dk`} max={Math.max(...services.map(([, s]) => s.training_windows))} label="Servis başına öğrenme dakikası"
        rows={services.slice(0, 12).map(([name, s]) => ({ key: name, label: serviceName(name), note: `${s.features.length} sinyal`, value: s.training_windows, tone: "accent" }))} />
      {services.length > 12 && <p className="faint">ve {services.length - 12} servis daha · tam liste teknik ayrıntılarda.</p>}
    </>
  );
}

function StrangeInfo({ run, model }) {
  if (!run?.result) return <p className="muted">Bir deney seç.</p>;
  const cols = buckets(run);
  const peak = (name) => Math.max(0, ...cols.map((b) => scoreOf(run, name, b.window_start, model).score ?? 0));
  const names = [...new Set(run.result.windows.map((w) => w.service))].filter((n) => !outsideAnalysis.has(n));
  const target = !isNormalRun(run) && names.includes(run.service) ? [run.service] : [];
  const others = names.filter((n) => !target.includes(n)).sort((a, b) => peak(b) - peak(a)).slice(0, 3);
  const palette = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
  const series = [...target, ...others].map((name, i) => ({
    key: name, label: serviceName(name) + (target.includes(name) ? " (bozulan)" : ""), color: palette[i], strong: i === 0,
    values: cols.map((b) => scoreOf(run, name, b.window_start, model).score ?? null),
  }));
  return (
    <>
      <p className="lead">Her dakika, her servise bir “sapma puanı” verilir. 1'in üstü = tuhaf.</p>
      <LineChart xLabels={cols.map((b) => formatClock(b.window_start))} series={series} thresholdLabel="Tuhaflık eşiği"
        bandFrom={cols.findIndex((b) => run.fault_start && b.window_start >= run.fault_start)} label="Servislerin sapma puanı" />
      <p className="faint">{methods[model]} · en çok sapan servisler gösterildi.</p>
    </>
  );
}

function RankInfo({ run, model, windowStart }) {
  if (!run?.result) return <p className="muted">Bir deney seç.</p>;
  const answer = answerFor(run, model, windowStart);
  const map = mapData(run, answer.bucket, model);
  return (
    <>
      <StoryModal step="found" />
      {map.nodes.length > 0 && <ServiceMap nodes={map.nodes} edges={map.edges} />}
    </>
  );
}
