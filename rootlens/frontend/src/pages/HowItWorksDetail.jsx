import { useStudy } from "../state/StudyContext";
import { formatClock, formatDateSec } from "../lib/format";
import { dataSources, observabilityTools, runLabel, serviceTitle, services, sourceByKey } from "../lib/labels";
import { Banner, Button, Chip, PageHead } from "../ui";
import Icon from "../ui/Icon";
import { RunPicker } from "./parts";

export default function HowItWorksDetail({ go }) {
  const { dashboard, resultRun: run, resultId, selectRun, collectNow, collecting } = useStudy();
  const back = <button type="button" className="back-link" onClick={() => go("nasil")}><Icon name="arrow-left" size={16} />Şemaya dön</button>;
  return (
    <>
      <PageHead title="Teknik ayrıntılar" text="Kaynaklar, toplama ve veri kontrolü." back={back}
        actions={<RunPicker value={resultId} onPick={selectRun} />} />

      <section className="detail-section card card--flat">
        <div className="row-between"><h2>Veri kaynakları</h2>
          <Button size="sm" icon="refresh" disabled={collecting} onClick={collectNow}>{collecting ? "Kontrol ediliyor…" : "Şimdi yenile"}</Button></div>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Kaynak</th><th>Tür</th><th>Durum</th><th>Ayrıntı</th></tr></thead>
          <tbody>{dataSources.map((s) => {
            const source = dashboard?.sources?.find((x) => x.name === s.key);
            return <tr key={s.key}><th scope="row">{s.tool}</th><td>{s.tech} · {s.plain}</td>
              <td>{source?.status === "connected" ? <Chip tone="good">Bağlı</Chip> : source?.status === "unavailable" ? <Chip tone="bad">Ulaşılamıyor</Chip> : <Chip tone="none">Bekliyor</Chip>}</td>
              <td>{source?.detail || "—"}</td></tr>;
          })}</tbody>
        </table></div>
        <p className="note">Hedef: {dashboard?.target || "—"} · {dashboard?.poll_seconds || 30} sn'de bir kontrol · son kontrol {formatDateSec(dashboard?.last_checked)}</p>
      </section>

      {run && (
        <section className="detail-section card card--flat">
          <h2>Toplama kaydı · {runLabel(run, true)}</h2>
          <p className="note">Politika <code>{run.integrity?.policies?.join(", ") || "—"}</code> · izlenen servis <code>{run.trace_service}</code></p>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Dakika</th><th>Aşama</th>{dataSources.map((s) => <th key={s.key} className="num">{s.tech}<small>tümü / hedef</small></th>)}<th>Hedef işlem</th><th>Sorunlar</th></tr></thead>
            <tbody>{run.windows.map((w) => {
              const c = w.collection;
              const audit = c?.operation_audit;
              return (
                <tr key={w.start}>
                  <th scope="row">{formatClock(w.start)}</th>
                  <td>{{ reference: "Öğrenme", control: "Kontrol", fault: "Arıza" }[w.stage] || w.stage}</td>
                  {dataSources.map((s) => <td key={s.key} className="num">{c ? `${c.counts?.[s.key] ?? "—"} / ${c.target_counts?.[s.key] ?? "—"}` : "—"}
                    {c && c.sources?.[s.key] !== "ok" && <div className="v-bad">{c.sources?.[s.key] || "yok"}</div>}</td>)}
                  <td>{audit ? `${audit.expected_operation}: ${audit.observed_server_spans} span, ${audit.error_server_spans} hatalı` : "—"}</td>
                  <td>{c ? (c.issues?.length ? c.issues.join(" · ") : "—") : "Bekleniyor"}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
          {run.late_arrivals?.note && <p className="note">{run.late_arrivals.note}</p>}
        </section>
      )}

      <CheckSection />
    </>
  );
}

function CheckSection() {
  const { form, setService, check, checking, diagnostic, checkedService } = useStudy();
  return (
    <section className="detail-section card card--flat">
      <div className="row-between">
        <h2>Canlı veri kontrolü</h2>
        <div className="row">
          <select className="select" value={form.service} onChange={(e) => setService(e.target.value)} aria-label="Servis">
            {Object.entries(services).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <Button size="sm" icon="search" disabled={checking} onClick={check}>{checking ? "Kontrol ediliyor…" : "Kontrol et"}</Button>
        </div>
      </div>
      {!diagnostic ? <p className="note">Son bir dakikada servisin üç veri türünde de görünüp görünmediğini kontrol eder (en fazla ~1 dakika sürer).</p> : (
        <>
          <p className="note">{serviceTitle(checkedService)} · {formatDateSec(diagnostic.checked_at)} · {formatClock(diagnostic.window_start)}–{formatClock(diagnostic.window_end)}</p>
          <div className="row">
            {Object.entries(diagnostic.telemetry?.status || {}).map(([k, v]) => <Chip key={k} tone={v === "ok" ? "good" : "bad"}>{sourceByKey[k]?.tech || k}: {v}</Chip>)}
            {diagnostic.targets?.[checkedService] && (diagnostic.targets[checkedService].all_sources_observed
              ? <Chip tone="good">Hedef servis üç türde de görüldü</Chip>
              : <Chip tone="bad">Eksik: {diagnostic.targets[checkedService].missing_sources.map((s) => sourceByKey[s]?.tech || s).join(", ")}</Chip>)}
          </div>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Servis</th>{dataSources.map((s) => <th key={s.key} className="num">{s.tech}</th>)}</tr></thead>
            <tbody>{[...new Set(Object.values(diagnostic.telemetry?.service_samples || {}).flatMap((x) => Object.keys(x)))]
              .filter((n) => !observabilityTools.has(n)).sort()
              .map((name) => <tr key={name}><th scope="row">{serviceTitle(name)}</th>{dataSources.map((s) => <td key={s.key} className="num">{diagnostic.telemetry.service_samples[s.key]?.[name] ?? "—"}</td>)}</tr>)}</tbody>
          </table></div>
          {diagnostic.telemetry?.sample_limits_reached?.length > 0 && <p className="note">Örnek sınırına ulaşıldı: {diagnostic.telemetry.sample_limits_reached.join(", ")} (sayılar alt sınırdır).</p>}
          {diagnostic.telemetry?.issues?.length > 0 && <Banner tone="mid">{diagnostic.telemetry.issues.join(" · ")}</Banner>}
          <p className="note">Arıza ayarları: {diagnostic.features?.reachable ? "okundu" : "okunamadı"}{diagnostic.features?.active_flags?.length ? ` · açık: ${diagnostic.features.active_flags.map((f) => f.flag).join(", ")}` : " · açık arıza yok"}. {diagnostic.features?.note}</p>
          <p className="note">{diagnostic.meaning}</p>
        </>
      )}
    </section>
  );
}
