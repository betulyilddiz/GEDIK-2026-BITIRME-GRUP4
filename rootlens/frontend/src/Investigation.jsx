import { useEffect, useRef, useState } from "react";
import "./investigation.css";

const suggestions = [
  ["Normal ve anormal durumlar hangileri?", "conditions"],
  ["İlk aday neden bu servis?", "root"],
  ["Yapay zekâ ne yapıyor?", "model"],
];

const formatScore = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format;
const formatPercent = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 1 }).format;

function summary(context) {
  const { result, bucket, windows, method } = context;
  if (!result) return ["Bir deney çalıştırınca etkilenen servisleri, ilk kök neden adayını ve buna dayanak olan verileri burada açıklayacağım."];
  if (!bucket) return ["Analiz tamamlandı. Seçilen test aralığında değerlendirilebilen tam bir servis penceresi bulunamadı."];
  const scored = windows.filter((item) => item.scores[method] != null);
  if (!scored.length) return ["Bu zaman penceresinde seçili yöntemin skor üretmesi için yeterli veri veya normal referans yok."];
  const affected = scored.filter((item) => item.scores[method] > 1).map((item) => item.service);
  const ranking = bucket.rankings[method] || [];
  const lead = ranking[0];
  if (!lead) return ["Bu zaman penceresinde seçili yöntem anomali eşiğini aşan bir servis bulmadı."];
  if (ranking[1]?.rank_score === lead.rank_score) {
    return [`Bu zaman penceresinde ${affected.join(" ve ")} için anomali işaretlendi. İlk sıradaki adayların puanı eşit.`];
  }
  return [
    `Bu zaman penceresinde ${affected.join(" ve ")} için anomali işaretlendi. İlk kök neden adayı ${lead.service}.`,
    lead.downstream_trace_count
      ? `Sıralama, anomali skorlarıyla birlikte ${lead.downstream_trace_count} çağrı izini dikkate aldı.`
      : "Bu aday seçili yöntemin skorlarına göre sıralandı.",
  ];
}

function answer(topic, context) {
  const { result, bucket, windows, method, methodLabel } = context;
  switch (topic) {
    case "goal":
      return ["RootLens, normalden sapan servisleri tespit eder ve ölçümlerle çağrı izlerini kullanarak olası kaynak servisleri sıralar."];
    case "conditions": {
      if (!result) return ["Normal ve anormal durumlar bir deney tamamlandıktan sonra listelenir. Sol menüden Canlı deney ekranını açabilirsin."];
      const normal = new Set(), abnormal = new Set();
      for (const item of result.windows) {
        const score = item.scores[method];
        if (score != null) (score > 1 ? abnormal : normal).add(item.service);
      }
      if (!normal.size && !abnormal.size) return ["Seçili yöntem bu deneyde bir servis durumu belirlemek için yeterli veri bulamadı."];
      return [
        `Normal görülen servisler: ${[...normal].join(", ") || "yok"}. Anomali görülen servisler: ${[...abnormal].join(", ") || "yok"}.`,
        "Aynı servis farklı zamanlarda iki listede de görünebilir. Deney sonuçları ekranında durumları zaman aralığına göre ayrı ayrı görebilirsin.",
      ];
    }
    case "model": {
      const trained = Object.entries(result?.model?.services || {});
      return [
        "Anomaliyi One-Class SVM tespit eder. Model, önceki normal zaman pencerelerindeki servis davranışını öğrenir ve sonraki ölçümlerin bu davranıştan sapıp sapmadığını değerlendirir. Kök neden sıralaması ayrı bir adımdır.",
        "AI bağlantısı (Gemini veya OpenAI) açık olduğunda asistan, RootLens’in hesapladığı sonuçları ve adayların dayanaklarını Türkçeyle açıklar. Modelin ölçümleri ve sıralama puanları RootLens’te hesaplanır.",
        trained.length
          ? `Bu deneyde eğitimde ${trained.map(([service, data]) => `${service} için ${data.training_windows} normal pencere`).join(", ")} kullanıldı.`
          : "Eğitilen servisler ve pencere sayıları analiz tamamlandığında görünür.",
      ];
    }
    case "root": {
      const lead = bucket?.rankings[method]?.[0];
      if (!lead) return summary(context);
      const ranking = bucket.rankings[method];
      if (ranking[1]?.rank_score === lead.rank_score) return summary(context);
      const edges = bucket.edges.filter((edge) => edge.callee === lead.service &&
        lead.caller_services?.includes(edge.caller));
      const usesTrace = ["OneClassSVM", "Fused", "Jaeger"].includes(method);
      return [
        `${methodLabel} yönteminde ${lead.service} ilk sırada. Anomali skoru ${formatScore(lead.score)}, sıralama skoru ${formatScore(lead.rank_score)}.`,
        usesTrace && lead.downstream_trace_count && edges.length
          ? `Çağrı izlerinde ${edges.map((edge) => `${edge.caller} → ${edge.callee} (${edge.traces} iz)`).join(", ")} görüldü. Bu yöntemde anomali görülen servisler arasındaki çağrı ilişkileri sıralamayı etkiler.`
          : "Bu pencerenin sonucu, seçili yöntemin kullandığı ölçümlere göre bir kök neden adayıdır.",
        ...(ranking.length > 1 ? [`Diğer adaylar ${ranking.slice(1).map((item) =>
          `${item.service} (${formatScore(item.rank_score)} puan)`).join(", ")}.`] : []),
      ];
    }
    case "evidence": {
      if (!bucket) return summary(context);
      const traces = bucket.edges.map((edge) => `${edge.caller} → ${edge.callee} (${edge.traces} iz)`);
      return [
        traces.length ? `Çağrı izlerinde ${traces.join(", ")} görüldü.` : "Bu zaman penceresinde servisler arası çağrı izi bulunmadı.",
        ...windows.filter((window) => window.scores[method] != null).map((window) =>
          `${window.service} için anomali skoru ${formatScore(window.scores[method])}. ${Object.values(window.evidence)
            .map((item) => `${item.signal} ${formatScore(item.value)} (istatistiksel eşik ${formatScore(item.threshold)})`).join(" · ")}`),
      ];
    }
    case "metrics": {
      const evaluation = result?.evaluation;
      const row = evaluation?.methods[method];
      return [
        "F1, anomali tespitinin performansını özetler. Top-1, doğru servisin kök neden listesinde kaç deney penceresinde ilk sıraya geldiğini gösterir.",
        row && evaluation.common_windows
          ? `Bu deneyde ${methodLabel} için F1 ${row.f1 == null ? "hesaplanamadı" : formatPercent(row.f1)} (${evaluation.common_windows} servis penceresi). Top-1 ${row.top1 == null ? "hesaplanamadı" : formatPercent(row.top1)} (${evaluation.common_root_windows} kök neden penceresi).`
          : "Bu yöntem için ortak etiketli test sonucu henüz yok.",
      ];
    }
    case "summary":
      return summary(context);
    default:
      return ["Modelin nasıl çalıştığını, kök neden adaylarını, çağrı izlerini veya yöntemlerin F1 ve Top-1 sonuçlarını sorabilirsin."];
  }
}

function questionTopic(question) {
  const text = question.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("ı", "i");
  if (/amac|hedef|neyi bul|neden yapi/.test(text)) return "goal";
  if (/normal.*(anormal|anomali)|durumlar/.test(text)) return "conditions";
  if (/hangi servis.*(anomali|etkilen)|ne oldu/.test(text)) return "summary";
  if (/yapay|model|svm|egitim|ogren/.test(text)) return "model";
  if (/f1|top[ -]?[13]|basari|precision|performans|karsilastir/.test(text)) return "metrics";
  if (/kok|aday|payment|odeme|siralam/.test(text)) return "root";
  if (/kanit|trace|cagri|metrik|log/.test(text)) return "evidence";
  if (/sonuc|ozet|anomali|ne oldu/.test(text)) return "summary";
  return null;
}

export function Investigation({ api, result, bucket, windows, method, methodLabel, onView, active }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [provider, setProvider] = useState(null);
  const [pending, setPending] = useState(false);
  const thread = useRef(null);
  const context = { result, bucket, windows, method, methodLabel };

  useEffect(() => {
    if (active && thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [active, messages, result]);

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    const load = () => fetch(api + "/assistant/status", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("status")))
      .then(setProvider)
      .catch(() => { if (!controller.signal.aborted) timer = setTimeout(load, 5000); });
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [api]);

  async function ask(question, topic) {
    const clean = question.trim();
    if (!clean || pending) return;
    setDraft("");
    const localReply = answer(topic || questionTopic(clean), context);
    if (!provider?.configured) {
      setMessages((current) => [...current, { question: clean, reply: localReply, source: "Yerel açıklama" }]);
      return;
    }

    const index = messages.length;
    setPending(true);
    setMessages((current) => [...current, { question: clean, reply: [], source: `${provider.provider || "AI"} yanıtlıyor…` }]);
    let next;
    try {
      const response = await fetch(api + "/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: clean,
          analysis: result?.parameters,
          window_start: bucket?.window_start,
          method,
          history: messages.slice(-2).flatMap((message) => [
            { role: "user", content: message.question },
            { role: "assistant", content: message.reply.join("\n").slice(0, 1200) },
          ]),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "AI yanıtı alınamadı.");
      next = { reply: body.text.split(/\n\s*\n/).filter(Boolean), source: `${provider.provider || "AI"} · ${body.model}${body.requested_model ? ` (${body.requested_model} yanıt vermediği için)` : ""}` };
    } catch (error) {
      next = { reply: localReply, source: "Yerel açıklama", notice: error.message };
    } finally {
      setMessages((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...next } : item));
      setPending(false);
    }
  }

  return (
    <section className="investigation-chat" aria-label="Analiz asistanı">
      <div className="investigation-thread" ref={thread} tabIndex={0} aria-label="Analiz konuşması">
        {!result && !messages.length ? (
          <div className="investigation-welcome">
            <span className="investigation-avatar" aria-hidden="true">✦</span>
            <h2>Bugün neyi inceleyelim?</h2>
            <p>RootLens’in nasıl çalıştığını veya bir deneyde hangi servislerin etkilendiğini sor.</p>
            <button type="button" onClick={() => onView("experiment")}>Deney ekranını aç <span aria-hidden="true">→</span></button>
          </div>
        ) : <div className="investigation-transcript" role="log" aria-label="Yanıtlar">
          {result && <div className="investigation-message">
            <span className="investigation-message-label">Son deney</span>
            {summary(context).map((line) => <p key={line}>{line}</p>)}
            <button type="button" className="investigation-inline-link" onClick={() => onView("results")}>Normal ve anormal durumları gör →</button>
          </div>}
          {messages.map((message, index) => (
            <div className="investigation-exchange" key={index}>
              <p className="investigation-question">{message.question}</p>
              <div className="investigation-message">
                <span className="investigation-message-label">{message.source}</span>
                {message.notice && <p className="investigation-assistant-notice">{message.notice}</p>}
                {message.reply.map((line, replyIndex) => <p key={replyIndex}>{line}</p>)}
              </div>
            </div>
          ))}
        </div>}
      </div>
      <div className="investigation-composer">
        <div className="investigation-composer-inner">
          <div className="investigation-suggestions" aria-label="Örnek sorular">
            {suggestions.map(([question, topic]) => <button type="button" key={topic} disabled={pending} onClick={() => ask(question, topic)}>{question}</button>)}
          </div>
          <form onSubmit={(event) => { event.preventDefault(); ask(draft); }}>
            <label className="investigation-visually-hidden" htmlFor="rootlens-question">Analiz hakkında soru yaz</label>
            <input id="rootlens-question" value={draft} maxLength={500} onChange={(event) => setDraft(event.target.value)} placeholder="RootLens’e bir soru sor" />
            <button type="submit" disabled={!draft.trim() || pending} aria-label="Soruyu gönder">↑</button>
          </form>
          <p className="investigation-composer-note">{provider?.configured
            ? `${provider.provider} · Sorun, son mesajlar ve özet ölçümler yanıt için ${provider.provider} servisine gönderilir.`
            : "Yerel açıklama · AI bağlantısı için sunucuda GEMINI_API_KEY veya OPENAI_API_KEY gerekir."}</p>
        </div>
      </div>
    </section>
  );
}
