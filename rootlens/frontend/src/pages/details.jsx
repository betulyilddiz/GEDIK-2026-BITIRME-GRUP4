import { useEffect, useState } from "react";
import { api } from "../api";
import { duration, formatClock, formatDate, formatDateSec, integer, number, percent, signalValue } from "../lib/format";
import { PRIMARY_MODEL, methods, runLabel } from "../lib/labels";
import { serviceCard } from "../lib/plain";

// Second level of every page: the real values behind a card, with the formula and the steps. Opened in the side panel.
const name = (key) => serviceCard(key)?.name || key;
const plainName = (text) => String(text || "").replace(/span/gi, "adım").replace(/\(medyan\)/gi, "(ortanca)");
const sourceName = { Prometheus: "Metrik", OpenSearch: "Log", Jaeger: "Çağrı izi" };

function Steps({ items }) {
  return <ol className="steps-list">{items.map((item, index) => <li key={index}>{item}</li>)}</ol>;
}

/** Overview: the services behind one of the four counts. */
export function ServiceListDetail({ services, go, close }) {
  if (!services.length) return <p className="faint">Bu grupta servis yok.</p>;
  return (
    <div className="table-wrap"><table className="table">
      <thead><tr><th>Servis</th><th className="num">Hata oranı</th><th className="num">İstek/sn</th><th /></tr></thead>
      <tbody>{services.map((s) => (
        <tr key={s.name}>
          <th scope="row">{name(s.name)}</th>
          <td className="num">{s.error_rate == null ? "—" : percent(s.error_rate)}</td>
          <td className="num">{s.requests_per_second == null ? "—" : number(s.requests_per_second)}</td>
          <td className="row-actions"><button type="button" className="btn btn--sm" onClick={() => close(() => go("servis?servis=" + s.name))}>İncele</button></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

/** One experiment: what was configured, what really happened, minute by minute. */
export function RunFacts({ run, go, close }) {
  const [stats, setStats] = useState(null);
  const [detail, setDetail] = useState(run.fault_marked_at !== undefined ? run : null);
  useEffect(() => {
    let alive = true;
    api.faultStats(run.id).then((d) => alive && setStats(d)).catch(() => {});
    if (!detail) api.run(run.id).then((d) => alive && setDetail(d)).catch(() => {});
    return () => { alive = false; };
  }, [run.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const seconds = detail?.completed_at && detail?.started_at ? (new Date(detail.completed_at) - new Date(detail.started_at)) / 1000 : null;
  return (
    <div className="stack">
      <dl className="kv">
        <dt>Arıza</dt><dd>{runLabel(run)}</dd>
        <dt>Başlangıç</dt><dd className="num">{formatDateSec(run.started_at)}</dd>
        {detail?.fault_marked_at && <><dt>Arıza onayı</dt><dd className="num">{formatDateSec(detail.fault_marked_at)}</dd></>}
        {detail?.completed_at && <><dt>Bitiş</dt><dd className="num">{formatDateSec(detail.completed_at)}{seconds != null ? ` · ${duration(seconds)}` : ""}</dd></>}
        {stats && <>
          <dt>Ayarlanan hata oranı</dt><dd className="num">{stats.configured_rate == null ? "Oran ayarı yok (erişilemezlik, gecikme veya yük arızası)" : percent(stats.configured_rate)}</dd>
          <dt>Gerçekleşen hata oranı</dt><dd className="num">{stats.observed_rate == null ? "—" : percent(stats.observed_rate)} · {integer(stats.failed)} hatalı / {integer(stats.requests)} istek</dd>
          <dt>Hedef işlem</dt><dd>{stats.operation || "—"}</dd>
          <dt>Arıza doğrulandı mı</dt><dd>{stats.effective === true ? "Evet: hatalı istek görüldü" : stats.effective === false ? stats.invalid_reason : "Oran arızası değil ya da yeterli istek yok; elenmedi"}</dd>
        </>}
      </dl>
      {stats?.minutes?.length > 0 && (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Dakika</th><th>Dönem</th><th className="num">İstek</th><th className="num">Hatalı</th><th className="num">Oran</th></tr></thead>
          <tbody>{stats.minutes.map((m) => (
            <tr key={m.start}><td className="num">{formatClock(m.start)}</td><td>{m.stage === "fault" ? "Arızalı dönem" : "Kontrol"}</td><td className="num">{integer(m.requests)}</td><td className="num">{integer(m.failed)}</td><td className="num">{m.observed_rate == null ? "—" : percent(m.observed_rate)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {stats && <p className="faint">{stats.note}</p>}
      <div className="row">
        {run.service !== "normal" && <button type="button" className="btn btn--primary btn--sm" onClick={() => close(() => go(`servis?servis=${run.service}&deney=${run.id}`))}>Servis kayıtlarını aç</button>}
        {run.phase === "complete" && <button type="button" className="btn btn--sm" onClick={() => close(() => go("analiz/" + run.id))}>Analizi aç</button>}
      </div>
    </div>
  );
}

/** Analysis: how the model reached its answer, with the real numbers of that minute. */
export function ModelDecision({ run, lead, bucket, candidate }) {
  const model = run.result?.model?.services?.[lead.service];
  const window = (run.result?.windows || []).find((w) => w.service === lead.service && w.window_start === bucket?.window_start);
  const explain = window?.explain?.[PRIMARY_MODEL];
  const bonus = candidate?.dependency_bonus, penalty = candidate?.dependency_penalty;
  return (
    <div className="stack">
      <Steps items={[
        <><b>Öğrenme.</b> {methods[PRIMARY_MODEL]} yalnız normal dakikalardan öğrendi: {name(lead.service)} için {model ? integer(model.training_windows) : "—"} dakika{model ? `, ${model.features.length} ölçüm (${(model.sources || []).map((s) => sourceName[s] || s).join(", ")})` : ""}. Arızalı dakikalar öğrenmeye hiç girmedi.</>,
        <><b>Puanlama.</b> Her dakikada ölçümlerin normale benzeyip benzemediğine bakar. Puan = 1 + (eşik − normallik) / yayılım, 0 ile 4 arasında kesilir. 1’in üstü alarmdır.</>,
        <><b>Bu dakika.</b> {explain ? <>normallik {number(explain.normality)} · eşik {number(explain.cutoff)} · yayılım {number(explain.spread)} → puan <b className="num">{number(explain.score)}</b>.</> : "Bu dakika için ayrıntı kaydı yok."}</>,
        <><b>Sıralama.</b> Kök neden puanı = anomali puanı{bonus !== undefined ? <> + çağrı zinciri düzeltmesi (+{number(bonus)} − {number(penalty)})</> : ""} = <b className="num">{number(candidate?.rank_score)}</b>. En yüksek puanlı servis kaynak sayılır; eşit puan doğru sayılmaz.</>,
      ]} />
      {explain?.features?.length > 0 && (
        <>
          <h3 className="sub-title">Karara en çok etki eden ölçümler</h3>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Ölçüm</th><th>Veri</th><th className="num">Şimdi</th><th className="num">Normalde</th><th className="num">Puana payı</th></tr></thead>
            <tbody>{explain.features.slice(0, 6).map((f) => (
              <tr key={f.name}><th scope="row">{plainName(f.name)}</th><td>{sourceName[f.source] || f.source}</td>
                <td className="num">{signalValue(f.name, f.value)}</td><td className="num">{signalValue(f.name, f.typical)}</td><td className="num">%{Math.round(f.share * 100)}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="faint">Pay: modelin bu ölçümü yeniden kurarken yaptığı hatanın toplam hataya oranı.</p>
        </>
      )}
    </div>
  );
}

/** Analysis: right or wrong, against the ranking the model produced. */
export function VerdictDetail({ answer, truth, ranking }) {
  return (
    <div className="stack">
      <Steps items={[
        <>Arıza <b>{name(truth)}</b> servisine uygulandı.</>,
        <>Model her servise bir kök neden puanı verdi; en yükseği <b>{answer.lead ? name(answer.lead.service) : "—"}</b>.</>,
        <>Doğru sayılması için en yüksek puanın uygulanan servise ait olması ve başka bir servisle eşit olmaması gerekir. Sonuç: <b>{answer.verdict === "right" ? "doğru" : answer.verdict === "wrong" ? "yanlış" : answer.verdict === "tied" ? "eşit puan, doğru sayılmadı" : "belirlenemedi"}</b>.</>,
      ]} />
      <div className="table-wrap"><table className="table">
        <thead><tr><th>#</th><th>Servis</th><th className="num">Kök neden puanı</th></tr></thead>
        <tbody>{ranking.map((c, i) => <tr key={c.service}><td className="num">{i + 1}</td><th scope="row">{name(c.service)}{c.service === truth ? " · arıza uygulanan" : ""}</th><td className="num">{number(c.rank_score)}</td></tr>)}</tbody>
      </table></div>
    </div>
  );
}

/** Analysis: where the detection time starts and ends. */
export function DetectionDetail({ run, seconds }) {
  const marked = run.fault_marked_at ? new Date(run.fault_marked_at) : null;
  if (seconds == null || !marked) return <p className="faint">Bu deneyde arıza döneminde alarm üretilmedi.</p>;
  const end = new Date(marked.getTime() + seconds * 1000);
  return (
    <div className="stack">
      <Steps items={[
        <><b>Başlangıç:</b> arıza onaylandı, <span className="num">{formatDateSec(marked.toISOString())}</span>.</>,
        <><b>Bitiş:</b> hedef servisin ilk alarm veren arızalı dakikasının sonu + 20 sn veri bekleme, <span className="num">{formatDateSec(end.toISOString())}</span>.</>,
        <><b>Süre</b> = bitiş − başlangıç = <b className="num">{number(seconds)} sn</b> ({duration(seconds)}).</>,
      ]} />
      <p className="faint">Dakikalık pencereler kullanıldığı için tespit süresi en az yaklaşık 1,5 dakikadır; alarm, pencerenin bitişinden sonra değerlendirilir.</p>
    </div>
  );
}

/** Success: why this model is called the best one, with the arithmetic of the criterion. */
export function BestModelDetail({ rows, best, thresholdKey }) {
  const f1 = (c) => (2 * c.tp + c.fp + c.fn ? (2 * c.tp) / (2 * c.tp + c.fp + c.fn) : null);
  const keys = [...Object.keys(rows).filter((k) => k !== thresholdKey), thresholdKey].filter((k) => rows[k]?.Hepsi);
  return (
    <div className="stack">
      <p>Seçim ölçütü: <b>denge puanı (F1)</b> = 2·TP / (2·TP + FP + FN). Yakalama ile boşuna alarmın dengesini tek sayıda toplar. Yalnız yapay zekâ modelleri yarışır; eşik kuralı karşılaştırma içindir.</p>
      {rows[thresholdKey]?.Hepsi && f1(rows[thresholdKey].Hepsi) >= f1(rows[best].Hepsi) && (
        <p className="plain-sentence">Dürüst not: yapay zekâsız eşik kuralının F1 değeri ({percent(f1(rows[thresholdKey].Hepsi))}) {methods[best]} modelinden ({percent(f1(rows[best].Hepsi))}) düşük değil. Bu deney kümesinde yapay zekâ, basit eşik kuralına F1 açısından üstünlük sağlamadı.</p>
      )}
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Model</th><th className="num">TP</th><th className="num">FP</th><th className="num">FN</th><th className="num">2·TP / (2·TP + FP + FN)</th><th className="num">F1</th></tr></thead>
        <tbody>{keys.map((k) => {
          const c = rows[k].Hepsi;
          return <tr key={k}><th scope="row">{k === thresholdKey ? "Eşik kuralı (yapay zekâsız)" : methods[k] || k}{k === best ? " · en başarılı" : ""}</th><td className="num">{c.tp}</td><td className="num">{c.fp}</td><td className="num">{c.fn}</td><td className="num">{2 * c.tp} / {2 * c.tp + c.fp + c.fn}</td><td className="num"><b>{percent(f1(c))}</b></td></tr>;
        })}</tbody>
      </table></div>
    </div>
  );
}

/** Success: Top-1 and Top-3 with their counts, per model. */
export function RootCauseDetail({ stats, models }) {
  const count = stats?.labeled_root_windows || 0;
  return (
    <div className="stack">
      <p>Her arıza dakikasında model servisleri kök neden puanına göre sıralar. <b>Top-1</b>: ilk sıradaki servis gerçekten arıza uygulanan servis. <b>Top-3</b>: arıza uygulanan servis ilk üçte. Eşit puan, ilk sırada doğru sayılmaz. Hesaplanan arıza dakikası: <b className="num">{integer(count)}</b>.</p>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Model</th><th className="num">Top-1</th><th className="num">Top-3</th></tr></thead>
        <tbody>{models.map((k) => {
          const m = stats?.methods?.[k];
          if (!m) return null;
          return <tr key={k}><th scope="row">{methods[k] || k}</th><td className="num">{Math.round(m.top1 * count)} / {count} = <b>{percent(m.top1)}</b></td><td className="num">{Math.round(m.top3 * count)} / {count} = <b>{percent(m.top3)}</b></td></tr>;
        })}</tbody>
      </table></div>
    </div>
  );
}

/** Success: what combining metric, log and trace data adds. */
export function CombinedDetail({ row, model }) {
  const f1 = (c) => (c && 2 * c.tp + c.fp + c.fn ? (2 * c.tp) / (2 * c.tp + c.fp + c.fn) : null);
  const items = [["Metrik", "Metrik"], ["Log", "Log"], ["Trace", "Çağrı izi"], ["Hepsi", "Üçü birlikte"]];
  return (
    <div className="stack">
      <p>{methods[model] || model} modeli aynı deneylerde dört şekilde denendi: yalnız metrik, yalnız log, yalnız çağrı izi ve üçü birlikte. Katkı = birleşik F1 − en iyi tek veri F1.</p>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Veri</th><th className="num">TP</th><th className="num">FP</th><th className="num">FN</th><th className="num">F1</th></tr></thead>
        <tbody>{items.map(([key, label]) => {
          const c = row[key];
          return c ? <tr key={key}><th scope="row">{label}</th><td className="num">{c.tp}</td><td className="num">{c.fp}</td><td className="num">{c.fn}</td><td className="num"><b>{percent(f1(c))}</b></td></tr> : null;
        })}</tbody>
      </table></div>
    </div>
  );
}

/** Success: every experiment behind the numbers, and every one that was left out and why. */
export function RunsUsedDetail({ byRun, excluded, go, close }) {
  return (
    <div className="stack">
      <h3 className="sub-title">Hesaba giren deneyler ({byRun.length})</h3>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Deney</th><th>Tarih</th><th className="num">TP</th><th className="num">FP</th><th className="num">FN</th><th className="num">TN</th></tr></thead>
        <tbody>{byRun.map((r) => {
          const c = r.rows?.[PRIMARY_MODEL]?.Hepsi;
          return <tr key={r.id} className="is-click" onClick={() => close(() => go("analiz/" + r.id))}><th scope="row">{runLabel(r, true)}</th><td className="num">{formatDate(r.started_at)}</td><td className="num">{c?.tp ?? "—"}</td><td className="num">{c?.fp ?? "—"}</td><td className="num">{c?.fn ?? "—"}</td><td className="num">{c?.tn ?? "—"}</td></tr>;
        })}</tbody>
      </table></div>
      {excluded.length > 0 && (
        <>
          <h3 className="sub-title">Hesaba katılmayan deneyler ({excluded.length})</h3>
          <ul className="plain-list">{excluded.map((r) => <li key={r.id}><b>{runLabel(r, true)}</b> · {formatDate(r.started_at)}<br />{r.reason}</li>)}</ul>
        </>
      )}
    </div>
  );
}
