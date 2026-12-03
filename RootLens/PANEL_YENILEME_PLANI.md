# RootLens Panel Yenileme Planı

Bu belge, RootLens panelini (`rootlens/frontend`) baştan sona yeniden tasarlayacak kişi/model için yazıldı.
Kendi başına yeterlidir: önce tamamını oku, sonra Aşama 0'dan başla ve aşamaları sırayla bitir.

---

## 1. Amaç

Panel şu an doğru çalışıyor ama **okuması zor**: uzun cümleler, yüzdelerle dolu tablolar, teknik terimler
(Precision, Recall, F1, Top-1, pencere, trace). Yeni panelde:

1. **Bir çocuk bile bakınca anlamalı.** Her ekran tek bir soruya cevap verir; cevap büyük bir görsel
   (pasta grafik, halka, renkli kutu, şema) ve en fazla bir kısa cümledir.
2. **Sürecin tamamı görünmeli.** Veri nereden geliyor, nereye gidiyor, ne oldu, ne bitti — hepsi
   şematik bir "veri yolculuğu" olarak ekranda durmalı.
3. **Ayrıntı kaybolmamalı, tıklayınca gelmeli.** Her kartın/şeklin arkasında bir popup (modal), onun da
   arkasında tam ayrıntı sayfası var. Bugün ekranda olan hiçbir bilgi silinmeyecek, yalnız derine taşınacak.
4. **Hafif, hoş animasyonlar.** Dikkat dağıtmayan, anlamayı kolaylaştıran hareket.

### Üç katman kuralı (tasarımın omurgası)

| Katman | Nerede | Ne var | Kural |
|---|---|---|---|
| **K0 · Bakış** | Sayfanın kendisi | Büyük görsel + tek kısa cümle | Başlık ≤ 4 kelime, cümle ≤ 8 kelime, teknik terim **yok**, tablo **yok** |
| **K1 · Popup** | Karta/şekle tıklayınca modal | 1 grafik + 2–4 kısa madde + "Tüm ayrıntılar →" | Paragraf yok; her madde ≤ 12 kelime; terim varsa yanında sade karşılığı |
| **K2 · Ayrıntı sayfası** | Modal içindeki bağlantıdan | Tam tablolar, formüller, ham sayılar, indirme | Bugünkü teknik içerik aynen burada yaşar |

Tıklanabilir her kartın sağ üstünde küçük bir "Ayrıntı ›" işareti olur; kullanıcı neye tıklayabileceğini
tahmin etmek zorunda kalmaz.

---

## 2. Kapsam ve dokunulmayacaklar

**Kapsam:** yalnız `rootlens/frontend/` + `rootlens/tests/ui_smoke.py` + ekran adı geçen `.md` rehberleri.

**Dokunma:**
- `rootlens/services/**` (backend). API aynen kalır; yeni uç nokta gerekmez. Çalışma ağacında backend'de
  commit edilmemiş değişiklikler var — onlara dokunma, geri alma, biçimlendirme.
- `astronomy-shop/**`.
- **Canlı deney:** Plan yazılırken sistem ayaktaydı ve açık bir deney vardı (`payment / 25% / high`, `ready`
  aşamasında). Geliştirme sırasında `rootlens-analyzer` konteynerini yeniden başlatma; tarayıcıda/komutla
  `POST /study/runs*` çağrısı yapma (deney başlatma, arıza uygulama, durdurma düğmelerine **basma**).
  Bu akışları kodda yaz, davranışını ağ isteğini taklit ederek (Playwright `route`) doğrula.
- Git: commit/push yalnız kullanıcı isterse. İstenirse mesaj kısa ve Türkçe olur
  (ör. "Panel yeniden tasarlandı"), **Co-Authored-By satırı eklenmez**, force push yapılmaz.

**Teknik kararlar (verildi, yeniden tartışma):**
- React 19 + Vite 8 kalır. **Yeni çalışma zamanı bağımlılığı eklenmez** (grafik kütüphanesi, animasyon
  kütüphanesi, router, ikon paketi yok). Grafikler elle yazılmış SVG bileşenleri, animasyonlar CSS +
  küçük hook'lar, modal yerleşik `<dialog>`, sayfa geçişi küçük bir hash yönlendirici.
  Gerekçe: Docker imajı `npm ci` ile kurulur, sunum ortamı çevrimdışı olabilir, paket boyutu küçük kalır.
- Koyu tema korunur (mevcut kimlik ve sunum ekran görüntüleriyle uyum), ama tüm renkler CSS değişkeni
  olur. Açık tema bu planın kapsamında değil.
- Dil Türkçe. İkonlar için emoji **kullanma** (platforma göre değişir); `ui/Icon.jsx` içinde satır içi SVG
  ikon seti yaz. Bu belgedeki emojiler yalnız yer tutucudur.

---

## 3. Bugünkü durum (okuman gereken dosyalar)

| Dosya | Satır | İçerik |
|---|---|---|
| `rootlens/frontend/src/main.jsx` | 647 | Kabuk, yan menü, `/dashboard` yoklaması, Kaynak durumu. **Ulaşılamayan ölü kod:** `Overview`, `AiPreview`, `StatCard`, `FoundationCard`, `ExplainCard`, `TraceAnalysis`, `Incidents`, `Roadmap`, `ConnectionForm` ve `overview/incidents/roadmap/connect` sayfaları |
| `rootlens/frontend/src/StudyPanel.jsx` | 587 | Asıl panel (Astronomy Shop modu): deney sihirbazı, sonuçlar (4 sekme), sohbet. Mantığın %90'ı burada |
| `rootlens/frontend/src/AnalysisPanel.jsx` | 605 | `lab` ve `preview` derleme modlarının paneli (farklı API: `/analysis/run`, `/lab/experiment`) |
| `rootlens/frontend/src/Investigation.jsx` | 227 | `lab`/`preview` modunun sohbeti (AI yoksa yerel açıklama üretir) |
| `styles.css`, `study.css`, `investigation.css` | ~860 | Üç ayrı, üst üste binmiş stil dosyası |
| `rootlens/tests/ui_smoke.py` | — | Playwright duman testi. **Bugünkü arayüzle bile uyumsuz** (`.study-verdict`, `.success-cards` artık yok) |

Üç derleme modu var ve üçü de çalışır kalmalı:
- varsayılan → Astronomy Shop paneli (`npm run build`, port 5173, API `http://localhost:8002`)
- `--mode preview` → örnek veri provası (`preview.py` aynı kökten sunar, API yolu `""`)
- `--mode lab` → yerel sipariş/ödeme laboratuvarı (`npm run build:live`, `dist-lab`, port 8013)

`TESTLER.cmd`, `docker build --target verify` ile `npm run build && npm run build:live` çalıştırır; ikisi de
hatasız geçmeli.

### API ve veri şekilleri (canlı sistemden doğrulandı)

```
GET  /dashboard            {target, poll_seconds, state: healthy|attention|waiting, last_checked,
                            sources:[{name: Prometheus|Jaeger|OpenSearch, status: connected|unavailable|waiting, detail}]}
POST /collect/now          kaynakları şimdi yokla (salt okunur etkili; kullanılabilir)
GET  /system/check?service=payment|cart|ad|shipping|normal      (55 sn'ye kadar sürebilir)
                           {checked_at, telemetry:{status, service_samples:{<Kaynak>:{<servis>:n}}, issues, sample_limits_reached},
                            features:{reachable, active_flags:[{flag}], note},
                            targets:{<servis>:{all_sources_observed, missing_sources:[]}}, meaning}
GET  /study/options        senaryo başlıkları ve arıza çeşitleri
GET  /study/runs           [{id, service, phase: baseline|ready|fault|complete|cancelled, started_at, completed_at,
                             fault_variant, load_profile}]
POST /study/runs           {service, fault_variant, load_profile, operator_note}   → 201 run | 409
GET  /study/runs/{id}      aşağıdaki "run" nesnesi
POST /study/runs/{id}/apply-fault | /fault | /stop
GET  /study/runs/{id}/export        JSON indirme
GET  /study/report         tüm deneylerin birleşik raporu (uygun deney yoksa 422) · ?format=csv
GET  /study/sources        {runs, columns:[Metrik,Log,Trace,Hepsi], rows:{<model>:{<sütun>:{tp,fp,fn,tn,recall,false_alarm_rate,f1}}}}
GET  /assistant/status     {configured, provider, model}
POST /assistant/chat       {question, model?, study_id?, method?, window_start?, history?, purpose?} → {text, model, requested_model}
```

**run** nesnesi:
```
id, service, trace_service, flag, flag_value, phase, started_at, fault_marked_at, fault_start, completed_at,
window_seconds(60), ingestion_grace_seconds(20), washout_seconds(120),
configuration:{fault_variant, load_profile, operator_note}
integrity:{expired, reason, policies}
control:{flag, state: applied|restored|conflict|retry|…, last_error}
late_arrivals:{state: pending|partial|checked, pending_windows, total_windows, added_spans, note}
detection_seconds:{<yöntem>: saniye|null}
windows:[{start, stage: reference|control|fault,
          collection:{collected_at, sources:{Prometheus:"ok",…}, counts:{Prometheus:57,Jaeger:1317,OpenSearch:679},
                      target_counts:{…}, issues:[], policy,
                      operation_audit:{expected_operation, observed_server_spans, error_server_spans, target_spans, state, meaning}} | null}]
result:{
  analysis_version, bucket_seconds, reference_windows, minimum_reference_windows, services:[…], timing_ms:{total_ms},
  model:{name, minimum_reference_windows, services:{<servis>:{training_windows, sources:[…], features:[…]}}},
  evaluation:{common_windows, labeled_windows, common_root_windows, labeled_root_windows,
              methods:{<yöntem>:{tp,fp,fn,tn,precision,recall,f1,false_alarm_rate,top1,top3,mrr,auroc,auprc,available_labeled_windows}}},
  time_buckets:[{window_start, window_end, expected_root,
                 edges:[{caller, callee, traces}],
                 rankings:{<yöntem>:[{service, score, rank_score, tie_strength, role: root_candidate|affected|anomalous,
                                      caller_services, downstream_trace_count, upstream_trace_count}]}}],
  windows:[{service, window_start, window_end, sources_present, sources_missing, source_coverage, features,
            scores:{<yöntem>: sayı|null},            // 1'in üstü = sapma var
            evidence:{<Kaynak>:{signal, value, threshold, score, direction}},
            expected: normal|anomaly|null, expected_root}],
  model_matrix:{columns, rows:{<model>:{Metrik|Log|Trace|Hepsi:{windows,tp,fp,fn,tn,precision,recall,f1,false_alarm_rate}}}},
  ablation }
```
Yöntem anahtarları: `OneClassSVM`, `LocalOutlierFactor`, `Autoencoder` (**yapay zekâ modelleri — arayüzde
yalnız bunlar "model" olarak gösterilir**), ayrıca `Prometheus`, `OpenSearch`, `Jaeger`, `Fused` ve ikili
birleşimler (yalnız K2'de). `model_matrix.rows` ve `/study/sources.rows` içinde `Eşik kuralı` satırı da
gelir; bugünkü gibi K0/K1'de gizle, K2'de göster.

`/study/report.conditions` anahtarı `"servis / çeşit / yük"` biçimindedir; her biri
`including_one_class_svm`, `baseline_and_fused`, `ablation_all_sources` gruplarını taşır
(`runs, methods{…17 alan: precision, recall, f1, false_alarm_rate, auroc, top1, top3,
median_detection_seconds, detected_runs, detection_eligible_runs…}, common_windows,
planned_labeled_windows, common_fault_windows, common_control_windows`). Ayrıca `runs[]`,
`excluded_runs[{id, reason}]`, `history_truncated`.

Plan yazılırken sistemde 30 deney vardı (ödeme 14, sepet 7 — biri iptal —, kargo 3, reklam 3, normal 3);
grafikler gerçek veriyle denenebilir.

---

## 4. Yazı ve görsel dili

### Sade sözlük (K0 ve K1'de **yalnız sol sütun** kullanılır)

| Ekranda yazan | Teknik karşılığı (yalnız K2'de, parantez içinde) |
|---|---|
| Yakaladı | Recall |
| Alarm doğruluğu | Precision |
| Genel başarı | F1 |
| Yanlış alarm | False alarm rate |
| Doğru servisi buldu | Top-1 |
| Tuhaflık / "normalden saptı" | Anomali |
| Arızanın kaynağı | Kök neden |
| Etkilenen | affected |
| Dakika / ölçüm | Pencere (window) |
| Sayılar | Metrik (Prometheus) |
| Kayıtlar | Log (OpenSearch) |
| Çağrı izleri | Trace (Jaeger) |
| Model / "akıllı dedektör" | Yöntem (One-Class SVM, LOF, Autoencoder) |
| Normali öğrenme | Referans (baseline) ölçümü |
| Deneme arızası | Kontrollü hata (fault injection) |

Model adları özel isimdir, aynen kalır ("One-Class SVM", "LOF", "Autoencoder"); K0'da altlarına tek
kelimelik rozet konur (Çok iyi / İyi / Orta / Zayıf).

### Durum dili (her yerde aynı)

- İyi = yeşil + ✔ ikon + "İyi" · Orta = sarı + ◐ + "Orta" · Zayıf = kırmızı + ✖ + "Zayıf" · Bilinmiyor = gri + "—".
- Renk **asla tek başına** anlam taşımaz; yanında ikon ve kelime olur.
- Eşikler mevcut koddan alınır, değiştirilmez: `valClass` (≥ %90 iyi, ≥ %50 orta, altı zayıf; yanlış alarmda
  tersine) ve `summaryCells` (Çok iyi/İyi/Orta/Zayıf notu). Bunlar `lib/grade.js`'e taşınır.

### Dürüstlük kuralları (sadeleştirirken bozulmayacak)

Bu proje bir araştırma çalışması; sadeleştirme sonucu güzelleştirmemeli:
- Sayılar olduğu gibi gösterilir; yuvarlama yalnız biçimlendirmede (`%84`). `null` → "—" ("hesaplanamadı"),
  asla 0 veya başarı sayılmaz.
- "Normal çalışma" deneyinde yalnız **Yanlış alarm** gösterilir (yakalama/doğru servis anlamsız).
- Eşit puanlı ilk adaylar "doğru bildi" sayılmaz → "Kararsız: adaylar eşit" rozeti.
- Arıza ölçülmemiş deneyde sonuç ekranı "Henüz arıza ölçülmedi" uyarısıyla açılır.
- Eksik veri normal sayılmaz; `late_arrivals.state` `pending` iken "İlk sonuç, değişebilir" rozeti,
  `partial` iken "Kontrol eksik" rozeti görünür.
- Tek deneyde sayı az olduğu için yüzdelerin "yuvarlak" çıktığı notu K1'de durur.

### Animasyon dili

| Ne | Nasıl | Süre |
|---|---|---|
| Kartların gelişi | Aşağıdan 8px + solma, sırayla (40 ms arayla) | 320 ms |
| Sayılar | 0'dan değere sayarak (`useCountUp`) | 600 ms |
| Halka / pasta | Çevre boyunca çizilerek (`stroke-dashoffset`) | 700 ms |
| Çubuklar | Soldan büyüyerek | 500 ms |
| Veri yolculuğu okları | Sürekli akan küçük noktalar (yalnız kaynak bağlıysa) | döngü 2.4 sn |
| Arızanın kaynağı düğümü | Yumuşak nabız halkası | döngü 2 sn |
| Modal | Ölçek 0.96→1 + solma; arka plan kararır | 180 ms |
| Sayfa geçişi | Solma + 6px kayma | 200 ms |
| Yükleme | İskelet parıltısı (spinner yok) | — |
| Canlı deney halkası | Saniyede bir akıcı ilerleme | — |

Kurallar: yalnız `transform`/`opacity`/`stroke-dashoffset` canlandırılır; eğri `cubic-bezier(.2,.8,.2,1)`;
`prefers-reduced-motion: reduce` altında tüm süreler 0 ve döngüler kapalı.
**Kritik:** panel 4 saniyede bir veri yokluyor ve `run` nesnesi her seferinde yenileniyor. Giriş
animasyonları yalnız ilk açılışta ve **değer gerçekten değişince** oynamalı; her yoklamada baştan
oynamamalı (grafik bileşenlerini `memo` ile sar, animasyonu değer anahtarına bağla).

---

## 5. Yeni yapı: sayfalar

Yan menü (masaüstünde solda, 760px altında altta sekme çubuğu):

```
RootLens
  Özet            #/
  Deney           #/deney
  Sonuç           #/sonuc/:runId        (id yoksa en son tamamlanan)
  Karşılaştırma   #/karsilastirma
  Nasıl çalışır?  #/nasil
  Asistan         #/asistan
─────────────
  ● 3/3 kaynak bağlı   (tıklanınca #/nasil)
```
Ayrıntı sayfaları (K2): `#/sonuc/:runId/ayrinti`, `#/karsilastirma/ayrinti`, `#/nasil/ayrinti`.
Tarayıcının geri tuşu çalışmalı; açık modal varken geri tuşu/Escape modalı kapatmalı.

Seçili deney, seçili model ve seçili dakika sayfalar arasında korunur (bugün `StudyPanel` bunu gizli
kalarak sağlıyor; yeni yapıda üst düzey `StudyContext` sağlar).

---

### 5.1 Özet (yeni ana sayfa) — "Şu an durum ne?"

```
┌──────────────────────────────────────────────────────────────────────┐
│  VERİ YOLCULUĞU (küçük şema, akan noktalar)                    Ayrıntı ›│
│  [Mağaza] ──▶ [Toplayıcı] ──▶ [Sayılar][Kayıtlar][İzler] ──▶ [RootLens] ──▶ [Sonuç] │
│                    "Veriler akıyor · 3/3 kaynak bağlı"                 │
├───────────────────────────┬──────────────────────────────────────────┤
│ SON DENEY          Ayrıntı ›│ MODEL KARNESİ                    Ayrıntı ›│
│  Arızanın kaynağı:         │   ◯ %84        ◯ %75        ◯ %76        │
│   ÖDEME   ✔ Doğru bildi    │  One-Class SVM   LOF      Autoencoder    │
│  (mini servis haritası)    │  "25 deneyde arızaları yakalama oranı"   │
├───────────────────────────┼──────────────────────────────────────────┤
│ HANGİ DENEYLER YAPILDI?    │  [  Yeni deney başlat  → ]               │
│  (pasta grafik: Ödeme 14,  │  veya süren deney varsa:                 │
│   Sepet 6, Kargo 3, …)     │  (ilerleme halkası) "Deney sürüyor · 4/10"│
└───────────────────────────┴──────────────────────────────────────────┘
```

| Kart | Veri | Tıklayınca (K1) |
|---|---|---|
| Veri yolculuğu | `/dashboard.sources` | `#/nasil` sayfasına gider |
| Son deney | `/study/runs` içinde en son `complete` → `/study/runs/{id}`; kaynak = son arıza dakikasında seçili modelin ilk adayı; ✔ = `expected_root` ile aynı ve eşitlik yok | `#/sonuc/:id` |
| Model karnesi | `/study/sources.rows[model].Hepsi.recall` (halka), altında küçük "yanlış alarm %x" | Model popup'ı (bkz. 5.3) — birleşik veriyle |
| Hangi deneyler yapıldı? | `/study/runs` (iptal edilenler hariç) servise göre say | Dilime tıkla → o servisin deney listesi popup'ı; satıra tıkla → `#/sonuc/:id` |
| Yeni deney / süren deney | `runs.find(aktif)` | `#/deney` |

Boş durum (hiç deney yok): kartlar yerine tek büyük çağrı: "Henüz deney yok. İlk deneyi başlat →".

---

### 5.2 Nasıl çalışır? — "Veri nereden geliyor, ne oluyor?"

Bu sayfa kullanıcının özellikle istediği **süreç şemasıdır**. Tam genişlikte, soldan sağa akan, her kutusu
tıklanabilir bir şema. Bugünkü "Kaynak durumu" sayfasının yerini alır ve onu içerir.

```
 ① MAĞAZA          ② TOPLAYICI        ③ ÜÇ DEPO                 ④ ROOTLENS                    ⑤ SONUÇ
┌──────────┐      ┌──────────┐      ┌─────────────┐      ┌─────────────────────────┐      ┌────────────┐
│ 19 servis │ ───▶ │ Verileri │ ─┬─▶ │ Sayılar   ● │ ─┐   │ a) Dakikalara böler     │      │ Arızanın   │
│ Ödeme,    │      │ toplar   │  ├─▶ │ Kayıtlar  ● │ ─┼─▶ │ b) Normali öğrenir      │ ───▶ │ kaynağı    │
│ Sepet, …  │      │          │  └─▶ │ Çağrı izl.● │ ─┘   │ c) Tuhaflığı fark eder  │      │ + Karne    │
└──────────┘      └──────────┘      └─────────────┘      │ d) Kaynağı sıralar      │      └────────────┘
     ▲                                                    └─────────────────────────┘             │
┌──────────┐                                                                                ┌────────────┐
│ Müşteri  │  "Sahte müşteriler alışveriş yapar"                                            │ Asistan    │
│ trafiği  │                                                                                │ açıklar    │
└──────────┘
┌──────────┐
│ Deneme   │  "Biz bilerek bir servisi bozarız"
│ arızası  │
└──────────┘
```
Her kutunun altında **tek satır** açıklama; oklar üzerinde akan noktalar (depo bağlı değilse o ok gri ve
durgun, kutuda ✖). Kutular gerçek sistemi yansıtır: Astronomy Shop servisleri + yük üreteci + flagd →
OpenTelemetry Collector → Prometheus / OpenSearch / Jaeger → RootLens analiz servisi → sonuç + AI asistanı.

Üstte bir **"Deney seç"** açılır kutusu: bir deney seçilince şema o deneyin gerçek sayılarıyla dolar
(ör. depo kutularında "57 / 679 / 1.317 kayıt", ④ içinde "6 dk normal · 1 dk kontrol · 3 dk arıza").
Deney seçili değilken genel/canlı durum gösterilir.

| Kutu | K0 (kutuda) | K1 (popup) | Veri |
|---|---|---|---|
| ① Mağaza | servis sayısı | Servis ikon ızgarası (Türkçe adlarıyla), "analiz dışı" olanlar soluk | `result.services` + `serviceNames` |
| Müşteri trafiği | "Sahte müşteriler" | Yük üretecinin ne yaptığı, yük etiketi (normal/yüksek) | `configuration.load_profile` |
| Deneme arızası | seçili deneyin arızası | Hangi ayar, hangi değer, açıldı mı/geri alındı mı | `run.flag`, `flag_value`, `control.state`, `fault_marked_at` |
| ② Toplayıcı | "Verileri toplar" | 3 maddelik sade açıklama | sabit metin |
| ③ Sayılar / Kayıtlar / Çağrı izleri | ● bağlı / ✖ yok + kayıt sayısı | Durum cümlesi, dakikalara göre kayıt sayısı çubukları, eksik/sorunlu dakikalar, "Şimdi yenile" düğmesi | `/dashboard.sources[].status/detail`; `run.windows[].collection.counts`, `.sources`, `.issues`; `POST /collect/now` |
| ④a Dakikalara böler | renkli nokta şeridi: ●●●●●● ● ●●● | Her nokta bir dakika; gri=normal öğrenme, mavi=kontrol, turuncu=arıza; boş nokta=toplanmadı | `run.windows[].stage`, `.collection` |
| ④b Normali öğrenir | "6 dakika izledi" | Servis başına kaç dakika ve hangi sinyallerden öğrendiği (liste) | `result.model.services[svc].training_windows/features/sources` |
| ④c Tuhaflığı fark eder | mini çizgi grafik | Sapma grafiği (bugünkü `ScoreChart`), "1'in üstü = tuhaf" | `result.windows[].scores[model]` |
| ④d Kaynağı sıralar | mini servis haritası | Servis haritası + ilk 3 aday | `time_buckets[].edges`, `.rankings` |
| ⑤ Sonuç | "Ödeme ✔" | `#/sonuc/:id` | — |
| Asistan | "Sor, anlatsın" | `#/asistan` | `/assistant/status` |

K2 (`#/nasil/ayrinti`): kaynakların tam durum metinleri, toplama politikası, `operation_audit` tablosu,
`late_arrivals` notu, veri kontrolü (`/system/check`) çıktısının tamamı.

Deney yoksa/başlamadıysa şema yine çizilir; ④ ve ⑤ "Bir deney seç ya da başlat" der.

---

### 5.3 Sonuç — "Bu deneyde ne oldu?"

Üstte deney seçici (açılır liste yerine: sol/sağ oklu şerit + "Tüm deneyler" popup'ı; satırlarda servis
ikonu, arıza çeşidi, tarih) ve **model seçici** (3 parçalı düğme: One-Class SVM | LOF | Autoencoder).

```
┌──────────────────────────────────────────────────────────────────────┐
│ ① HİKÂYE ŞERİDİ  (bu deney adım adım)                                │
│ [Normali öğrendik]─▶[Arızayı açtık]─▶[Tuhaflık görüldü]─▶[Kaynak bulundu] │
│    6 dakika            Ödeme · %25        4 dk sonra          Ödeme ✔   │
├───────────────────────────┬──────────────────────────────────────────┤
│ ② CEVAP             Ayrıntı ›│ ③ SERVİS HARİTASI                Ayrıntı ›│
│  Arızanın kaynağı          │  (düğümler: kırmızı nabız = kaynak,       │
│   ÖDEME                    │   turuncu = etkilenen, yeşil = normal;    │
│  ✔ Doğru bildi             │   oklar çağıran → çağrılan, akan nokta)   │
│  2. Ürün kataloğu ▂▂▂      │                                          │
│  3. Sepet         ▂        │                                          │
├───────────────────────────┴──────────────────────────────────────────┤
│ ④ MODEL KARNELERİ   (3 kart yan yana, her biri tıklanır)               │
│ ┌ One-Class SVM · İyi ┐ ┌ LOF · Çok iyi ┐ ┌ Autoencoder · Orta ┐       │
│ │ ◯Yakaladı ◯Yanlış ◯Doğru│ …                                          │
│ │   %100    alarm%10 servis%100                                       │
├──────────────────────────────────────────────────────────────────────┤
│ ⑤ ZAMAN ÇİZELGESİ  (ısı haritası: satır = servis, sütun = dakika)      │
│   Ödeme     ■ ■ ■ ■     yeşil = normal · kırmızı = tuhaf · gri = veri yok│
│   Sepet     ■ ■ ■ ■     arıza dakikaları üstünde turuncu şerit         │
├───────────────────────────┬──────────────────────────────────────────┤
│ ⑥ ALARMLAR NASILDI? (pasta)│ ⑦ HANGİ VERİ YAKALADI? (gruplu çubuk)     │
│  Doğru alarm / Yanlış alarm│  Sayılar ▇▇▇  Kayıtlar ▇▇▇▇  İzler ▇▇▇▇   │
│  Kaçırdı / Doğru sessiz    │  Üçü birlikte ▇▇▇▇▇                      │
└───────────────────────────┴──────────────────────────────────────────┘
            [ Asistana sor ]   [ Tüm ayrıntılar → ]   [ Veriyi indir ]
```

| Bölüm | Veri | K1 popup |
|---|---|---|
| ① Hikâye şeridi | `windows[].stage` sayıları, `configuration`, `fault_marked_at`, `detection_seconds[model]`, son arıza dakikasının ilk adayı | Her adım kendi popup'ı: süreler, saatler, arıza ayarı, `control.state`, ilk tespit süresi ("beklemeler dahil" notuyla) |
| ② Cevap | Seçili dakikanın `rankings[model]` ilk 3'ü; ✔/✖ `expected_root` ile; eşitlikte "Kararsız" | **Servis popup'ı** (aşağıda) |
| ③ Servis haritası | `edges` (en çok 8 servis, 12 ok — bugünkü sınır), durum `windows[].scores[model] > 1` | Düğüme tıkla → Servis popup'ı |
| ④ Model karneleri | `evaluation.methods[model]` → `summaryCells`; halkalar recall / false_alarm_rate / top1 | **Model popup'ı** |
| ⑤ Zaman çizelgesi | `result.windows` × `time_buckets`; yanlış alarm ve kaçırma hücrelerinde küçük işaret (`expected` ile karşılaştır) | Sütun başlığına tıkla → o dakika seçilir (② ve ③ güncellenir); hücreye tıkla → **Dakika popup'ı** |
| ⑥ Alarmlar nasıldı? | `evaluation.methods[model]`: tp/fp/fn/tn | Dört dilimin sade tanımı + sayılar |
| ⑦ Hangi veri yakaladı? | `result.model_matrix.rows[model]` → 4 sütunun recall'u, altında ince yanlış alarm çubuğu | Bu deney / tüm deneyler (`/study/sources`) geçişi |

**Servis popup'ı:** başlık (Türkçe ad + teknik ad), rol rozeti (Arızanın kaynağı / Etkilenen / Tuhaflık var),
zaman içinde sapma çizgisi (yalnız bu servis + eşik çizgisi), "Neden?" bölümü: her kanıt için bir madde çubuğu
(`evidence[kaynak]`: sinyal adı, değer, eşik işareti — "İstek süresi normalin 4 katı"), kimi çağırdığı / kimin
çağırdığı (`edges`), sıralama puanı.

**Model popup'ı:** not rozeti, alarm pastası (tp/fp/fn/tn), dört satır sade ölçüt — her satır
"sade ad · halka · tek cümle" (ör. "Yakaladı %100 — 3 arızalı dakikanın 3'ünü buldu"), ilk tespit süresi.
Altında "Tüm ayrıntılar →".

**Dakika popup'ı:** servis, dakika, durum, beklenen durum (yanlış alarm / kaçırma etiketi), kanıt çubukları,
mevcut/eksik veri kaynakları.

**K2 `#/sonuc/:id/ayrinti`** — bugünkü teknik içerik eksiksiz buraya taşınır: `MetricTable` (Precision,
Recall, F1, Yanlış alarm, Top-1, ilk tespit), `SourceMatrix` tablosu (Eşik kuralı satırı dahil),
`ValidationSummary`, formüller, analiz süresi / ortak aralık / geç kayıt rozetleri, `RunHeader` kutuları
(tekrar sayısı, toplam süre, arıza ölçümü), ablasyon tablosu, JSON indirme. Sayfa başında içindekiler
çapaları olur.

Özel durumlar: "Normal çalışma" deneyi → ② "Arıza yoktu; yanlış alarm var mı?" sorusuna döner, karnelerde
yalnız yanlış alarm halkası, ⑦ gizlenir. Arıza henüz ölçülmediyse üstte uyarı bandı. Sonuç yoksa boş durum
+ "Deneye dön".

---

### 5.4 Deney — "Yeni deney yap"

Dört adımlı görsel sihirbaz; üstte ilerleme rayı (Hazırlık → Normali öğren → Arızayı aç → Sonuç), aktif adım
büyür, bitenler ✔ olur.

**Adım 1 · Hazırlık**
- "Hangi servisi bozalım?" → 5 büyük ikonlu kutu: Ödeme, Sepet, Reklam, Kargo, Normal çalışma (arıza yok).
- "Nasıl bozalım?" → seçilen servisin çeşitleri ikonlu çipler olarak **açıkta** (bugün "Ayarlar" içinde
  gizli): ör. Ödeme → "4'te 1 reddedilir", "Yarısı reddedilir", "Hiçbiri geçmez", "Çok yavaşlar (elle)",
  "Servis çöker". Seçili çeşidin `note` metni K1'de ("Bu arıza ne yapar?").
- "Veri hazır mı?" → 3 trafik ışığı (Sayılar, Kayıtlar, Çağrı izleri). "Kontrol et" düğmesi `/system/check`
  çağırır (55 sn'ye kadar; ışıklar sırayla yanıp sönerek bekler). Eksik varsa hangi ışık kırmızı açıkça
  görünür + tek cümle çözüm; açık arıza ayarı varsa "Önce şu arızaları kapat: …".
- "Başlat" düğmesi yalnız kontrol yeşilse etkin (bugünkü koşul aynen: `coverage && !activeFlags.length &&
  !hasActive`).
- Yük etiketi ve deney notu → "Gelişmiş" popup'ı.

**Adım 2–3 · Ölçüm sürüyor**
- Ortada büyük **ilerleme halkası** (toplanan/planlanan dakika), içinde tahmini bitiş saati (`RunTiming`
  mantığı aynen).
- Altında dakika noktaları şeridi (gri/mavi/turuncu, dolan noktalar tek tek belirir).
- Tek cümle durum: "Normal davranış öğreniliyor" / "Hazır! Şimdi arızayı aç" / "Arıza izleniyor".
- `ready` aşamasında büyük birincil düğme: "Arızayı aç" (`apply-fault`). Elle yavaşlatma çeşidinde
  (`latency`) 3 adımlı resimli kart: `ODEME-YAVASLAT.cmd` çalıştır → "gecikme etkin" yazısını bekle →
  "Uyguladım" (`/fault`); bitince `ODEME-NORMAL.cmd`. Otomatik bağlantı çalışmazsa elle uygulama yolu
  K1'de kalır.
- "Durdur" ikincil düğme; onay popup'ı ister.
- `control` durumu küçük rozet: "Arıza açık" / "✔ Arıza kapatıldı" / hata metni.

**Adım 4 · Bitti** — büyük ✔ animasyonu, "Sonucu gör →", "Veriyi indir", "Yeni deney".

Korunacak durumlar: süresi geçmiş açık deney (`integrity.expired`) → "Eski deney yeni ölçümü engelliyor ·
Kapat"; başka deney açıkken "Açık deneye dön"; analiz servisine ulaşılamıyor bandı; `ready` ama veri eksik
→ "Veri eksik, deneyi durdur"; elle açılan arızanın otomatik geri alınmadığı uyarısı.
"Önceki deneyler" listesi bu sayfadan kalkar (Özet'teki pasta ve Sonuç'taki deney seçici karşılar).

---

### 5.5 Karşılaştırma — "Hangi model daha iyi?" (bugünkü "Tüm deneyler" sekmesi)

- **Kazanan kartları:** 3 model, birleşik halkalar (`/study/sources` → `Hepsi`): Yakaladı, Yanlış alarm.
  En iyi modelde küçük taç rozeti (eşitse "Berabere").
- **Senaryo ısı haritası:** satır = senaryo (bugünkü `overviewOrder` sırası), sütun = 3 model, hücre =
  renkli kutu + yüzde. Üstte 3'lü ölçüt düğmesi: Arızayı bulma (f1) / Yanlış alarm / Doğru servisi buldu
  (top1). Normal senaryoda yalnız yanlış alarm dolu. Satır sonunda "kaç kez tekrarlandı".
- **Hangi veri işe yaradı?** gruplu çubuk: Sayılar / Kayıtlar / Çağrı izleri / Üçü birlikte × 3 model
  (`/study/sources`).
- **Deney dağılımı** pastası (Özet'tekiyle aynı bileşen).
- Satıra tıkla → **Senaryo popup'ı:** F1 ve yanlış alarm çubukları (`MetricBars`), tekrar sayısı, medyan
  tespit süresi, o senaryonun deneyleri (tıklanır → `#/sonuc/:id`).
- K2 `#/karsilastirma/ayrinti`: `ReportPanel`'in tam tablosu (Precision, Recall, F1, Yanlış alarm, AUROC,
  Top-1, Top-3, medyan tespit, tespit edilen deney), ablasyon tabloları, kapsam dışı deneyler ve nedenleri,
  CSV/JSON indirme, yöntem notları.
- `/study/report` 422 dönerse boş durum: "Karşılaştırma için tamamlanmış deney gerekli".

---

### 5.6 Asistan

Sohbet mantığı aynen (`StudyChat`: oturum belleği, model seçimi, bağlantı sınama, 30 sn zaman aşımı).
Görsel yenileme: baloncuklar, yazıyor animasyonu (3 nokta), büyük öneri çipleri ("Bu deneyde ne oldu?",
"İlk aday neden bu servis?", "Veri eksik mi?"), üstte hangi deney/model/dakika hakkında konuşulduğunu
gösteren küçük bağlam çipi (tıklanınca deney seçici). AI bağlantısı ve model ayarları dişli ikonlu
popup'a taşınır. AI yapılandırılmamışsa sade boş durum + `BASLA.md` yönlendirmesi.

---

## 6. Kod mimarisi

```
rootlens/frontend/
  vite.config.js              YENİ: react eklentisi + geliştirme vekili (/api → http://localhost:8002)
  src/
    main.jsx                  yalnız başlatma
    App.jsx                   kabuk, menü, mod seçimi (varsayılan | lab | preview), yönlendirme
    api.js                    request() (zaman aşımları aynen), uç nokta sarmalayıcıları
    state/StudyContext.jsx    deney listesi + seçili deney yoklaması (4 sn, mutationVersion koruması aynen),
                              seçili model, seçili dakika, eylemler (start/apply-fault/fault/stop/check)
    hooks/                    useHashRoute, useDashboard (15 sn), useReport, useSources (önbellekli),
                              useCountUp, useReducedMotion, useInView
    lib/labels.js             services, presets, serviceNames, methods, roles, sade sözlük
    lib/grade.js              valClass, summaryCells, kazanan/eşitlik hesapları
    lib/format.js             tarih/saat/yüzde/sayı biçimleyiciler
    lib/derive.js             run → hikâye adımları, cevap (ilk aday, eşitlik, doğru mu), ısı haritası verisi
    ui/                       Card, Modal, Button, Chip, Badge, Icon, Segmented, Stepper, Skeleton,
                              EmptyState, Banner, InfoDot
    charts/                   Donut, Ring, Bars, GroupedBars, LineChart, HeatGrid, DotStrip, ServiceMap,
                              FlowDiagram, Legend
    pages/                    Home, HowItWorks, Experiment, Results, Compare, Assistant,
                              ResultsDetail, CompareDetail, HowItWorksDetail
    modals/                   ServiceModal, ModelModal, MinuteModal, StepModal, ScenarioModal, SourceModal,
                              RunPickerModal, AssistantSettingsModal, ConfirmModal
    lab/                      LabApp (+ yerel sohbet) — AnalysisPanel/Investigation'ın yeni bileşenlerle hali
    styles/                   tokens.css, base.css, layout.css, components.css, charts.css, motion.css
```

İlkeler:
- **Önce taşı, sonra boya.** Mantığı (`request`, yoklama, `summaryCells`, `valClass`, `runLabel`,
  `conditionTitle`, `ScoreChart`/`ServiceGraph` hesapları) davranışı değiştirmeden `lib/`, `state/`,
  `charts/` altına taşı; görseli sonra yenile.
- Grafik bileşenleri saf ve veri odaklıdır (`<Donut data=[{label,value,tone}] />`); API bilgisi taşımaz.
  Her grafik `role="img"` + anlamlı `aria-label`, altında/yanında yazılı değer taşır.
- `Modal`: yerleşik `<dialog>` + `showModal()`; odak tuzağı ve Escape tarayıcıdan gelir; arka plana
  tıklayınca kapanır; açılırken odağı başlığa, kapanınca tetikleyen düğmeye verir.
- Tüm renk/aralık/yarıçap/süre değerleri `tokens.css` değişkenlerinden gelir; bileşenlerde sabit hex yok.
  Durum renkleri (iyi/orta/zayıf/gri) koyu zeminde en az 4.5:1 karşıtlık sağlar.
- Eski `styles.css`, `study.css`, `investigation.css`, `StudyPanel.jsx`, `AnalysisPanel.jsx`,
  `Investigation.jsx` iş bitince silinir; `main.jsx`'teki ölü bileşenler taşınmaz, silinir
  (`ConnectionForm` dahil — menüden bilerek kaldırılmıştı).
- Tek dosya 300 satırı geçmesin; tek satıra sıkıştırılmış JSX (bugünkü `StudyPanel` tarzı) yazma.

---

## 7. Aşamalar

Her aşama sonunda: `npm run build` ve `npm run build:live` hatasız; tarayıcı konsolunda hata yok; ilgili
ekranın 1440px ve 390px ekran görüntüsünü alıp kendin incele.

**Aşama 0 — Hazırlık**
1. `rootlens/frontend` içinde `npm ci`. `vite.config.js` ekle (react eklentisi + `/api` vekili; vekil
   `/api` önekini silerek `http://localhost:8002`'ye iletir). Yapılandırma üç derleme modunu bozmamalı.
2. Canlı paneli **bozmadan** geliştir: `rootlens-dashboard` konteyneri 5173'te çalışmaya devam etsin;
   geliştirme sunucusunu 5174'te aç: `VITE_ANALYZER_URL=/api npx vite --port 5174`
   (analiz servisi CORS'ta yalnız 5173'e izin verir; vekil bunu aşar. PowerShell'de
   `$env:VITE_ANALYZER_URL='/api'`).
3. Mevcut ekranların ekran görüntülerini "önce" olarak geçici klasöre kaydet.

**Aşama 1 — Temel** · `styles/tokens.css` + `base.css` + `motion.css`; `ui/*`; `charts/*` (Donut, Ring,
Bars, GroupedBars, LineChart, HeatGrid, DotStrip); `api.js`, `lib/*`, `hooks/*`, `state/StudyContext`;
`App.jsx` kabuğu + hash yönlendirici + yeni menü. Sayfalar şimdilik boş iskelet.
*Kabul:* 6 menü öğesi geziliyor, geri tuşu çalışıyor, yoklama tek yerden yapılıyor, grafik bileşenleri
gerçek veriyle geçici bir deneme sayfasında doğru çiziliyor ve animasyon yalnız ilk çizimde oynuyor.

**Aşama 2 — Nasıl çalışır? + Özet** · `FlowDiagram`, `ServiceMap`, kutu popup'ları, `HowItWorksDetail`;
Özet kartları.
*Kabul:* Bir kaynak ulaşılamazken (isteği Playwright ile taklit et) ilgili ok durgun ve kutu ✖; deney
seçince şemadaki sayılar o deneyin `windows[].collection.counts` toplamıyla aynı; Özet'teki pasta toplamı
`/study/runs` (iptal hariç) sayısına eşit.

**Aşama 3 — Sonuç + popup'lar + ayrıntı sayfası** · 5.3'ün tamamı.
*Kabul:* Aynı deney için eski panelde görülen her sayı yeni panelde K0/K1/K2'den birinde bulunuyor
(Aşama 0 ekran görüntüleriyle karşılaştır); normal deney, eşit puan, arıza ölçülmemiş ve geç kayıt
`pending` durumları doğru rozetleri gösteriyor.

**Aşama 4 — Deney sihirbazı** · 5.4. Eylem düğmelerine canlı sistemde **basma**; `POST` isteklerini
Playwright `route` ile sahte yanıtlayarak tüm aşamaları (`baseline`, `ready`, `fault`, `complete`,
`expired`, elle `latency`, 409 hatası) görüntüle.
*Kabul:* Bugünkü tüm koşullu durumlar (5.4 "Korunacak durumlar") karşılanıyor; "Başlat" düğmesinin
etkinleşme koşulu değişmemiş.

**Aşama 5 — Karşılaştırma + ayrıntı** · 5.5.
*Kabul:* Isı haritası değerleri `/study/report` ile, çubuklar `/study/sources` ile birebir; CSV/JSON
indirme bağlantıları çalışıyor.

**Aşama 6 — Asistan** · 5.6. Seçili deney/model/dakika bağlamı sohbete aynen gidiyor (istek gövdesini
kontrol et).

**Aşama 7 — `lab` ve `preview` modları** · `lab/LabApp`: aynı kabuk, aynı `ui/` ve `charts/` bileşenleri.
Sonuç ekranı 5.3 bileşenlerini yeniden kullanır (`result` şekli aynı: `windows`, `time_buckets`,
`evaluation`). Deney kurulumu (servis + senaryo seçimi, canlı ilerleme, zaman aralığı formu, etiket ekleme)
ve yerel açıklamalı sohbet korunur.
*Kabul:* `npm run build:preview` ve `npm run build:live` çıktıları açılıyor; `preview.cmd` ile örnek ödeme
deneyi baştan sona görüntüleniyor.

**Aşama 8 — Cila ve teslim**
1. Duyarlılık: 390 / 768 / 1280 / 1920px; yatay taşma yok; alt sekme çubuğu dokunmatik hedefleri ≥ 44px.
2. Erişilebilirlik: klavyeyle tüm kart ve popup'lar; görünür odak halkası; `prefers-reduced-motion`.
3. Boş / yükleniyor / hata durumlarının hepsi tasarlanmış (iskelet, boş durum, bant).
4. Eski dosyaları sil; kullanılmayan CSS kalmasın.
5. `rootlens/tests/ui_smoke.py`'yi yeni arayüze göre **yeniden yaz** (salt okunur kalır): menü öğeleri,
   Özet kartları, şema kutuları, bir popup açıp kapama, Sonuç'ta 3 model karnesi + ısı haritası + pasta,
   ayrıntı sayfasında tablo, 390px taşma yok, API kesilince anlaşılır bant, konsol hatası yok.
6. Rehberlerde eski ekran/menü adlarını ara ve güncelle: `README.md`, `BASLA.md`, `DEMO_AKISI.md`,
   `HOCA_ANLATIM.md`, `ARA_SUNUM_REHBERI.md`, `rootlens/README.md` (aranacaklar: "Sonuçlar", "Kaynak durumu",
   "Analiz asistanı", "Tüm deneyler", "Ayrıntılı tablo", "Kaynak servis").
7. Canlıya alma (yalnız panel konteyneri; analiz servisine dokunmaz):
   `astronomy-shop` klasöründe
   `docker compose -f compose.rootlens.yaml up -d --build --no-deps rootlens-dashboard`
   Ardından `http://localhost:5173` üzerinde `ui_smoke.py` çalıştır.
8. `docker build --target verify -t rootlens-ui-check rootlens/frontend` geçmeli (`TESTLER.cmd`'nin
   arayüz adımı).

---

## 8. Bitti sayılma ölçütü

- [ ] Her K0 ekranı 5 saniyede anlaşılıyor: tek soru, büyük görsel, ≤ 8 kelimelik cümle; K0'da tablo ve
      teknik terim yok.
- [ ] "Nasıl çalışır?" şeması verinin kaynağını, yolunu ve sonucunu tek bakışta gösteriyor; her kutu
      tıklanıyor ve gerçek sayı gösteriyor.
- [ ] Her kart → popup → ayrıntı sayfası zinciri çalışıyor; eski paneldeki her bilgi bir katmanda mevcut.
- [ ] Pasta, halka, çubuk, ısı haritası, çizgi ve servis haritası gerçek API verisiyle doğru.
- [ ] Animasyonlar akıcı, yoklamada tekrar oynamıyor, `prefers-reduced-motion`'a uyuyor.
- [ ] Dürüstlük kuralları (Bölüm 4) korunmuş; hiçbir eksik veri başarı gibi görünmüyor.
- [ ] Üç derleme modu, `verify` Docker hedefi ve yeni `ui_smoke.py` geçiyor.
- [ ] Backend'de ve `astronomy-shop/` altında hiçbir dosya değişmedi; canlı deney etkilenmedi.

## 9. Teslimde raporlanacaklar

Değişen/silinen dosyaların listesi, her sayfanın 1440px ve 390px ekran görüntüsü, `ui_smoke.py` çıktısı,
bilinçli olarak yapılmayan veya ertelenen her şey ve nedeni.
