import { GroupedBars } from "../charts/Bars";
import { isNormalRun } from "../lib/derive";
import { integer, percent } from "../lib/format";
import { cellRates } from "../lib/grade";
import { aiMethods, dataSources, matrixColumns, methods, modelColors, serviceName } from "../lib/labels";
import { Button, Card, Chip } from "../ui";
import { recordsLink } from "./Records";

const healthyStages = new Set(["reference", "control"]);

/** Sums what was collected for the broken service, split into healthy minutes and fault minutes. */
function stageTotals(run) {
  const groups = { healthy: { minutes: 0, counts: {}, calls: 0, failed: 0 }, fault: { minutes: 0, counts: {}, calls: 0, failed: 0 } };
  for (const window of run.windows || []) {
    if (!window.collection) continue;
    const group = healthyStages.has(window.stage) ? groups.healthy : groups.fault;
    group.minutes += 1;
    for (const [source, count] of Object.entries(window.collection.target_counts || {})) group.counts[source] = (group.counts[source] || 0) + count;
    const audit = window.collection.operation_audit;
    if (audit) { group.calls += audit.observed_server_spans || 0; group.failed += audit.error_server_spans || 0; }
  }
  return groups;
}

/** "What did the broken service's own records look like when healthy, and when we broke it?" */
export function StageRecords({ run, go, lab }) {
  if (isNormalRun(run) || lab) return null;
  const groups = stageTotals(run);
  if (!groups.healthy.minutes || !groups.fault.minutes) return null;
  const columns = [
    { key: "healthy", title: "Sağlıklıyken", note: "normal öğrenme + kontrol", tone: "good", data: groups.healthy },
    { key: "fault", title: "Bozukken", note: "arıza dakikaları", tone: "bad", data: groups.fault },
  ];
  return (
    <Card title={`${serviceName(run.service)} servisinin kayıtları`} icon="doc" delay={2}
      headExtra={<span className="faint">sağlıklı ve bozuk yan yana</span>}>
      <div className="stage-compare">
        {columns.map(({ key, title, note, tone, data }) => (
          <section key={key} className={`stage-compare__col tone-${tone}`}>
            <header><Chip tone={tone}>{title}</Chip><small>{data.minutes} dakika · {note}</small></header>
            <ul className="stage-compare__rows">
              {dataSources.map((source) => (
                <li key={source.key}>
                  <span>{source.plain}</span>
                  <b className="num">{integer(data.counts[source.key] ?? 0)}</b>
                  <small>kayıt</small>
                </li>
              ))}
            </ul>
            <p className="stage-compare__calls">
              Çağrılarda hata:{" "}
              <b className="num">{data.calls ? `${integer(data.failed)} / ${integer(data.calls)}` : "—"}</b>
              {data.calls > 0 && <span className="num"> ({percent(data.failed / data.calls)})</span>}
            </p>
          </section>
        ))}
      </div>
      <Button icon="doc" onClick={() => go(recordsLink(run.id, { service: run.service }))}>Bu kayıtları tek tek gör</Button>
    </Card>
  );
}

/** Each AI model on each kind of data: alone (numbers, logs, traces) and all three together. */
export function ModelsByData({ run, onOpen }) {
  const normal = isNormalRun(run);
  const rows = run.result?.model_matrix?.rows;
  if (!rows) return null;
  const field = normal ? "false_alarm_rate" : "recall";
  const value = (group, series) => {
    const cell = rows[series.key]?.[group.key];
    return cell ? cellRates(cell)[field] : null;
  };
  return (
    <Card title={normal ? "Hangi veriyle boşuna alarm verdi?" : "Hangi model, hangi veriyle daha iyi?"} icon="layers" delay={4}
      onOpen={onOpen} hint="Ayrıntı"
      headExtra={<span className="faint">{normal ? "düşük = iyi" : "yüksek = arızayı daha çok yakaladı"}</span>}>
      <GroupedBars label="Model ve veri türüne göre başarı"
        groups={matrixColumns.map((c) => ({ key: c.key, label: c.key === "Hepsi" ? "Üçü birlikte" : `Yalnız ${c.plain.toLowerCase()}` }))}
        series={aiMethods.map((key) => ({ key, label: methods[key], color: modelColors[key] }))}
        value={value} />
      <p className="faint">Her model önce tek bir veri türüyle, sonra üçüyle birlikte çalıştırıldı. Tek deneyde dakika sayısı az olduğu için yüzdeler yuvarlak görünebilir; asıl karşılaştırma “Karşılaştırma” sayfasında.</p>
    </Card>
  );
}
