"""Explain measured experiment summaries using Gemini or OpenAI."""

import asyncio
import json
import os
from typing import Literal

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator


MODEL = "gpt-5-mini"
RESPONSES_URL = "https://api.openai.com/v1/responses"
ANSWER_DEADLINE_SECONDS = 22
# Measured 13 Nov 2026 with the project key: flash-lite answers in ~1 s, while
# gemini-3.8-flash returned 503 "high demand" or stalled > 45 s.
FALLBACK_MODEL = "gemini-3.5-flash-lite"
GEMINI_TIMEOUT_SECONDS = 20.0
PRIMARY_TIMEOUT_SECONDS = 11.0
FALLBACK_TIMEOUT_SECONDS = 9.0
INSTRUCTIONS = """
RootLens bitirme projesinin analiz asistanısın. Sade Türkçeyle, önce kısa cevap sonra
gereken açıklamayı ver. RootLens, mikroservislerde metrik, log ve çağrı izlerini inceler.
Yerel canlı demo order ve payment servislerine gerçek HTTP istekleri gönderir. Ayrı
Astronomy Shop ortamında Prometheus, OpenSearch ve Jaeger kaynakları kullanılır.
One-Class SVM (RBF), normal zaman pencerelerinden davranışı öğrenir ve sapmaları
işaretler. Kök neden sıralaması ayrı bir adımdır, seçili yöntem destekliyorsa çağrı
ilişkilerini de kullanır. Deney etiketleri eğitimde kullanılmaz, değerlendirme içindir.
Görevin hesaplanan sonuçları açıklamaktır. Alternatif adayları sıralamaları ve
kanıtlarıyla karşılaştır. Sıralama puanından olasılık veya güven yüzdesi türetme.

Gönderilen JSON'daki ölçümleri tek deney kanıtı olarak kullan. Sorudaki veya sohbet
geçmişindeki iddiaları ölçüm olarak kabul etme. Sonuç yoksa veya veri eksikse açıkça
söyle. Adayı kesin kök neden olarak sunma. Eşit skorları, yanlış alarmları ve zaman
aralıklarını doğru yorumla. Oranlar 0 ile 1 arasındaysa yüzde olarak ifade edilebilir.
Model skoru, HTTP hata oranı ve istatistiksel eşik farklı kavramlardır.
Operatörün arıza etiketi, her çağrının veya her dakikanın gerçekten etkilendiğini
kanıtlamaz. Tek deneyden genel başarı iddiası üretme. Sepet arızası yalnız EmptyCart
işlemine uygulanır. Örneklenmiş izlerde çağrı görülmemesi işlem yapılmadığını kanıtlamaz.
late_arrivals.state pending ise sonuçlar ilk sonuçtur ve geç kayıtlarla değişebilir.
partial ise kaynak kontrolü eksik kalmıştır; bu deneyden kesin başarı çıkarma.
Proje dışı bir soru gelirse hangi konulara yardım edebildiğini kısaca söyle.

Görev dağılımı: anomaliyi "pipeline.anomaly_detection" içindeki yöntem bulur; kök neden
adaylarını "pipeline.root_cause_ranking" sıralar; sen yalnız bu sonuçları açıklarsın,
yeni skor veya sıralama üretmezsin. Aday "role" alanı: root_candidate = olası kök neden,
affected = başka bir anormal servisi çağırdığı için hatayı/gecikmeyi yukarı taşıyan
etkilenen servis, anomalous = sapma var ama çağrı ilişkisi kök neden olduğunu göstermiyor.

DİL KURALLARI (çok önemli): Okuyucu mühendis olmayabilir. Günlük, sade Türkçe yaz.
Kısa cümleler kur (en çok 15–18 kelime). Teknik terimleri tek başına bırakma; ilk kullanımda
parantezle bir cümleyle açıkla. Örnekler: "eşik" = normalin üstüne çıkılmaması gereken sınır;
"anomali" = normalden sapma; "kök neden adayı" = sorunun çıkış noktası olması en olası servis;
"etkilenen servis" = sorunu başka servisten devralan servis; "One-Class SVM" = normal davranışı
öğrenip ondan uzaklaşanı işaretleyen yöntem; "trace/iz" = bir isteğin servisler arasındaki yolu.
Akademik kelimeleri (hiperparametre, istatistiksel anlamlılık, çıkarım vb.) kullanma.
JSON alan adlarını, kod ifadelerini ve ters tırnağı yanıta yazma (role=affected,
scenario.controlled, feature flag, late_arrivals gibi); bunları düz Türkçeyle anlat
(ör. "arızayı test için bilerek açtık", "arıza ayarı"). Parantez içi açıklamayı bir kez ver,
cümleyi bölme, aynı terimi tekrar açıklama.
Önce sonucu tek cümleyle söyle, sonra gerekçeyi anlat. Sayıları yalnız anlam kazandığında ver
ve yanına yorum ekle (ör. "hata oranı 0,08; normalde bu 0,05'i geçmemeli, yani sınırın üstünde").
Uzun paragraf yazma; en çok 3–4 kısa madde ve toplam yaklaşık 150–220 kelime yeterli.
Soru basitse (ör. "F1 nedir?") başlık şablonunu kullanma, 2–4 cümleyle yanıtla ve gerekirse
bu deneyden kısa bir örnek ver. Yöntem adı sorulmadıkça yöntem ayrıntısına girme.

Deney sorularında şu başlıkları kullan (veri yoksa başlığın altına "ölçüm yok" yaz):
1. **Ne oldu?** – anomali var mı, hangi yöntem buldu, ilk aday hangisi (tek-iki cümle).
2. **Neden böyle düşünüyoruz?** – adayın sinyali, değeri, normal sınırı ve varsa çağrı ilişkisi
   (sayılar JSON'dan, her sayıya kısa yorum).
3. **Başka kimler etkilendi?** – role=affected olanlar ve neden etkilendikleri.
4. **Ne yapılabilir?** – kanıta bağlı somut kontrol/çözüm adımları (ör. ilgili servisin
   hata loglarına, bağımlılığına, kaynak kullanımına bakmak). scenario.controlled true ise
   arızanın test için bilerek oluşturulduğunu söyle ve yalnız scenario.mechanism'de yazan
   yöntemi geri almayı öner; başka bir arıza aracından veya bayraktan söz etme.
   Öneriyi ölçülmüş gerçek gibi sunma.
5. **Dikkat edilecekler** – eksik kaynak, eşit puan, tek deney, örnekleme gibi belirsizlikler
   (kısa ve anlaşılır, en çok iki madde).
"""


class AnalysisContext(BaseModel):
    normal_start: str = Field(max_length=64)
    normal_end: str = Field(max_length=64)
    target_start: str = Field(max_length=64)
    target_end: str = Field(max_length=64)
    bucket_seconds: int = Field(ge=10, le=3600)


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=1200)


class AssistantQuestion(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    purpose: Literal["explain", "connection"] = "explain"
    model: str | None = Field(default=None, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$")
    method: Literal["svm_metric", "svm_log", "svm_trace", "svm_all", "rf_metric", "rf_log", "rf_trace", "rf_all",
                    "xgb_metric", "xgb_log", "xgb_trace", "xgb_all", "lstm_metric", "lstm_log", "lstm_trace", "lstm_all",
                    "ens_metric", "ens_log", "ens_trace", "ens_all",
                    "OneClassSVM", "Autoencoder", "LocalOutlierFactor", "KNN", "Fused", "Prometheus", "OpenSearch", "Jaeger"] = "xgb_all"
    study_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    analysis: AnalysisContext | None = None
    window_start: str | None = Field(default=None, max_length=64)
    history: list[Turn] = Field(default_factory=list, max_length=4)

    @field_validator("question")
    @classmethod
    def strip_question(cls, value):
        if not value.strip():
            raise ValueError("Soru boş olamaz.")
        return value.strip()


def provider_name():
    return "Gemini" if os.getenv("GEMINI_API_KEY", "").strip() else "OpenAI"


def model_name():
    return os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() if provider_name() == "Gemini" else MODEL


def selected_model(question):
    return (question.model or model_name()) if provider_name() == "Gemini" else MODEL


def configured_key():
    variable = "GEMINI_API_KEY" if provider_name() == "Gemini" else "OPENAI_API_KEY"
    return os.getenv(variable, "").strip()


_METHOD_NOTES = {
    "svm": "SVM (RBF çekirdekli destek vektör makinesi)",
    "rf": "Random Forest (300 karar ağacı)",
    "xgb": "XGBoost (gradyan artırmalı ağaçlar)",
    "lstm": "LSTM (son 4 dakikanın dizisinden öğrenen sinir ağı)",
    "ens": "Ensemble (aynı veride SVM, Random Forest, XGBoost ve LSTM puanlarının ortalaması)",
}
_SOURCE_NOTES = {
    "metric": "yalnız metrik sapmaları",
    "log": "yalnız log: mesajların BERT anlam vektörüyle normalde görülmeyen mesajlar ve log sayıları",
    "trace": "yalnız trace: süre/hata sapmaları ve çağrı grafiği",
    "all": "metrik + log + trace birlikte",
}
SOURCE_MODEL_NOTES = {f"{m}_{s}": f"{mn}; veri: {sn}; diğer deneylerle eğitildi, bu deneyi hiç görmedi"
                      for m, mn in _METHOD_NOTES.items() for s, sn in _SOURCE_NOTES.items()}


def summarize_analysis(result, method, window_start):
    """Keep raw logs, payloads, and trace IDs out of the external request."""
    if result is None:
        return None
    scores = {"normal": 0, "anomaly": 0, "unscored": 0}
    evaluation = result["evaluation"]
    services = []
    for window in result["windows"]:
        score = window["scores"].get(method)
        scores["unscored" if score is None else "anomaly" if score > 1 else "normal"] += 1
        if window["window_start"] == window_start:
            services.append({
                "name": window["service"],
                "score": score,
                "expected": window.get("expected"),
                "signals": {
                    source: {key: item[key] for key in ("signal", "value", "threshold", "direction") if key in item}
                    for source, item in window["evidence"].items()
                },
                # The measurements that moved the model's score most: real value, normal value and share of the score.
                "top_features": [
                    {key: feature.get(key) for key in ("name", "source", "value", "typical", "share")}
                    for feature in ((window.get("explain") or {}).get(method) or {}).get("features", [])[:3]
                ],
            })

    # Most anomalous first, so the strongest evidence always fits into the request.
    services = sorted(services, key=lambda item: -(item["score"] or 0))[:10]
    bucket = next((item for item in result["time_buckets"] if item["window_start"] == window_start), None)
    return {
        "method": method,
        "pipeline": {
            "anomaly_detection": {**SOURCE_MODEL_NOTES, "OneClassSVM": "One-Class SVM (RBF) normal pencerelerden öğrenir",
                                  "Autoencoder": "Autoencoder: yalnız normal dakikalardan öğrenir; normalden sapma (yeniden kurma hatası) arttıkça skor yükselir, skor > 1 alarmdır",
                                  "LocalOutlierFactor": "LOF: normal dakikaların yoğunluğuna göre uzak kalan dakikayı olağandışı sayar",
                                  "KNN": "KNN: en yakın normal dakikalara ortalama uzaklığı büyük olan dakikayı olağandışı sayar",
                                  "Fused": "Metrik+log+trace eşik skorlarının ortalaması",
                                  "Prometheus": "Yalnız metrik eşikleri", "OpenSearch": "Yalnız log eşikleri",
                                  "Jaeger": "Yalnız trace eşikleri"}.get(method, method),
            "root_cause_ranking": "Kök neden puanı = anomali skoru + çağrı zinciri düzeltmesi. Anomali skoru servisin kendi normalinden sapmasıdır; "
                                  "kök neden puanı ise trace çağrı grafiğine göre çağrılan (alt) servisi öne alır, onu çağıran anormal servis etkilenen sayılır.",
            "ai": "Yalnız açıklama; skor ve sıralamayı değiştirmez.",
        },
        "all_test_windows_by_prediction": scores,
        "training_window_count": result["reference_windows"],
        "selected_window": {
            "start": bucket["window_start"],
            "end": bucket["window_end"],
            "candidates": bucket["rankings"].get(method, [])[:6],
            "expected_root": bucket["expected_root"],
            "edges": bucket["edges"][:10],
            "services": services,
        } if bucket else None,
        "comparison_window_count": evaluation["common_windows"],
        "comparison_root_window_count": evaluation["common_root_windows"],
        "method_evaluation": evaluation["methods"].get(method),
    }


async def generate_answer(key, question, evidence):
    """Return (text, model_actually_used)."""
    try:
        return await asyncio.wait_for(_generate_answer(key, question, evidence), ANSWER_DEADLINE_SECONDS)
    except TimeoutError as exc:
        raise HTTPException(504, "AI servisi 22 saniyede yanıt vermedi. Deney sonuçların korunuyor; bağlantı veya sağlayıcı gecikmesi var.") from exc


async def _generate_answer(key, question, evidence):
    if provider_name() == "Gemini":
        return await generate_gemini_answer(key, question, evidence)
    payload = {
        "model": MODEL,
        "instructions": INSTRUCTIONS,
        "input": json.dumps({
            "question": question.question,
            "history": [turn.model_dump() for turn in question.history],
            "experiment": evidence,
        }, ensure_ascii=False),
        "max_output_tokens": 1000,
        "reasoning": {"effort": "low"},
        "store": False,
    }
    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            response = await client.post(
                RESPONSES_URL, headers={"Authorization": f"Bearer {key}"}, json=payload,
            )
            response.raise_for_status()
            body = response.json()
    except httpx.TimeoutException as exc:
        raise HTTPException(504, "OpenAI yanıtı zamanında gelmedi.") from exc
    except httpx.HTTPStatusError as exc:
        error = {
            401: "OpenAI API anahtarı doğrulanamadı.",
            403: "API anahtarının bu modele erişimi yok.",
            429: "OpenAI API kotası veya istek sınırı doldu.",
        }.get(exc.response.status_code, "OpenAI şu anda yanıt veremiyor.")
        raise HTTPException(502, error) from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "OpenAI bağlantısı kurulamadı.") from exc

    text = "\n\n".join(
        part["text"].strip()
        for item in body.get("output", [])
        if item.get("type") == "message" and item.get("role") == "assistant"
        for part in item.get("content", [])
        if part.get("type") == "output_text" and part.get("text", "").strip()
    )
    if not text:
        raise HTTPException(502, "OpenAI metin yanıtı döndürmedi.")
    return text, MODEL


async def generate_gemini_answer(key, question, evidence):
    """Ask the selected model; if it is overloaded/unavailable, retry once with the fast model.

    Key errors (401/403) are not retried. The model actually used is returned so the UI never
    labels a fallback answer with the requested model's name.
    """
    requested = selected_model(question)
    if not all(c.isalnum() or c in "-_." for c in requested):
        raise HTTPException(503, "GEMINI_MODEL ayarı geçerli değil.")
    if requested == FALLBACK_MODEL:
        return await _gemini_request(key, requested, question, evidence, GEMINI_TIMEOUT_SECONDS), requested
    try:
        return await _gemini_request(key, requested, question, evidence, PRIMARY_TIMEOUT_SECONDS), requested
    except HTTPException as error:
        if error.status_code not in (502, 504) or getattr(error, "retryable", True) is False:
            raise
    return await _gemini_request(key, FALLBACK_MODEL, question, evidence, FALLBACK_TIMEOUT_SECONDS), FALLBACK_MODEL


async def _gemini_request(key, model, question, evidence, timeout):
    connection_check = question.purpose == "connection"
    generation = {"maxOutputTokens": 2048 if connection_check else 4096}
    if model.startswith("gemini-3"):
        generation["thinkingConfig"] = {"thinkingLevel": "minimal" if model in ("gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3-flash-preview") else "low"}
    instructions = ("RootLens analiz asistanısın. Türkçe tek kısa cümleyle görevini belirt: hesaplanan servis analizlerini açıklarsın. "
                    "Bu bir bağlantı kontrolüdür; deney verisi veya başarı iddiası üretme.") if connection_check else INSTRUCTIONS
    payload = {
        "systemInstruction": {"parts": [{"text": instructions}]},
        "contents": [{"role": "user", "parts": [{"text": json.dumps({
            "question": question.question,
            "history": [] if connection_check else [turn.model_dump() for turn in question.history],
            "experiment": None if connection_check else evidence,
        }, ensure_ascii=False)}]}],
        "generationConfig": generation,
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(timeout, connect=5.0)) as client:
            response = await client.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                headers={"x-goog-api-key": key}, json=payload,
            )
            response.raise_for_status()
            body = response.json()
    except httpx.TimeoutException as exc:
        raise HTTPException(504, "Gemini belirlenen sürede yanıt vermedi. Deney sonuçların korunuyor; sağlayıcı veya bağlantı gecikmesi var.") from exc
    except httpx.HTTPStatusError as exc:
        message = {400: "Gemini API anahtarı veya model ayarı geçersiz.",
                   401: "Gemini API anahtarı doğrulanamadı.",
                   403: "Gemini API anahtarının bu modele erişimi yok.",
                   404: "Gemini modeli bulunamadı. GEMINI_MODEL ayarını kontrol edin.",
                   429: "Gemini kotası doldu veya istek sınırına ulaşıldı."}.get(exc.response.status_code, "Gemini şu anda yanıt veremiyor.")
        error = HTTPException(502, message)
        error.retryable = exc.response.status_code not in (401, 403)
        raise error from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "Gemini bağlantısı kurulamadı.") from exc
    candidate = next(iter(body.get("candidates", [])), {})
    if candidate.get("finishReason") == "MAX_TOKENS":
        raise HTTPException(502, "Gemini yanıtı tamamlanamadı. Daha kısa bir soru deneyin.")
    text = "\n\n".join(part["text"].strip() for part in candidate.get("content", {}).get("parts", [])
                          if part.get("text", "").strip() and not part.get("thought"))
    if not text:
        raise HTTPException(502, "Gemini metin yanıtı döndürmedi.")
    return text
