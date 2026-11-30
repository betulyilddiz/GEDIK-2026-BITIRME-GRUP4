import { useEffect, useState } from "react";
import { api } from "../api";
import { formatDate, integer, percent } from "../lib/format";
import { observabilityTools, outsideAnalysis, runLabel, serviceName } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, Chip, EmptyState, LoadingCard, PageHead } from "../ui";
import Icon from "../ui/Icon";
import { RunPicker } from "./parts";

/** Every service of one experiment: how many logs when healthy, how many when we broke something. */
export default function Services({ go }) {
  const { resultRun: run, resultId, selectRun, loadingRuns, runs } = useStudy();
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    if (!resultId) return undefined;
    let alive = true;
    setState({ loading: true });
    api.logs(resultId, { limit: 1 }).then((data) => alive && setState({ data })).catch((error) => alive && setState({ error }));
    return () => { alive = false; };
  }, [resultId]);

  const head = (
    <PageHead title="Servislerin verileri" text="Her servis sağlıklıyken ve bozukken ne kadar log yazdı? Birine tıkla, loglarını oku."
      actions={<RunPicker value={resultId} onPick={selectRun} />} />
  );
  if (loadingRuns) return <>{head}<LoadingCard lines={4} /></>;
  if (!runs?.length) {
    return <>{head}<EmptyState icon="flask" title="Henüz deney yok" text="Bir deney çalıştırınca servislerin verileri burada görünür."
      action={<Button variant="primary" iconRight="arrow-right" onClick={() => go("deney")}>Deneye git</Button>} /></>;
  }
  if (state.error) return <>{head}<Banner tone="bad">Veriler alınamadı: {state.error.message}</Banner></>;
  if (state.loading || !state.data) return <>{head}<LoadingCard lines={4} /></>;
  if (!state.data.available) return <>{head}<Banner tone="mid">{state.data.reason}</Banner></>;

  const broken = run?.service;
  const rows = Object.entries(state.data.by_service)
    .filter(([name]) => !outsideAnalysis.has(name) && !observabilityTools.has(name))
    .map(([name, d]) => ({ name, d, bad: d.fault.warn + d.fault.error }))
    .sort((a, b) => (b.name === broken) - (a.name === broken) || b.bad - a.bad || a.name.localeCompare(b.name));

  return (
    <>
      {head}
      <p className="faint">{run ? `${runLabel(run, true)} · ${formatDate(run.started_at)}` : ""}</p>
      {!state.data.has_text && (
        <Banner tone="mid" icon="info">Bu eski deneyde yalnız log <strong>sayıları</strong> kayıtlı, mesaj yazıları kayıtlı değil. Yeni bir deneyde mesajlar da saklanır.</Banner>
      )}
      <div className="svc-cards">
        {rows.map(({ name, d, bad }) => (
          <button type="button" key={name} className={"svc-card" + (name === broken ? " is-broken" : "")}
            onClick={() => go(`sonuc/${resultId}/kayitlar?servis=${encodeURIComponent(name)}&kaynak=OpenSearch`)}>
            <span className="svc-card__head">
              <strong>{serviceName(name)}</strong>
              {name === broken && <Chip tone="bad" icon="bolt">bozduğumuz</Chip>}
            </span>
            <span className="svc-card__row is-good"><Icon name="check" size={16} strokeWidth={3} /><span>Sağlıklıyken</span><b className="num">{integer(d.healthy.total)}</b><small>log</small></span>
            <span className={"svc-card__row " + (bad ? "is-bad" : "is-good")}>
              <Icon name={bad ? "x" : "check"} size={16} strokeWidth={3} /><span>Bozukken</span><b className="num">{integer(d.fault.total)}</b>
              <small>{bad ? `${integer(bad)} hatalı (${percent(d.fault.total ? bad / d.fault.total : null)})` : "hata yok"}</small>
            </span>
            <span className="svc-card__more">Logları aç <Icon name="chevron-right" size={14} /></span>
          </button>
        ))}
      </div>
    </>
  );
}
