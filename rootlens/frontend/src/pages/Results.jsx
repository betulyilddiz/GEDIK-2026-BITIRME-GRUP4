import { useEffect } from "react";
import Ring from "../charts/Ring";
import { answerFor, isNormalRun } from "../lib/derive";
import { gradeModel, measures } from "../lib/grade";
import { aiMethods, methods, serviceName } from "../lib/labels";
import { ModelModal, SourcesModal } from "../modals/ResultModals";
import { useStudy } from "../state/StudyContext";
import { Button, Card, Chip, EmptyState, LoadingCard, PageHead } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { ModelsByData } from "./ResultCards";
import { ModelPicker, RunNotices, RunPicker } from "./parts";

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
  const { model } = useStudy();
  const { openModal } = useModal();
  const answer = answerFor(run, model, "");
  return (
    <>
      <Card title="Model karneleri" icon="brain" delay={1} headExtra={<span className="faint">Tıkla, ayrıntısını gör</span>}>
        <div className="grid-3">
          {aiMethods.map((key) => <ModelCard key={key} run={run} modelKey={key} selected={false}
            onOpen={() => openModal({ title: methods[key], icon: "brain", content: <ModelModal modelKey={key} /> })} />)}
        </div>
        {answer.lead && !isNormalRun(run) && (
          <p className="faint">Bozulan servis: <strong>{serviceName(run.service)}</strong> · {methods[model]} ilk adayı {serviceName(answer.lead.service)} gösterdi.</p>
        )}
      </Card>

      <ModelsByData run={run} onOpen={() => openModal({ title: "Hangi veri yakaladı?", icon: "layers", content: <SourcesModal modelKey={model} /> })} />

      <div className="row results-actions">
        {!lab && <Button variant="primary" icon="doc" onClick={() => go(`sonuc/${run.id}/kayitlar?kaynak=OpenSearch`)}>Servislerin loglarını gör</Button>}
        <Button iconRight="arrow-right" onClick={() => go(`sonuc/${run.id}/ayrinti`)}>Tüm ayrıntılar</Button>
      </div>
    </>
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

