import Bars, { GroupedBars } from "../charts/Bars";
import Donut from "../charts/Donut";
import Ring from "../charts/Ring";
import { useReport, useSourceModels, useSources } from "../hooks/usePooled";
import { answerFor, isNormalRun, stageCounts, visibleRuns } from "../lib/derive";
import { formatDate, percent } from "../lib/format";
import { measures, winners } from "../lib/grade";
import { useEffect, useState } from "react";
import { dataSources, methodKeys, methodTitles, methods, modelKey, runLabel, serviceColors, serviceName, services, sourceColors, sourceKeys, sourceTitles } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Button, Card, Chip, EmptyState, LoadingCard, PageHead, Points } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { RunList, ServiceBadge, VerdictChip } from "./parts";

export default function Home({ go }) {
  const study = useStudy();
  const { runs, loadingRuns, liveEntry } = study;
  const visible = visibleRuns(runs || []);
  const action = liveEntry
    ? <Button variant="primary" iconRight="arrow-right" onClick={() => go("deney")}>Çalışan deneyi aç</Button>
    : <Button variant="primary" iconRight="arrow-right" onClick={() => go("deney")}>Yeni deney başlat</Button>;
  return (
    <>
      <PageHead title="Proje özeti" text="Mikroservislerde arıza tespiti: servisleri bilerek bozduk; metrik, log ve trace için yapay zekâ modelleri arızayı ve kaynağını bulmaya çalıştı." actions={action} />
      {loadingRuns ? <LoadingCard lines={3} /> : !visible.length ? (
        <Card><EmptyState icon="flask" title="Henüz deney yok" text="İlk deneyi başlat; sonuçlar burada belirsin." /></Card>
      ) : (
        <>
          <ModelsOverview go={go} total={visible.length} />
          <div className="grid-2">
            <LastRunCard go={go} />
            <RunsPieCard go={go} />
          </div>
        </>
      )}
    </>
  );
}

function LastRunCard({ go }) {
  const { resultRun: run, model, selectedId, selectRun, runs, completedCount } = useStudy();
  const sources = useSources(completedCount || null);
  const valid = new Set((sources.data?.by_run || []).map((r) => r.id));
  const [auto, setAuto] = useState(false);
  // Nobody picked an experiment: open on the newest experiment that entered the results, not on an excluded one.
  useEffect(() => {
    if (selectedId || !valid.size || (run && valid.has(run.id))) return;
    const newest = (runs || []).find((r) => valid.has(r.id));
    if (newest) { setAuto(true); selectRun(newest.id); }
  }, [valid.size, run?.id, selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
  const title = auto || !selectedId ? "Son geçerli deney" : "Seçili deney";
  const excluded = run && valid.size > 0 && !valid.has(run.id) && run.service !== "normal";
  // Until the list of valid experiments is in and the switch above has happened, the newest run may be an
  // excluded one: show nothing to click rather than a wrong "Son geçerli deney".
  const switching = !selectedId && run && ((sources.loading && !sources.data) || (!valid.has(run.id) && (runs || []).some((r) => valid.has(r.id))));
  if (!run || switching) return <LoadingCard lines={2} />;
  if (!run.result) return <Card title={title} icon="target" onOpen={() => go(`sonuc/${run.id}`)}><p className="muted">{runLabel(run, true)} · sonuç hazırlanıyor.</p></Card>;
  const answer = answerFor(run, model, "");
  const normal = isNormalRun(run);
  return (
    <Card title={title} icon="target" delay={1} onOpen={() => go(`sonuc/${run.id}`)} hint="Sonucu aç">
      <div className="answer__main">
        <ServiceBadge service={run.service} size={46} />
        <div>
          <p className="kicker">{runLabel(run, true)}</p>
          {excluded && <Chip tone="mid">hesaba katılmadı</Chip>}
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

/** The whole project at a glance: every valid experiment pooled; one chart per measure, the five models side by side. */

function ModelsOverview({ go, total }) {
  const { completedCount } = useStudy();
  const sources = useSources(completedCount || null);
  const charts = [
    { key: "recall", title: "Arızayı yakalama", tech: "Recall", note: "Gerçek arıza dakikalarının ne kadarında alarm verdi?" },
    { key: "f1", title: "Denge puanı", tech: "F1", note: "Yakalama ile alarm doğruluğunun dengesi" },
    { key: "top1", title: "Bozuk servisi ilk tahminde bulma", tech: "Top-1", note: "Kaynak olarak ilk sıraya doğru servisi koydu mu?" },
    { key: "false_alarm_rate", title: "Yanlış alarm", tech: "düşük iyi", note: "Arıza yokken ne kadar sık alarm verdi?", invert: true },
  ];
  const studied = useSourceModels().data;
  const groups = methodKeys.map((key) => ({ key, label: methodTitles[key] }));
  const series = sourceKeys.map((key) => ({ key, label: sourceTitles[key] + (key === "log" ? " *" : ""), color: sourceColors[key] }));
  return (
    <Card title="Tüm deneylerde 5 yöntemin başarısı" icon="bars" onOpen={() => go("karsilastirma")} hint="Model raporu"
      headExtra={<span className="faint">{studied?.runs ?? sources.data?.runs ?? "…"} geçerli deneyin toplamı · her yöntem metrik, log, trace ve üçü birlikte</span>}>
      {!studied?.available ? <p className="muted">Hesaplanıyor…</p> : (
        <>
        <div className="overview-charts">
          {charts.map((c) => (
            <section key={c.key} className="overview-chart" aria-label={c.title}>
              <h3>{c.title} <small>({c.tech})</small></h3>
              <p className="faint">{c.note}</p>
              <GroupedBars groups={groups} series={series} label={c.title}
                value={(g, sr) => studied.pooled[modelKey(g.key, sr.key)]?.[c.key] ?? null} />
            </section>
          ))}
        </div>
        {studied?.available && <p className="faint">Her deney, o deneyi hiç görmemiş modelle test edildi. * Log verisi (BERT ile anlam vektörü) log metni saklanan {studied.text_runs} deneyde ölçüldü.</p>}
        </>
      )}
    </Card>
  );
}

function RunsPieCard({ go }) {
  const { runs, completedCount } = useStudy();
  const counted = useSources(completedCount || null).data?.runs ?? null;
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
      <p className="faint">{counted != null && `${counted} tanesi hesaba girdi (arızanın gerçekten uygulandığı doğrulanan deneyler) · `}Bir dilime tıkla, o servisin deneylerini gör.</p>
    </Card>
  );
}
