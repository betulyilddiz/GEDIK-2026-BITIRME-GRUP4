import Bars from "../charts/Bars";
import Donut from "../charts/Donut";
import Ring from "../charts/Ring";
import { useSources } from "../hooks/usePooled";
import { answerFor, isNormalRun, stageCounts, visibleRuns } from "../lib/derive";
import { formatDate, percent } from "../lib/format";
import { measures, winners } from "../lib/grade";
import { aiMethods, dataSources, methods, runLabel, serviceColors, serviceName, services } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Button, Card, Chip, EmptyState, LoadingCard, PageHead, Points } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { RunList, ServiceBadge, VerdictChip } from "./parts";

export default function Home({ go }) {
  const study = useStudy();
  const { runs, loadingRuns } = study;
  const visible = visibleRuns(runs || []);
  return (
    <>
      <PageHead title="Şu an durum ne?" text="RootLens'e tek bakış." />
      <JourneyCard go={go} />
      {loadingRuns ? <LoadingCard lines={3} /> : !visible.length ? (
        <Card><EmptyState icon="flask" title="Henüz deney yok" text="İlk deneyi başlat; sonuçlar burada belirsin."
          action={<Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => go("deney")}>İlk deneyi başlat</Button>} /></Card>
      ) : (
        <>
          <div className="grid-2">
            <LastRunCard go={go} />
            <ModelsCard go={go} />
          </div>
          <div className="grid-2">
            <RunsPieCard go={go} />
            <NextCard go={go} />
          </div>
        </>
      )}
    </>
  );
}

function JourneyCard({ go }) {
  const { dashboard, dashboardError } = useStudy();
  const status = Object.fromEntries((dashboard?.sources || []).map((s) => [s.name, s.status]));
  const connected = dataSources.filter((s) => status[s.key] === "connected").length;
  const allLive = connected === dataSources.length;
  const text = dashboardError ? "Analiz servisine ulaşılamıyor" : !dashboard ? "Kaynaklar kontrol ediliyor…"
    : allLive ? `Veriler akıyor · ${connected}/3 kaynak bağlı` : `${connected}/3 kaynak bağlı · bazı veriler gelmiyor`;
  return (
    <Card title="Veri yolculuğu" icon="flow" onOpen={() => go("nasil")} hint="Nasıl çalışır?" className="journey">
      <div className="journey__row" aria-label="Verinin yolu: mağaza, toplayıcı, üç depo, RootLens, sonuç">
        <MiniNode icon="store" label="Mağaza" />
        <MiniArrow live={!dashboardError} />
        <MiniNode icon="funnel" label="Toplayıcı" />
        <MiniArrow live={!dashboardError && connected > 0} />
        <div className="journey__stores">
          {dataSources.map((s) => {
            const tone = status[s.key] === "connected" ? "good" : status[s.key] === "unavailable" ? "bad" : "none";
            return <MiniNode key={s.key} icon={s.icon} label={s.plain} tone={tone} small />;
          })}
        </div>
        <MiniArrow live={allLive} />
        <MiniNode icon="brain" label="RootLens" accent />
        <MiniArrow live={allLive} />
        <MiniNode icon="target" label="Sonuç" />
      </div>
      <p className="journey__text"><span className={`status-dot ${dashboardError ? "bad" : allLive ? "good" : dashboard ? "mid" : "none"}`} />{text}</p>
    </Card>
  );
}

function MiniNode({ icon, label, tone, small, accent }) {
  return (
    <span className={`mini-node${small ? " mini-node--small" : ""}${accent ? " mini-node--accent" : ""}`}>
      <span className="mini-node__icon"><Icon name={icon} size={small ? 16 : 20} />
        {tone && <i className={`mini-node__dot tone-${tone}`} aria-label={tone === "good" ? "bağlı" : "bağlı değil"} />}</span>
      <span>{label}</span>
    </span>
  );
}

function MiniArrow({ live }) {
  return <span className={"mini-arrow" + (live ? " is-live" : "")} aria-hidden="true"><span /></span>;
}

function LastRunCard({ go }) {
  const { resultRun: run, model, selectedId } = useStudy();
  const title = selectedId ? "Seçili deney" : "Son deney";
  if (!run) return <LoadingCard lines={2} />;
  if (!run.result) return <Card title={title} icon="target" onOpen={() => go(`sonuc/${run.id}`)}><p className="muted">{runLabel(run, true)} · sonuç hazırlanıyor.</p></Card>;
  const answer = answerFor(run, model, "");
  const normal = isNormalRun(run);
  return (
    <Card title={title} icon="target" delay={1} onOpen={() => go(`sonuc/${run.id}`)} hint="Sonucu aç">
      <div className="answer__main">
        <ServiceBadge service={run.service} size={46} />
        <div>
          <p className="kicker">{runLabel(run, true)}</p>
          <p className="faint">{formatDate(run.started_at)}</p>
        </div>
      </div>
      <div className="stack-sm">
        <p className="kicker">{normal ? "Arıza yoktu · en yüksek sapma" : "Arızanın kaynağı"}</p>
        <div className="row">
          <span className="big-sm">{answer.lead ? serviceName(answer.lead.service) : "Bulunamadı"}</span>
          <VerdictChip verdict={answer.verdict} size="lg" />
        </div>
        <p className="faint">{methods[model]} modeline göre · deneyin son dakikası</p>
      </div>
    </Card>
  );
}

function ModelsCard({ go }) {
  const { completedCount } = useStudy();
  const { openModal } = useModal();
  const pooled = useSources(completedCount || null);
  const rows = pooled.data?.rows || {};
  const best = winners(Object.fromEntries(aiMethods.map((k) => [k, rows[k]?.Hepsi])), aiMethods);
  return (
    <Card title="Model karnesi" icon="brain" delay={2}
      onOpen={() => openModal({ title: "Model karnesi", icon: "brain", content: <PooledModels go={go} /> })}>
      {pooled.loading && !pooled.data ? <p className="muted">Hesaplanıyor…</p> : !pooled.data ? <p className="muted">Karşılaştırma için tamamlanmış arıza deneyi gerekli.</p> : (
        <>
          <div className="rings-row">
            {aiMethods.map((key) => (
              <div key={key} className="rings-row__item">
                {best.includes(key) && <span className="crown" title="En iyi"><Icon name="crown" size={16} /></span>}
                <Ring value={rows[key]?.Hepsi?.recall ?? null} size={96} label={methods[key]}
                  sub={`yanlış alarm ${percent(rows[key]?.Hepsi?.false_alarm_rate ?? null)}`} />
              </div>
            ))}
          </div>
          <p className="faint">{pooled.data.runs} arıza deneyinde arızalı dakikaları yakalama oranı.</p>
        </>
      )}
    </Card>
  );
}

function PooledModels({ go }) {
  const { completedCount } = useStudy();
  const { closeModal } = useModal();
  const pooled = useSources(completedCount || null);
  const rows = pooled.data?.rows || {};
  const pick = (field, invert) => aiMethods.map((key) => ({ key, label: methods[key], value: rows[key]?.Hepsi?.[field] ?? null }));
  return (
    <>
      <Points items={[`${pooled.data?.runs ?? "—"} arıza deneyinin toplamı; üç veri türü birlikte.`, "Yanlış alarmda düşük değer iyidir."]} />
      <h3 className="modal-sub">{measures.recall.plain}</h3>
      <Bars showTone rows={pick("recall")} label="Yakalama" />
      <h3 className="modal-sub">{measures.false_alarm_rate.plain}</h3>
      <Bars showTone invert rows={pick("false_alarm_rate")} label="Yanlış alarm" />
      <h3 className="modal-sub">{measures.f1.plain}</h3>
      <Bars showTone rows={pick("f1")} label="Denge puanı (F1)" />
      <div className="modal__foot"><Button variant="primary" iconRight="arrow-right" onClick={() => closeModal(() => go("karsilastirma"))}>Karşılaştırmaya git</Button></div>
    </>
  );
}

function RunsPieCard({ go }) {
  const { runs } = useStudy();
  const { openModal, closeModal } = useModal();
  const visible = visibleRuns(runs || []);
  const counts = Object.keys(services).map((key) => ({
    key, label: services[key], value: visible.filter((r) => r.service === key).length, color: serviceColors[key],
  }));
  const open = (service) => openModal({
    title: `${services[service]} deneyleri`, icon: "calendar",
    content: <RunList service={service} onPick={(id) => closeModal(() => go(`sonuc/${id}`))} />,
  });
  return (
    <Card title="Hangi deneyler yapıldı?" icon="pie" delay={3}>
      <Donut data={counts} centerLabel="deney" onSelect={open} label="Servise göre deney sayısı" />
      <p className="faint">Bir dilime tıkla, o servisin deneylerini gör.</p>
    </Card>
  );
}

function NextCard({ go }) {
  const { liveEntry, liveRun } = useStudy();
  if (liveEntry) {
    const counts = stageCounts(liveRun);
    const value = counts.total ? counts.collected / counts.total : null;
    return (
      <Card title="Deney sürüyor" icon="pulse" delay={4} onOpen={() => go("deney")} hint="Deneye git">
        <div className="next-live">
          <Ring value={value} size={120} tone="accent" showTone={false} label={`${counts.collected}/${counts.total} dakika`} />
          <div className="stack-sm">
            <span className="big-sm">{services[liveEntry.service]}</span>
            <Chip tone="mid" icon="pulse">{liveRun ? { baseline: "Normal öğreniliyor", ready: "Arıza bekleniyor", fault: "Arıza izleniyor" }[liveRun.phase] : "Yükleniyor"}</Chip>
          </div>
        </div>
      </Card>
    );
  }
  return (
    <Card title="Yeni deney" icon="flask" delay={4} className="next-card">
      <p className="lead">Bir servisi bilerek boz, RootLens bulabilecek mi gör.</p>
      <Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => go("deney")}>Yeni deney başlat</Button>
    </Card>
  );
}
