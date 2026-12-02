import Bars, { GroupedBars } from "../charts/Bars";
import Donut from "../charts/Donut";
import Ring from "../charts/Ring";
import { useReport, useSources } from "../hooks/usePooled";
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
      <PageHead title="Şu an durum ne?" text="Mikroservislerde arıza tespiti: servisleri bilerek bozduk, 5 yapay zekâ modeli arızayı ve kaynağını bulmaya çalıştı." />
      {loadingRuns ? <LoadingCard lines={3} /> : !visible.length ? (
        <Card><EmptyState icon="flask" title="Henüz deney yok" text="İlk deneyi başlat; sonuçlar burada belirsin."
          action={<Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => go("deney")}>İlk deneyi başlat</Button>} /></Card>
      ) : (
        <>
          <ModelsOverview go={go} total={visible.length} />
          <div className="grid-2">
            <LastRunCard go={go} />
            <NextCard go={go} />
          </div>
          <div className="grid-2">
            <RunsPieCard go={go} />
          </div>
        </>
      )}
    </>
  );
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

/** The whole project at a glance: every valid experiment pooled, the five models side by side. */
function ModelsOverview({ go, total }) {
  const { completedCount } = useStudy();
  const sources = useSources(completedCount || null);
  const report = useReport(completedCount || null);
  const rows = sources.data?.rows || {};
  const root = report.data?.comparisons?.all?.including_one_class_svm?.methods || {};
  const series = [
    { key: "recall", label: "Arızayı yakalama (Recall)", color: "var(--series-6)" },
    { key: "f1", label: "Denge puanı (F1)", color: "var(--series-1)" },
    { key: "top1", label: "Bozuk servisi ilk tahminde bulma (Top-1)", color: "var(--series-7)" },
    { key: "false_alarm_rate", label: "Yanlış alarm (düşük iyi)", color: "var(--series-8)" },
  ];
  const value = (group, s) => (s.key === "top1" ? root[group.key]?.top1 : rows[group.key]?.Hepsi?.[s.key]) ?? null;
  return (
    <Card className="overview-models" title="Tüm deneylerde 5 modelin başarısı" icon="bars" onOpen={() => go("karsilastirma")} hint="Model raporu"
      headExtra={<span className="faint">{total} deney yapıldı · {sources.data?.runs ?? "…"} geçerli deney · metrik + log + trace birlikte</span>}>
      {!sources.data ? <p className="muted">Hesaplanıyor…</p> : (
        <GroupedBars label="Beş modelin tüm deneylerdeki sonuçları" groups={aiMethods.map((key) => ({ key, label: methods[key] }))} series={series} value={value} />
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

function NextCard({ go }) {
  const { liveEntry, liveRun } = useStudy();
  if (liveEntry) {
    const counts = stageCounts(liveRun);
    const value = counts.total ? counts.collected / counts.total : null;
    return (
      <Card title="Deney sürüyor" icon="pulse" delay={4}>
        <div className="next-live">
          <Ring value={value} size={120} tone="accent" showTone={false} label={`${counts.collected}/${counts.total} dakika`} />
          <div className="stack-sm">
            <span className="big-sm">{services[liveEntry.service]}</span>
            <Chip tone="mid" icon="pulse">{liveRun ? { baseline: "Normal öğreniliyor", ready: "Arıza bekleniyor", fault: "Arıza izleniyor" }[liveRun.phase] : "Yükleniyor"}</Chip>
          </div>
        </div>
        <Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => go("deney")}>Çalışan deneyi aç</Button>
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
