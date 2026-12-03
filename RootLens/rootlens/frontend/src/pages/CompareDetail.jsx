import { links } from "../api";
import { useReport, useSources } from "../hooks/usePooled";
import { number } from "../lib/format";
import { aiMethods, conditionRank, conditionTitle } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, EmptyState, LinkButton, LoadingCard, PageHead } from "../ui";
import Icon from "../ui/Icon";
import { MetricTable, SourceTable } from "./ResultsDetail";

export default function CompareDetail({ go }) {
  const { completedCount } = useStudy();
  const report = useReport(completedCount || null);
  const sources = useSources(completedCount || null);
  const back = <button type="button" className="back-link" onClick={() => go("karsilastirma")}><Icon name="arrow-left" size={16} />Karşılaştırmaya dön</button>;
  const head = (
    <PageHead title="Karşılaştırma ayrıntıları" text="Tekrarlar birleşik, tam tablolar." back={back}
      actions={<><LinkButton icon="download" href={links.reportCsv()}>CSV</LinkButton><LinkButton icon="download" href={links.reportJson()} download>JSON</LinkButton></>} />
  );
  if (report.loading && !report.data) return <>{head}<LoadingCard lines={6} /></>;
  if (!report.data) return <>{head}<EmptyState title="Rapor hazır değil" text={report.error?.message} /></>;
  const data = report.data;
  const conditions = Object.entries(data.conditions).sort((a, b) => conditionRank(a[0]) - conditionRank(b[0]) || a[0].localeCompare(b[0]));
  const detection = {
    head: <><th className="num">Medyan tespit</th><th className="num">Tespit edilen deney</th></>,
    cell: (key, v) => <><td className="num">{v.median_detection_seconds == null ? "—" : `${number(v.median_detection_seconds)} sn`}</td>
      <td className="num">{v.detected_runs ?? "—"}/{v.detection_eligible_runs ?? "—"}</td></>,
  };
  return (
    <>
      {head}
      <p className="note">{data.runs.length} tamamlanmış deney rapora alındı · {data.excluded_runs.length} deney kapsam dışı · dakika {data.timing?.window_seconds} sn · politika <code>{data.collection_policy}</code></p>
      {data.history_truncated && <Banner tone="mid">Son {data.history_limit} deney kaydı tarandı. Daha eski deneyler CLI raporuyla ayrıca birleştirilebilir.</Banner>}

      <section className="detail-section card card--flat">
        <h2>Tüm deneylerde hangi veri türü yakaladı?</h2>
        <p className="note">{sources.data?.runs ?? "—"} arıza deneyinin toplamı · asıl sonuç bu tablodur.</p>
        <SourceTable matrix={sources.data} />
      </section>

      {conditions.map(([condition, cohorts]) => {
        const group = cohorts.including_one_class_svm;
        const ablation = cohorts.ablation_all_sources;
        return (
          <section key={condition} className="detail-section card card--flat">
            <h2>{conditionTitle(condition)}</h2>
            <p className="note">{group.runs} deney · {group.common_windows}/{group.planned_labeled_windows} ortak dakika · {group.common_fault_windows} arızalı, {group.common_control_windows} normal</p>
            <MetricTable methods={group.methods} keys={aiMethods} extra={detection} />
            <details className="more">
              <summary>Eşik yöntemleri ve birleşik (M+L+T)</summary>
              <MetricTable methods={group.methods} keys={Object.keys(group.methods).filter((k) => !aiMethods.includes(k))} extra={detection} />
            </details>
            {ablation?.methods && (
              <details className="more">
                <summary>Ablasyon · kaynak kombinasyonları ({ablation.common_windows} dakikada üç kaynak da ölçüldü)</summary>
                <MetricTable methods={ablation.methods} keys={Object.keys(ablation.methods)} />
              </details>
            )}
          </section>
        );
      })}

      {data.excluded_runs.length > 0 && (
        <section className="detail-section card card--flat">
          <h2>Kapsam dışı deneyler</h2>
          <div className="table-wrap"><table className="table"><thead><tr><th>Deney</th><th>Neden</th></tr></thead>
            <tbody>{data.excluded_runs.map((item) => <tr key={item.id}><td><button type="button" className="link-btn" onClick={() => go(`sonuc/${item.id}`)}>{item.id.slice(0, 8)}</button></td><td>{item.reason}</td></tr>)}</tbody></table></div>
        </section>
      )}
      <p className="note">“—” veri yetersizliği demektir. Eksik dakikalar başarılı sayılmaz. Yük etiketi operatör beyanıdır. Üstünlük iddiası için yeterli tekrar ve farklı koşul gerekir.</p>
    </>
  );
}
