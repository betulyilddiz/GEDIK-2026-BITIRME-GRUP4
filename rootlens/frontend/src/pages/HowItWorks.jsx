import { methods, runLabel } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, PageHead } from "../ui";
import RunJourney from "./Journey";
import { RunPicker } from "./parts";

export default function HowItWorks({ go }) {
  const { dashboardError, resultRun: run, resultId, selectRun, model } = useStudy();
  return (
    <>
      <PageHead title="Nasıl çalışır?" text="Veri nereden gelir, nereye gider?"
        actions={<><span className="faint">Sayılar bu deneyden:</span><RunPicker value={resultId} onPick={selectRun} /></>} />
      {dashboardError && <Banner tone="bad">Analiz servisine ulaşılamıyor; kaynak durumları güncel değil.</Banner>}
      <RunJourney go={go} />
      <div className="row">
        {run && <span className="faint">{runLabel(run, true)} · {methods[model]} · kutulara tıkla, ayrıntısını gör</span>}
        <span className="grow" />
        <Button variant="ghost" iconRight="arrow-right" onClick={() => go("nasil/ayrinti")}>Tüm teknik ayrıntılar</Button>
      </div>
    </>
  );
}
