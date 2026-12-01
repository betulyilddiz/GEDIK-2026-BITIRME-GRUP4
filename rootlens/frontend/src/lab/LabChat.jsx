import { useContext, useEffect, useRef, useState } from "react";
import { request } from "../api";
import { answerFor, windowState } from "../lib/derive";
import { number, percent } from "../lib/format";
import { methods, serviceName } from "../lib/labels";
import { AssistantText } from "../pages/Assistant";
import { StudyContext } from "../state/StudyContext";
import { Banner, Button, Chip, PageHead } from "../ui";
import Icon from "../ui/Icon";

const suggestions = [["Normal ve tuhaf servisler hangileri?", "conditions"], ["İlk aday neden bu servis?", "root"], ["Yapay zekâ ne yapıyor?", "model"]];

/** Answers built from the analysis itself, used when no AI key is configured or the AI call fails. */
function localAnswer(topic, run, model, windowStart) {
  if (!run) return "Bir deney çalıştırınca etkilenen servisleri, ilk kök neden adayını ve dayanağını burada anlatırım.";
  const answer = answerFor(run, model, windowStart);
  const lead = answer.lead;
  const minute = (run.result.windows || []).filter((w) => w.window_start === answer.bucket?.window_start);
  const strange = minute.filter((w) => windowState(w, model).state === "anomaly").map((w) => serviceName(w.service));
  if (topic === "conditions") {
    const normal = new Set(), abnormal = new Set();
    for (const w of run.result.windows) { const s = w.scores[model]; if (s != null) (s > 1 ? abnormal : normal).add(serviceName(w.service)); }
    return `Normal görülen servisler: ${[...normal].join(", ") || "yok"}.\n\nTuhaflık görülen servisler: ${[...abnormal].join(", ") || "yok"}.\n\nAynı servis farklı dakikalarda iki listede de olabilir.`;
  }
  if (topic === "model") {
    const trained = Object.entries(run.result.model?.services || {});
    return `Tuhaflığı yapay zekâ modelleri bulur: önce normal dakikalardaki davranışı öğrenir, sonra yeni dakikaların bundan sapıp sapmadığına bakar. Kaynak sıralaması ayrı bir adımdır.\n\n${trained.length ? `Bu deneyde ${trained.map(([s, d]) => `${serviceName(s)} için ${d.training_windows} normal dakika`).join(", ")} kullanıldı.` : "Eğitilen servisler analiz tamamlanınca görünür."}`;
  }
  if (topic === "metrics") {
    const r = run.result.evaluation?.methods?.[model];
    return r ? `${methods[model]}: denge puanı (F1) ${percent(r.f1)}, doğru servisi ilk sırada gösterme ${percent(r.top1)}, yanlış alarm ${percent(r.false_alarm_rate)}.` : "Bu model için ortak etiketli sonuç yok.";
  }
  if (!lead) return "Bu dakikada tuhaflık eşiğini aşan bir servis bulunmadı.";
  if (answer.tied) return `Bu dakikada ${strange.join(" ve ")} tuhaf görüldü. İlk sıradaki adayların puanı eşit, tek bir kaynak öne çıkmadı.`;
  const edges = (answer.bucket.edges || []).filter((e) => e.callee === lead.service && lead.caller_services?.includes(e.caller));
  return `Bu dakikada ${strange.join(" ve ") || "bazı servisler"} tuhaf görüldü. İlk kaynak adayı **${serviceName(lead.service)}** (sapma ${number(lead.score)}, sıralama ${number(lead.rank_score)}).${edges.length ? `\n\nÇağrı izlerinde ${edges.map((e) => `${serviceName(e.caller)} → ${serviceName(e.callee)} (${e.traces} iz)`).join(", ")} görüldü; sıralama bu ilişkiyi de dikkate aldı.` : ""}`;
}

function topicOf(question) {
  const text = question.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("ı", "i");
  if (/normal.*(anormal|anomali|tuhaf)|durumlar/.test(text)) return "conditions";
  if (/yapay|model|svm|egitim|ogren/.test(text)) return "model";
  if (/f1|top[ -]?[13]|basari|precision|performans|karsilastir/.test(text)) return "metrics";
  return "root";
}

export default function LabChat({ go }) {
  const { resultRun: run, model, windowStart, assistant } = useContext(StudyContext);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const bottom = useRef(null);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [messages.length, pending]);

  async function ask(question, topic) {
    const clean = question.trim();
    if (!clean || pending) return;
    setDraft("");
    const local = localAnswer(topic || topicOf(clean), run, model, windowStart);
    if (!assistant?.configured) { setMessages((m) => [...m, { q: clean, a: local, source: "Yerel açıklama" }]); return; }
    setPending(true);
    try {
      const body = await request("/assistant/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: clean, analysis: run?.lab?.parameters, window_start: answerFor(run, model, windowStart).bucket?.window_start, method: model,
          history: messages.slice(-2).flatMap((m) => [{ role: "user", content: m.q }, { role: "assistant", content: m.a.slice(0, 1200) }]),
        }),
      });
      setMessages((m) => [...m, { q: clean, a: body.text, source: `${assistant.provider || "AI"} · ${body.model}${body.requested_model ? ` (${body.requested_model} yanıt vermediği için)` : ""}` }]);
    } catch (e) {
      setMessages((m) => [...m, { q: clean, a: local, source: "Yerel açıklama", notice: e.message }]);
    } finally { setPending(false); }
  }

  return (
    <>
      <PageHead title="Asistana sor" text="Sonuçları sade dille anlatır." />
      <section className="chat card enter">
        <header className="chat__bar">
          <Chip tone="accent" icon="target">{run ? `${methods[model]} · son deney` : "Henüz deney yok"}</Chip>
          <span className="grow" />
          <Chip tone={assistant?.configured ? "good" : "none"} icon="sparkle">{assistant?.configured ? assistant.provider : "Yerel açıklama"}</Chip>
        </header>
        <div className="chat__thread" aria-live="polite">
          {!messages.length && (
            <div className="chat__welcome">
              <span className="empty__icon"><Icon name="sparkle" size={30} /></span>
              <h2>Neyi merak ediyorsun?</h2>
              {!run && <Button iconRight="arrow-right" onClick={() => go("")}>Deney ekranını aç</Button>}
              <div className="chat__prompts">{suggestions.map(([q, t]) => <button type="button" key={t} className="pick" disabled={pending} onClick={() => ask(q, t)}>{q}</button>)}</div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className="stack-sm">
              <article className="bubble bubble--user"><span className="bubble__who">Sen</span><p>{m.q}</p></article>
              <article className="bubble bubble--assistant">
                <span className="bubble__who">RootLens</span>
                {m.notice && <Banner tone="mid">{m.notice}</Banner>}
                <AssistantText text={m.a} />
                <small className="bubble__meta">{m.source}</small>
              </article>
            </div>
          ))}
          {pending && <div className="bubble bubble--assistant typing" role="status" aria-label="Yanıt hazırlanıyor"><span /><span /><span /></div>}
          <div ref={bottom} />
        </div>
        <form className="chat__composer" onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
          <label className="visually-hidden" htmlFor="lab-question">Soru</label>
          <textarea id="lab-question" rows={1} maxLength={500} value={draft} placeholder="RootLens'e bir soru sor" onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(draft); } }} />
          <Button type="submit" variant="primary" icon="send" disabled={!draft.trim() || pending}>Gönder</Button>
        </form>
        <p className="faint">{assistant?.configured ? `Sorun, son mesajlar ve özet ölçümler yanıt için ${assistant.provider} servisine gönderilir.` : "AI bağlantısı için sunucuda GEMINI_API_KEY veya OPENAI_API_KEY gerekir; o zamana kadar yerel açıklama verilir."}</p>
      </section>
    </>
  );
}
