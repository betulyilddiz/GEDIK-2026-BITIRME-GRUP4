import { useState } from "react";
import { Investigation } from "./Investigation";

const methods = [
  ["OneClassSVM", "One-Class SVM"],
  ["Fused", "Birleşik"],
  ["Prometheus", "Metrik"],
  ["OpenSearch", "Log"],
  ["Jaeger", "Trace"],
];
const sources = methods.filter(([key]) => ["Prometheus", "OpenSearch", "Jaeger"].includes(key));
const livePhases = {
  starting: "Servisler hazırlanıyor",
  normal: "Normal trafik toplanıyor",
  control: "Normal kontrol penceresi ölçülüyor",
  fault: "Kontrollü arıza uygulanıyor",
  done: "Canlı deney tamamlandı",
};
const fields = [
  ["normal_start", "Normal başlangıç"],
  ["normal_end", "Normal bitiş"],
  ["target_start", "Test başlangıcı"],
  ["target_end", "Test bitişi"],
];
const percent = (value) => value == null ? "—" : new Intl.NumberFormat("tr-TR", {
  style: "percent", maximumFractionDigits: 1,
}).format(value);
const decimal = (value) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(value);
const time = (value) => new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit", minute: "2-digit", second: "2-digit",
}).format(new Date(value));
const localInput = (value) => {
  const date = new Date(value);
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
};

async function request(api, path, options) {
  let response;
  try {
    response = await fetch(api + path, options);
  } catch {
    throw new Error("RootLens sunucusuna ulaşılamadı. Terminal penceresinin açık olduğunu kontrol edin.");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof body.detail === "string" ? body.detail : "İstek tamamlanamadı. Alanları kontrol edin.");
  }
  return body;
}

export default function AnalysisPanel({ api, preview, lab, view, onView }) {
  const [times, setTimes] = useState({});
  const [bucketSize, setBucketSize] = useState(60);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState(null);
  const [method, setMethod] = useState(lab ? "OneClassSVM" : "Fused");
  const [selected, setSelected] = useState("");
  const [scenario, setScenario] = useState("down");
  const [faultService, setFaultService] = useState("payment");
  const [progress, setProgress] = useState("");
  const [technicalOpen, setTechnicalOpen] = useState(false);

  async function analyze(parameters, experiment = null) {
    const output = await request(api, "/analysis/run?" + new URLSearchParams(parameters));
    const strongestEvent = [...output.time_buckets].reverse().reduce((best, item) =>
      (item.rankings[method]?.[0]?.rank_score ?? -Infinity) >
      (best?.rankings[method]?.[0]?.rank_score ?? -Infinity) ? item : best,
    output.time_buckets[0]);
    setSelected(strongestEvent?.window_start || "");
    setResult({ ...output, parameters, experiment });
  }

  async function run(task) {
    setBusy(true);
    setNotice("");
    try {
      await task();
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    setResult(null);
    run(() => analyze({
      ...Object.fromEntries(fields.map(([key]) => [key, new Date(times[key]).toISOString()])),
      bucket_seconds: bucketSize,
    }));
  }

  function loadExample() {
    run(async () => {
      const preset = await request(api, "/analysis/preset");
      setTimes(Object.fromEntries(fields.map(([key]) => [key, localInput(preset[key])])));
      setBucketSize(preset.bucket_seconds);
      await analyze(preset);
    });
  }

  function startLive() {
    setResult(null);
    run(async () => {
      setProgress(livePhases.starting);
      try {
        await request(api, "/lab/experiment", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scenario, service: faultService }),
        });
        let failures = 0;
        while (true) {
          let status;
          try {
            status = await request(api, "/lab/experiment");
            failures = 0;
          } catch (error) {
            // A single dropped poll must not abandon an experiment that keeps running on the server.
            if (++failures >= 10) throw error;
            await new Promise((resolve) => setTimeout(resolve, 1000));
            continue;
          }
          if (status.phase === "failed") throw new Error(status.message);
          if (status.phase === "idle") throw new Error("Sunucu yeniden başladığı için deney sonlandı. Deneyi yeniden başlatın.");
          if (status.phase === "done") {
            await analyze(status.parameters, status);
            setNotice(`${status.normal_requests} normal eğitim, ${status.control_requests} kontrol ve ${status.fault_requests} arızalı HTTP isteği ölçüldü.`);
            break;
          }
          const remaining = status.ends_at ? Math.max(0, Math.ceil((new Date(status.ends_at) - Date.now()) / 1000)) : null;
          setProgress((livePhases[status.phase] || "Deney sürüyor") + (remaining == null ? "" : ` · ${remaining} sn`));
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      } finally {
        setProgress("");
      }
    });
  }

  function collect() {
    run(async () => {
      const snapshot = await request(api, "/week5/collect", { method: "POST" });
      const counts = snapshot.samples.reduce((counts, sample) => {
        counts[sample.source] = (counts[sample.source] || 0) + 1;
        return counts;
      }, {});
      setNotice(sources.map(([key, label]) => label + " " + (counts[key] || 0)).join(" · ")
        + (snapshot.issues.length ? " · Bazı kaynaklarda toplama eksik." : " · Örnekler kaydedildi."));
    });
  }

  const bucket = result?.time_buckets.find((item) => item.window_start === selected);
  const windows = result?.windows.filter((item) => item.window_start === selected) || [];
  const methodLabel = methods.find(([key]) => key === method)[1];

  function label(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(async () => {
      await request(api, "/week6/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          start_at: bucket.window_start, end_at: bucket.window_end,
          service: form.get("service"), label: form.get("label"),
          root_cause_service: form.get("root") || null, scenario: form.get("scenario"),
        }),
      });
      setNotice("Etiket kaydedildi. Karşılaştırmayı güncellemek için analizi tekrar çalıştırın.");
    });
  }

  return (
    <div className="analysis-stack investigation-workspace">
      <div className="investigation-chat-view" hidden={view !== "chat"}>
        <Investigation api={api} result={result} bucket={bucket} windows={windows} method={method}
          methodLabel={methodLabel} onView={onView} active={view === "chat"} />
      </div>
      <section className="investigation-subview" hidden={view !== "experiment"}>
        <header className="investigation-view-heading">
          <h2>{lab ? "Servis arızası deneyi" : "Yeni deney"}</h2>
          <p>{lab ? "Arızayı uygulayacağın servisi seç ve diğer servislerin nasıl etkilendiğini ölç. Deney yaklaşık 90–100 saniye sürer." : "Önce normal davranışı ölç, sonra bir arıza olduğunda nelerin değiştiğini incele."}</p>
        </header>
        {lab && <ol className="experiment-steps" aria-label="Canlı deneyin adımları">
          <li><strong>Normal çalışmayı ölç</strong><span>Sipariş ve ödeme servislerine normal istekler gönderilir.</span></li>
          <li><strong>Servis arızası oluştur</strong><span>Seçtiğin serviste hata veya gecikme uygulanır.</span></li>
          <li><strong>Sonucu incele</strong><span>RootLens, hangi servislerin etkilendiğini ve ilk adayı gösterir.</span></li>
        </ol>}
        <div className="investigation-launch analysis-setup">
          <p className="eyebrow">DENEY KURULUMU</p>
          <h3>{lab ? "Kontrollü hata senaryosu" : "Normal çalışma ve test aralığı"}</h3>
          <p className="muted-copy">{lab
            ? "Hata senaryosunda seçilen servis HTTP 503 döndürür. Gecikme senaryosunda yanıtı 3 saniye bekletir."
            : preview ? "Prova için hazırlanmış örnek telemetri."
              : "One-Class SVM için servis başına en az altı tam normal pencere seçin."}</p>
          {lab ? (
            <div className="analysis-controls">
              <label className="analysis-select">
                Arıza uygulanacak servis
                <select value={faultService} onChange={(event) => setFaultService(event.target.value)} disabled={busy}>
                  <option value="payment">Ödeme servisi</option>
                  <option value="order">Sipariş servisi</option>
                </select>
              </label>
              <label className="analysis-select">
                Arıza senaryosu
                <select value={scenario} onChange={(event) => setScenario(event.target.value)} disabled={busy}>
                  <option value="down">Servis hatası (HTTP 503)</option>
                  <option value="slow">Yanıt gecikmesi (3 saniye)</option>
                </select>
              </label>
              <button className="primary-button" onClick={startLive} disabled={busy}>
                {busy ? "Deney sürüyor…" : "Canlı deneyi başlat"}
              </button>
            </div>
          ) : preview ? (
            <button className="refresh-button" onClick={loadExample} disabled={busy}>Örnek ödeme deneyini aç</button>
          ) : (
            <button className="refresh-button" onClick={collect} disabled={busy}>Telemetriyi kaydet</button>
          )}
          {!lab && <form onSubmit={submit}>
            <div className="form-grid">
              {fields.map(([key, name]) => (
                <label key={key}>
                  {name}
                  <input type="datetime-local" step="1" required value={times[key] || ""}
                    onChange={(event) => setTimes({ ...times, [key]: event.target.value })} />
                </label>
              ))}
              <label>
                Pencere uzunluğu (saniye)
                <input type="number" min="10" max="3600" required value={bucketSize}
                  onChange={(event) => setBucketSize(event.target.value)} />
              </label>
            </div>
            <button className="primary-button" disabled={busy}>
              {busy ? "İşleniyor…" : "Analizi çalıştır"}
            </button>
          </form>}
          {progress && <p className="analysis-status" role="status">{progress}</p>}
          {notice && <p className="analysis-status" role="status">{notice}</p>}
          {result && <button type="button" className="investigation-result-button" onClick={() => onView("results")}>Sonuçları gör →</button>}
        </div>
      </section>

      <section className="investigation-subview investigation-results-view" hidden={view !== "results"}>
        <header className="investigation-view-heading">
          <h2>Bu deneyde ne oldu?</h2>
          <p>Kök neden adayını, çağrı kanıtını ve servislerin ne zaman etkilendiğini incele.</p>
        </header>
        {result ? <>
          <div className="results-toolbar">
            <label className="analysis-select">Analiz yöntemi
              <select value={method} onChange={(event) => setMethod(event.target.value)}>
                {methods.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select>
            </label>
            {result.experiment?.detection_seconds && <div className="results-detection">
              <span>İlk doğru anomali tespiti</span>
              <strong>{result.experiment.detection_seconds[method] == null
                ? "Tespit yok" : `${decimal(result.experiment.detection_seconds[method])} sn`}</strong>
              <small>Arıza etkinleştirildikten sonra · {result.bucket_seconds} sn pencere</small>
            </div>}
          </div>
          <ServiceStatuses result={result} bucket={bucket} windows={windows} method={method} methodLabel={methodLabel}
            onSelect={setSelected} onExplain={() => onView("chat")} />
          <details className="investigation-technical" open={technicalOpen}
            onToggle={(event) => setTechnicalOpen(event.currentTarget.open)}>
            <summary><strong>Teknik sonuçlar</strong><span>Model eğitimi, anomali skorları, çağrı izleri ve yöntem karşılaştırması</span></summary>
            <div className="analysis-kpis" aria-live="polite">
              <Kpi label="Normal referans" value={result.reference_windows} detail="Servis penceresi" />
              <Kpi label="Test aralığı" value={result.windows.length} detail="Gözlenen servis penceresi" />
              <Kpi label="Ortak değerlendirme" value={result.evaluation.common_windows} detail="Tablodaki tüm yöntemlerde ölçülebilen etiketli pencereler" />
            </div>
            <section className="content-panel">
              <p className="eyebrow">MAKİNE ÖĞRENMESİ</p>
              <h2>One-Class SVM · RBF</h2>
              <p className="muted-copy">Model, önceki normal pencerelerdeki servis davranışını öğrenir. Anomali etiketleri yalnızca sonuçları değerlendirmek için kullanılır.</p>
              {Object.keys(result.model.services).length ? (
                <ul className="analysis-model">
                  {Object.entries(result.model.services).map(([service, model]) => (
                    <li key={service}>
                      <strong>{service}</strong> · {model.training_windows} normal pencere · {model.features.length} özellik
                    </li>
                  ))}
                </ul>
              ) : <p className="muted-copy">Eğitim için servis başına en az {result.model.minimum_reference_windows} normal pencere ve en az iki telemetri türü gerekir.</p>}
            </section>
            {bucket ? (
              <section className="content-panel">
                <p className="eyebrow">02 / ANOMALİ VE KÖK NEDEN</p>
                <h2>Servislerin anomali skorları</h2>
                <div className="analysis-controls">
                  <label className="analysis-select">
                    Zaman penceresi
                    <select value={selected} onChange={(event) => setSelected(event.target.value)}>
                      {result.time_buckets.map((item) => (
                        <option key={item.window_start} value={item.window_start}>
                          {time(item.window_start)} – {time(item.window_end)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="analysis-detail">
                  <div>
                    <p className="muted-copy">1 üzeri anomali. Skor üretilemeyen servislerde eksik veri veya referans var.</p>
                    {method === "OneClassSVM" && <p className="muted-copy">Alt satırlar ölçülen sinyalleri ve istatistiksel eşiklerini gösterir. Model skoru ayrı hesaplanır.</p>}
                    {windows.map((window) => (
                      <Score key={window.service} window={window} method={method} lab={lab} />
                    ))}
                  </div>
                  <div className="analysis-ranking">
                    <h3>Gözlenen servis çağrıları</h3>
                    {bucket.edges.length ? (
                      <ul>{bucket.edges.map((edge) => (
                        <li key={edge.caller + "/" + edge.callee}>
                          <span>{edge.caller} → {edge.callee}</span><span>{edge.traces} trace</span>
                        </li>
                      ))}</ul>
                    ) : <p className="muted-copy">Bu pencerede servisler arası trace bağı bulunamadı.</p>}
                  </div>
                </div>
                {!preview && !lab && (
                  <details className="analysis-labels">
                    <summary>Seçili pencereye deney etiketi ekle</summary>
                    <form onSubmit={label} key={selected} className="form-grid">
                      <label>Servis<select name="service" required>{windows.map(({service}) => <option key={service}>{service}</option>)}</select></label>
                      <label>Beklenen durum<select name="label"><option value="normal">Normal</option><option value="anomaly">Anomali</option></select></label>
                      <label>Senaryo adı<input name="scenario" placeholder="payment_failure" required /></label>
                      <label>Beklenen kök neden<input name="root" placeholder="Anomali varsa ör. payment" /></label>
                      <button className="primary-button" disabled={busy}>Etiketi kaydet</button>
                    </form>
                  </details>
                )}
              </section>
            ) : <p className="notice">Test aralığında tam ve veri içeren pencere bulunamadı.</p>}
            <Comparison evaluation={result.evaluation} detection={result.experiment?.detection_seconds} />
          </details>
        </> : <div className="investigation-launch">
          <h3>{busy ? "Deney sürüyor" : "Henüz deney sonucu yok"}</h3>
          <p>{busy ? "Ölçüm tamamlandığında normal ve anormal durumlar burada listelenir." : "Bir deney çalıştırdıktan sonra servislerin durumunu burada görebilirsin."}</p>
          <button type="button" className="investigation-result-button" onClick={() => onView("experiment")}>Deney ekranını aç →</button>
        </div>}
      </section>

    </div>
  );
}

const serviceNames = {
  order: "Sipariş servisi", checkout: "Sipariş tamamlama servisi", payment: "Ödeme servisi",
  cart: "Sepet servisi", shipping: "Kargo servisi", "product-catalog": "Ürün kataloğu",
};

function signalValue(signal, value) {
  if (signal.includes("oranı") && value >= 0 && value <= 1) return percent(value);
  if (signal.includes("süresi")) return decimal(value) + " ms";
  if (signal.includes("hızı")) return decimal(value) + "/sn";
  return decimal(value);
}

function ServiceStatuses({ result, bucket, windows, method, methodLabel, onSelect, onExplain }) {
  const [expanded, setExpanded] = useState({});
  const groups = [
    { key: "normal", label: "Normal", note: "Seçili yöntem bu aralıkları normal olarak değerlendirdi.", rows: [] },
    { key: "abnormal", label: "Anormal (anomali)", note: "Seçili yöntem bu aralıklarda normalden sapma buldu.", rows: [] },
    { key: "missing", label: "Veri yetersiz", note: "Bu aralıklar için bir durum belirlenemedi.", rows: [] },
  ];
  for (const window of result.windows) {
    const score = window.scores[method];
    groups[score == null ? 2 : score > 1 ? 1 : 0].rows.push(window);
  }
  const ranking = bucket?.rankings[method] || [];
  const lead = ranking[0];
  const tied = lead && ranking[1]?.rank_score === lead.rank_score;
  const inbound = lead?.downstream_trace_count ? bucket.edges.find((edge) =>
    edge.callee === lead.service && lead.caller_services?.includes(edge.caller)
  ) : null;
  const candidateName = lead && (serviceNames[lead.service] ? `${serviceNames[lead.service]} (${lead.service})` : lead.service);
  const confirmed = bucket?.expected_root && !tied && lead?.service === bucket.expected_root;
  const affected = new Set(groups[1].rows.map((item) => item.service));

  return (
    <div className="investigation-statuses">
      <article className="experiment-finding">
        <div className="experiment-finding-summary">
          <p className="eyebrow">İLK KÖK NEDEN ADAYI</p>
          <h3>{lead ? (tied ? "Adayların puanı eşit" : candidateName) : "Aday belirlenmedi"}</h3>
          {confirmed && <span className="experiment-confirmed">✓ Deney etiketiyle eşleşti</span>}
          {bucket?.expected_root && !confirmed && <p>Deneyde arıza {serviceNames[bucket.expected_root] || bucket.expected_root} üzerinde oluşturuldu.</p>}
          <p className="experiment-finding-method">{methodLabel}{bucket && ` · ${time(bucket.window_start)}–${time(bucket.window_end)}`}</p>
        </div>
        <div className="experiment-evidence">
          <h4>Bu sonuca nasıl ulaştık?</h4>
          {inbound && !tied ? <>
            <p className="experiment-trace"><code>{inbound.caller}</code><span aria-label="çağırdı">→</span><code>{inbound.callee}</code></p>
            <p>İki serviste de sapma görüldü. {inbound.traces} çağrı izi, {inbound.caller} servisinin {inbound.callee} servisini çağırdığını gösterdi. Sıralama bu ilişkiyi anomali skorlarıyla birlikte değerlendirdi.</p>
          </> : <p>{lead ? (tied ? "Bu aralıktaki kanıt tek bir servisi öne çıkarmadı." : "Seçilen yöntem, bu adayı ölçüm skorlarına göre sıraladı.")
            : "Bu aralıkta sıralamaya girecek bir anomali tespit edilmedi veya değerlendirme için yeterli veri yoktu."}</p>}
          <button type="button" className="investigation-inline-link" onClick={onExplain}>Asistana sor <span aria-hidden="true">↗</span></button>
        </div>
      </article>
      <CandidateRanking ranking={ranking} services={result.services} windows={windows} method={method} />
      <section className="experiment-timeline">
        <header>
          <div><h3>Servisler ne zaman etkilendi?</h3>
            <p>Bir zaman aralığı seçerek o aralığın kök neden adayını incele.</p></div>
          <span>{affected.size} serviste anomali görüldü</span>
        </header>
        <ServiceTimeline result={result} bucket={bucket} method={method} onSelect={onSelect} />
      </section>
      <details className="investigation-technical experiment-window-details">
        <summary><strong>Servis aralığı ayrıntıları</strong><span>Normal ve anormal ölçümler, deney etiketleri ve yanlış alarmlar</span></summary>
        {groups.filter((group) => group.key !== "missing" || group.rows.length).map((group) => (
          <section className={"investigation-status-list " + group.key} key={group.key}>
            <header><h3>{group.label}</h3><span>{group.rows.length} servis aralığı</span></header>
            <p>{group.note}</p>
            {group.rows.length ? <ul>
              {group.rows.slice(0, expanded[group.key] ? undefined : 6).map((item) => {
                const evidence = Object.entries(item.evidence)
                  .filter(([source, entry]) => entry.score > 1 && (source === method || method === "OneClassSVM" || method === "Fused"))
                  .map(([, entry]) => entry)
                  .sort((first, second) => second.score - first.score)[0];
                const noHttpErrors = item.features?.prometheus__request_error?.mean === 0;
                const reason = group.key === "abnormal" && evidence
                  ? `${evidence.signal} ${signalValue(evidence.signal, evidence.value)} oldu. İstatistiksel eşik ${signalValue(evidence.signal, evidence.threshold)}.`
                  : group.key === "abnormal" ? "Ölçümlerin birleşimi normal davranıştan saptı."
                    : group.key === "normal" ? (noHttpErrors ? "Ölçülen HTTP isteklerinde sunucu hatası görülmedi." : "Bu aralıkta anomali işaretlenmedi.")
                      : "Yeterli ölçüm veya normal referans yok.";
                const mismatch = group.key === "abnormal" && item.expected === "normal"
                  ? "Yanlış alarm · Bu aralık deneyde normaldi."
                  : group.key === "normal" && item.expected === "anomaly"
                    ? "Kaçırılan anomali · Bu aralık deneyde arızalıydı." : null;
                return <li key={item.service + item.window_start}>
                  <div><strong>{serviceNames[item.service] || item.service}</strong>{serviceNames[item.service] && <code>{item.service}</code>}</div>
                  <span>{reason}{mismatch && <small className="investigation-status-mismatch">{mismatch}</small>}</span>
                  <time dateTime={item.window_start}>{time(item.window_start)} – {time(item.window_end)}</time>
                </li>;
              })}
            </ul> : <p className="investigation-status-empty">Bu grupta sonuç yok.</p>}
            {group.rows.length > 6 && <button type="button" className="investigation-inline-link"
              onClick={() => setExpanded({ ...expanded, [group.key]: !expanded[group.key] })}>
              {expanded[group.key] ? "Daha az göster" : `Diğer ${group.rows.length - 6} aralığı göster`}
            </button>}
          </section>
        ))}
      </details>
    </div>
  );
}

function CandidateRanking({ ranking, services, windows, method }) {
  const candidates = new Set(ranking.map((item) => item.service));
  const byService = new Map(windows.map((item) => [item.service, item]));
  const others = services.filter((service) => !candidates.has(service));
  let place = 0;
  return <section className="candidate-panel" aria-labelledby="candidate-title">
    <header>
      <div><h3 id="candidate-title">Olası kök neden servisleri</h3>
        <p>Seçili zaman aralığı · Sıralama puanı göreli önceliği gösterir.</p></div>
      <span className="candidate-count">{ranking.length} aday</span>
    </header>
    {ranking.length ? <ol className="candidate-list">
      {ranking.map((item, index) => {
        if (item.rank_score !== ranking[index - 1]?.rank_score) place = index + 1;
        const evidence = [
          `Anomali puanı ${decimal(item.score)}`,
          item.downstream_trace_count ? `${item.downstream_trace_count} destekleyen çağrı izi` : null,
          item.upstream_trace_count ? `${item.upstream_trace_count} şüpheli alt servis çağrısı` : null,
        ].filter(Boolean);
        return <li key={item.service}>
          <span className={"candidate-place" + (place === 1 ? " first" : "")} aria-label={`${place}. sıra`}>{String(place).padStart(2, "0")}</span>
          <div className="candidate-service"><strong>{serviceNames[item.service] || item.service}</strong>
            {serviceNames[item.service] && <code>{item.service}</code>}
            <small>{evidence.join(" · ")}</small>
          </div>
          <div className="candidate-value">
            <strong>{decimal(item.rank_score)}</strong>
            <div className="candidate-bar" aria-hidden="true"><span style={{ width: `${item.rank_score / ranking[0].rank_score * 100}%` }} /></div>
          </div>
        </li>;
      })}
    </ol> : <p className="candidate-empty">Bu aralıkta seçili yöntem kök neden adayı üretmedi.</p>}
    {others.length > 0 && <div className="candidate-others">
      <h4>Diğer servisler</h4>
      <ul>{others.map((service) => {
        const observation = byService.get(service);
        const score = observation?.scores[method];
        const normal = score != null && score <= 1;
        return <li key={service}><span>{serviceNames[service] || service}</span>
          <span className={`experiment-state ${normal ? "normal" : "missing"}`}>
            {normal ? "Normal" : observation ? "Veri yetersiz" : "Ölçüm yok"}
          </span>
        </li>;
      })}</ul>
    </div>}
  </section>;
}

function ServiceTimeline({ result, bucket, method, onSelect }) {
  const [showAll, setShowAll] = useState(false);
  const intervals = result.time_buckets;
  if (!intervals.length) return <p className="muted-copy">Gösterilecek bir test aralığı yok.</p>;
  const selected = intervals.findIndex((item) => item.window_start === bucket?.window_start);
  const start = Math.max(0, Math.min(selected - 2, intervals.length - 6));
  const visible = intervals.slice(start, start + 6);
  const byService = new Map();
  const visibleStarts = new Set(visible.map((item) => item.window_start));
  for (const item of result.windows) {
    if (!visibleStarts.has(item.window_start)) continue;
    if (!byService.has(item.service)) byService.set(item.service, new Map());
    byService.get(item.service).set(item.window_start, item);
  }
  const services = [...byService.keys()];

  return <>
    <div className="experiment-timeline-scroll" role="region" aria-label="Servislerin zaman çizelgesi" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Servis</th>{visible.map((item) => (
          <th scope="col" key={item.window_start}>
            <button type="button" aria-pressed={item.window_start === bucket?.window_start}
              onClick={() => onSelect(item.window_start)}>
              <time dateTime={item.window_start}>{time(item.window_start)}</time>
              <span>– {time(item.window_end)}</span>
            </button>
          </th>
        ))}</tr></thead>
        <tbody>{services.slice(0, showAll ? undefined : 8).map((service) => (
          <tr key={service}><th scope="row">{serviceNames[service] || service}</th>
            {visible.map((item) => {
              const observation = byService.get(service).get(item.window_start);
              const score = observation?.scores[method];
              const state = score == null ? "missing" : score > 1 ? "abnormal" : "normal";
              const mismatch = state === "abnormal" && observation?.expected === "normal" ? "Yanlış alarm"
                : state === "normal" && observation?.expected === "anomaly" ? "Kaçırılan anomali" : "";
              return <td key={item.window_start} className={item.window_start === bucket?.window_start ? "selected" : ""}>
                <span className={"experiment-state " + state}>
                  {state === "normal" ? "Normal" : state === "abnormal" ? "Anormal" : observation ? "Veri yetersiz" : "Ölçüm yok"}
                </span>
                {mismatch && <small>{mismatch}</small>}
              </td>;
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
    {services.length > 8 && <button type="button" className="investigation-inline-link"
      onClick={() => setShowAll(!showAll)}>{showAll ? "Daha az servis göster" : `Diğer ${services.length - 8} servisi göster`}</button>}
    {intervals.length > 6 && <p className="experiment-timeline-note">Diğer zaman aralıklarını Teknik sonuçlar bölümünden seçebilirsin.</p>}
  </>;
}

function Kpi({ label, value, detail }) {
  return <article className="analysis-kpi"><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function Score({ window, method, lab }) {
  const score = window.scores[method];
  return (
    <div className="analysis-score">
      <div><strong>{window.service}</strong><span>{score == null ? "Veri yetersiz" : decimal(score)}</span></div>
      {score != null && (
        <div className="analysis-bar" aria-hidden="true">
          <span className={score > 1 ? "alert" : ""} style={{ width: (score / 4 * 100) + "%" }} />
        </div>
      )}
      <small>{Object.entries(window.evidence)
        .filter(([source]) => ["Fused", "OneClassSVM"].includes(method) || source === method)
        .map(([source, item]) => (lab ? sources.find(([key]) => key === source)?.[1] : source)
          + " · " + item.signal + " " + decimal(item.value) + " / eşik " + decimal(item.threshold))
        .join("  |  ")}</small>
    </div>
  );
}

function Comparison({ evaluation, detection }) {
  return (
    <section className="content-panel">
      <p className="eyebrow">03 / YÖNTEM KARŞILAŞTIRMASI</p>
      <h2>Ortak test pencerelerinde performans</h2>
      <p className="muted-copy">
        {evaluation.common_windows} / {evaluation.labeled_windows} etiketli servis penceresi ve
        {" "}{evaluation.common_root_windows} / {evaluation.labeled_root_windows} etiketli kök neden penceresi
        tabloda yer alan tüm yöntemlerde değerlendirilebildi. Çizgi, ölçüt için yeterli veri bulunmadığını gösterir.
      </p>
      <div className="analysis-table-scroll">
        <table className="analysis-table">
          <thead><tr><th>Yöntem</th><th>Kapsanan</th><th>Precision</th><th>Recall</th><th>F1</th><th>Yanlış alarm</th><th>Top-1</th><th>Top-3</th>
            {detection && <th>İlk doğru tespit</th>}</tr></thead>
          <tbody>{methods.filter(([key]) => evaluation.methods[key]).map(([key, name]) => {
            const row = evaluation.methods[key];
            return <tr key={key}>
              <th scope="row">{name}</th><td>{row.available_labeled_windows}</td><td>{percent(row.precision)}</td>
              <td>{percent(row.recall)}</td><td>{percent(row.f1)}</td><td>{percent(row.false_alarm_rate)}</td>
              <td>{percent(row.top1)}</td><td>{percent(row.top3)}</td>
              {detection && <td>{detection[key] == null ? "Tespit yok" : `${decimal(detection[key])} sn`}</td>}
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>
  );
}
