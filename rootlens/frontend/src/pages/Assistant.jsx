import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { formatClock } from "../lib/format";
import { aiMethods, defaultModel, methods, runLabel } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, Chip, PageHead } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";
import { RunList } from "./parts";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const prompts = ["Bu deneyde ne oldu?", "İlk aday neden bu servis?", "Veri eksik mi?"];

function loadMessages(id) {
  try {
    const saved = JSON.parse(sessionStorage.getItem("rootlens-chat-" + id) || "[]");
    return Array.isArray(saved) ? saved.filter((m) => ["user", "assistant"].includes(m?.role) && typeof m.content === "string").slice(-20) : [];
  } catch { return []; }
}

export default function Assistant({ go }) {
  const { resultRun: run, resultId } = useStudy();
  return (
    <>
      <PageHead title="Asistana sor" text="RootLens sonuçlarını sade dille anlatır." />
      <Chat key={resultId || "general"} run={run} go={go} />
    </>
  );
}

function Chat({ run }) {
  const { model, windowStart, selectRun } = useStudy();
  const { openModal, closeModal } = useModal();
  const id = run?.id || "general";
  const [messages, setMessages] = useState(() => loadMessages(id));
  const [question, setQuestion] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [verified, setVerified] = useState(false);
  const [modelChoice, setModelChoice] = useState(() => { try { return localStorage.getItem("rootlens-explanation-model") || DEFAULT_MODEL; } catch { return DEFAULT_MODEL; } });
  const bottom = useRef(null);
  const method = aiMethods.includes(model) && run?.result?.evaluation?.methods?.[model] ? model : defaultModel;
  const minute = run?.result?.time_buckets?.some((b) => b.window_start === windowStart) ? windowStart : "";

  useEffect(() => { try { sessionStorage.setItem("rootlens-chat-" + id, JSON.stringify(messages.slice(-20))); } catch { /* ignore */ } }, [id, messages]);
  useEffect(() => {
    // Retry until the analyzer answers: it may still be starting when this screen opens.
    let disposed = false, timer;
    const load = () => api.assistantStatus().then((x) => { if (!disposed) setStatus(x); }).catch(() => { if (!disposed) timer = setTimeout(load, 5000); });
    load();
    return () => { disposed = true; clearTimeout(timer); };
  }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [messages.length, busy]);

  const requestedModel = status?.provider === "Gemini" ? modelChoice : undefined;
  async function ask(event, prompt = question) {
    event?.preventDefault();
    if (!prompt.trim() || busy || !status?.configured) return;
    setBusy(true); setError("");
    try {
      const result = await api.chat({
        question: prompt, model: requestedModel, study_id: run?.id, method, window_start: minute || undefined,
        history: messages.slice(-4).map(({ role, content }) => ({ role, content: content.slice(0, 1200) })),
      });
      setVerified(true);
      setMessages((old) => [...old, { role: "user", content: prompt }, { role: "assistant", content: result.text, model: result.model, requested: result.requested_model }]);
      setQuestion("");
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const settings = () => openModal({
    title: "AI bağlantısı", icon: "gear",
    content: <Settings status={status} modelChoice={modelChoice} onModel={(value) => {
      setModelChoice(value); setVerified(false);
      try { localStorage.setItem("rootlens-explanation-model", value); } catch { /* ignore */ }
    }} onVerified={setVerified} />,
  });

  return (
    <section className="chat card enter">
      <header className="chat__bar">
        <button type="button" className="chip accent chat__context" onClick={() => openModal({
          title: "Hangi deney hakkında konuşalım?", icon: "calendar",
          content: <RunList selected={run?.id} onPick={(pick) => closeModal(() => selectRun(pick))} />,
        })}>
          <Icon name="target" size={15} />
          {run ? runLabel(run, true) : "Deney seç"} · {methods[method]}{minute ? ` · ${formatClock(minute)}` : ""}
          <Icon name="chevron-right" size={14} />
        </button>
        <span className="grow" />
        <Chip tone={verified ? "good" : status?.configured ? "accent" : "none"} icon={verified ? "check" : "sparkle"}>
          {verified ? "Yanıt doğrulandı" : status?.configured ? `${status.provider} bağlı` : status ? "AI bağlı değil" : "Kontrol ediliyor"}
        </Chip>
        <button type="button" className="icon-btn" aria-label="AI bağlantısı ve model ayarları" onClick={settings}><Icon name="gear" /></button>
      </header>

      {status && !status.configured && (
        <Banner tone="mid">AI bağlantısı hazır değil. Ölçüm ve analiz AI olmadan da çalışır. Kurulum için paketteki <code>BASLA.md</code> dosyasına bak.</Banner>
      )}

      <div className="chat__thread" aria-live="polite" aria-label="Sohbet">
        {!messages.length && (
          <div className="chat__welcome">
            <span className="empty__icon"><Icon name="sparkle" size={30} /></span>
            <h2>Neyi merak ediyorsun?</h2>
            <p className="muted">{run ? runLabel(run) : "Önce bir deney seç."}</p>
            <div className="chat__prompts">
              {prompts.map((p) => <button type="button" key={p} className="pick" disabled={busy || !status?.configured} onClick={() => ask(null, p)}>{p}</button>)}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <article key={i} className={`bubble bubble--${m.role}`}>
            <span className="bubble__who">{m.role === "user" ? "Sen" : "RootLens"}</span>
            {m.role === "assistant" ? <AssistantText text={m.content} /> : <p>{m.content}</p>}
            {m.role === "assistant" && m.model && <small className="bubble__meta">{m.model}{m.requested ? ` (${m.requested} yanıt vermediği için)` : ""}</small>}
          </article>
        ))}
        {busy && <div className="bubble bubble--assistant typing" role="status" aria-label="Yanıt hazırlanıyor"><span /><span /><span /></div>}
        <div ref={bottom} />
      </div>

      {error && <Banner tone="bad">{error}</Banner>}
      <form className="chat__composer" onSubmit={ask}>
        <label className="visually-hidden" htmlFor="chat-question">Sorun</label>
        <textarea id="chat-question" rows={1} maxLength={500} value={question} placeholder="Bir soru yaz…"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(e); } }} />
        <Button type="submit" variant="primary" icon="send" disabled={busy || !question.trim() || !status?.configured} aria-label="Gönder">
          {busy ? "Bekleniyor…" : "Gönder"}
        </Button>
      </form>
      <p className="faint">{status?.configured ? `Sorun, son mesajlar ve özet ölçümler yanıt için ${status.provider} servisine gönderilir.` : "Ölçüm ve kök neden puanları AI olmadan da hesaplanır."}</p>
    </section>
  );
}

function Settings({ status, modelChoice, onModel, onVerified }) {
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState("");
  const [choice, setChoice] = useState(modelChoice);
  async function verify() {
    setVerifying(true); setResult("");
    try {
      const response = await api.chat({ purpose: "connection", model: status?.provider === "Gemini" ? choice : undefined, question: "Görevini tek kısa cümleyle açıkla." });
      onVerified(!!response.text); setResult(response.text ? "Bağlantı çalışıyor." : "Yanıt boş geldi.");
    } catch (e) { onVerified(false); setResult(e.message); } finally { setVerifying(false); }
  }
  return (
    <>
      <p className="muted">{status?.configured ? `${status.provider} · ${status.provider === "Gemini" ? choice : status.model}` : "AI bağlantısı yok. Ölçüm ve anomali analizi AI anahtarı olmadan da çalışır."}</p>
      {status?.provider === "Gemini" && (
        <label className="field">Açıklama modeli
          <select value={choice} disabled={verifying} onChange={(e) => { setChoice(e.target.value); onModel(e.target.value); }}>
            {[...new Set([DEFAULT_MODEL, status.model, choice])].filter(Boolean).map((name) => (
              <option key={name} value={name}>{name === DEFAULT_MODEL ? "Gemini 3.5 Flash-Lite · hızlı açıklama" : name}</option>
            ))}
          </select>
          <small className="faint">Yalnız AI açıklamasını değiştirir; ölçüm ve kök neden puanları aynı kalır.</small>
        </label>
      )}
      {result && <Banner tone={result === "Bağlantı çalışıyor." ? "good" : "bad"}>{result}</Banner>}
      <div className="modal__foot"><Button icon="refresh" disabled={verifying || !status?.configured} onClick={verify}>{verifying ? "AI yanıtı bekleniyor…" : "Bağlantıyı sına"}</Button></div>
    </>
  );
}

export function AssistantText({ text }) {
  const inline = (value) => value.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => (part.startsWith("**")
    ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part));
  return text.split(/\n\s*\n/).map((paragraph, i) => {
    const lines = paragraph.split("\n");
    return lines.every((line) => /^\s*[-*]\s+/.test(line))
      ? <ul key={i}>{lines.map((line, j) => <li key={j}>{inline(line.replace(/^\s*[-*]\s+/, ""))}</li>)}</ul>
      : <p key={i}>{lines.map((line, j) => <span key={j}>{j > 0 && <br />}{inline(line.replace(/^#{1,4}\s+/, ""))}</span>)}</p>;
  });
}
