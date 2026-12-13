# RootLens V16 — bilimsel karşılaştırma, yeni senaryolar ve sunum hazırlığı

Tarih: 14 Kasım 2026. V15 üzerine. Git: `git log v15-calisan..HEAD`. Ölçülmüş tüm sonuçlar `deneyler/OZET.md` dosyasındadır; bu belgedeki sayılar oradan alınır.

## ✅ DURUM: TAMAMLANDI (14.11.2026 19:06)

Kod, testler ve gerçek deneyler tamamlandı. Analiz sürümü `v16.3-telemetry-absence` (donduruldu). Git etiketi: `v16-final`.

**Rapora alınan gerçek Astronomy deneyleri** (toplam 22; dışlananların nedeni `deneyler/rapor.json`):

| Senaryo | Tekrar |
|---|---|
| Kargo 5 sn gecikme | 3 |
| Normal çalışma (arıza yok) | 3 |
| Reklam yüksek CPU (kaynak darboğazı) | 2 |
| Sepet %100 hata | 3 |
| Ödeme %100 hata | 3 |
| Ödeme %100 · yüksek yük (40 kullanıcı) | 1 |
| Ödeme %25 hata (şiddet) | 1 |
| Ödeme erişilemez (servis çökmesi) | 3 |
| Ödeme yavaşlatma (500 ms netem) | 3 |

Ek olarak yerel lab: payment/order × slow/down × 3 tekrar (12 deney).

**Tüm deneyler birlikte** (22 deney, 321 ortak servis-pencere):

| Yöntem | F1 | Yanlış alarm | AUROC | Kök neden Top-1 |
|---|---|---|---|---|
| Metrik | %55,0 | %19,3 | %77,9 | %21,1 |
| Log | %67,4 | %0,8 | %74,2 | %47,4 |
| Trace | %55,5 | %15,9 | %81,1 | %47,4 |
| **Birleşik** | %69,6 | %11,7 | %84,9 | %43,9 |
| **SVM** | %64,1 | %18,6 | %91,5 | %56,1 |

**Ablasyon** (üç kaynağın da ölçüldüğü 321 pencere):

| Kaynaklar | F1 |
|---|---|
| Metrik | %55,0 |
| Log | %67,4 |
| Trace | %55,5 |
| Metrik+Log | %67,2 |
| Metrik+Trace | %61,7 |
| Log+Trace | %65,0 |
| **Birleşik** | %69,6 |

Doğrulama: 144 analyzer testi, iki arayüz derlemesi, 18/18 tarayıcı kontrolü, `BASLAT`/`KONTROL`/`AI-KONTROL` geçti.

Bilinçli olarak yapılmayanlar: hiperparametrelerin ayrı doğrulama setiyle seçimi; çökmede kök neden ayrımı (denendi, geri alındı); tez ve makale. Onay bekleyen: `OPENSEARCH-TEMIZLE.cmd`.

### Bilinen sınırlar (sunumda dürüstçe söylenmeli)

- **Kaynak sayısı arttıkça başarı düzenli artmıyor.** Birleşik (M+L+T) en yüksek F1'e sahip (%69,6) ve yanlış alarmı düşük (%11,7). Ama tek başına Log (%67,4) iki kaynaklı Metrik+Trace'ten (%61,7) iyi; Log'un yanlış alarmı en düşük (%0,8) ama gecikme senaryolarında hiç tespit edemiyor. Sunumda "üç kaynak her zaman daha iyi" denmemeli; "birleşik en dengeli, ama kazanç senaryoya bağlı" denmeli.
- **Tekrar sayıları eşit değil.** Yüksek yük ve ödeme %25 hata birer tekrarla, reklam CPU iki tekrarla ölçüldü; diğer ana senaryolar üçer tekrar. Bu iki ek senaryo "ön sonuç" olarak sunulmalı, genelleme yapılmamalı.
- Tüm deneyler aynı bilgisayarda ve aynı yük üretecinde yapıldı; hata payları (güven aralıkları) hesaplanmadı.

- **Sepet:** Bu Astronomy sürümünde arıza, hata yerine sipariş trafiğini durduruyor; sepet hedefi zayıf yakalanıyor.
- **Kargo:** Yalnız ABD dışı siparişlerin (~%11) gecikmesi etkileniyor; yanlış alarm yüksek.
- **Servis çökmesi:** Tespit %100, ama kök neden olarak hataları taşıyan checkout öne çıkıyor.
- **Metrik ve trace:** Span-metrics kullanan servislerde metrik ve trace aynı izlerden türer.

### Yeniden başlatma

Docker Desktop → `BASLAT.cmd` → 3 dk sonra `KONTROL.cmd` ve `AI-KONTROL.cmd`. Demo: `DEMO_AKISI.md`.

## Sistemde kim neyi yapıyor?

| Adım | Bileşen | Ne yapar |
|---|---|---|
| Veri | OpenTelemetry Collector | Servislerden metrik, log ve trace toplar. Prometheus, OpenSearch ve Jaeger'a yazar. |
| Toplama | Analyzer (`week5.py`) | Her 60 sn'lik pencere için üç kaynaktan servis bazında gerçek kayıtları çeker. |
| Anomali tespiti | Eşik yöntemleri (`analysis.py`) | Her servis/sinyal için normal pencerelerin medyanı + değişkenlik payı. Skor > 1 ise anomali. Metrik, Log, Trace tek tek; Birleşik = kaynak skorlarının ortalaması. |
| Anomali tespiti | One-Class SVM (`novelty.py`) | Servis başına normal pencerelerden RBF sınırı öğrenir. Sınır yalnız normal veriyle kalibre edilir. |
| Kök neden | RCA sıralaması (`analysis.rank_services`) | Anormal servisleri sapma skoruna göre sıralar. Trace çağrı grafiği varsa çağrılan (alt) servisi öne alır, onu çağıran anormal servisi **etkilenen** sayar. |
| Açıklama | Gemini | Yalnız sunucuda hesaplanmış özeti açıklar: Sonuç / Kanıt / Etkilenen servisler / Önerilen kontroller / Sınırlar. Skor ve sıralama üretmez; ham log ve trace almaz. |

## Yeni özellikler

- **Ablasyon:** Metrik+Log, Metrik+Trace, Log+Trace ve M+L+T. Yalnız üç kaynağın da ölçüldüğü aynı pencerelerde karşılaştırılır; eksik kaynak bir kombinasyonu iyi ya da kötü göstermez.
- **AUROC / AUPRC:** Eşikten bağımsız ayırt etme gücü. Eşit skorlar yarım sayılır.
- **ROC eğrisi ve eşik taraması:** `tools/export_results.py` ile üretilir.
- **Analiz süresi:** Deney başına ve aşama bazında ölçülür (özellik çıkarımı, eşik, SVM eğitimi/puanlama, RCA).
- **Kök neden / etkilenen ayrımı:** Rol rozetleri; Gemini kanıtında `role` alanı.
- **Yeni senaryolar:**
  - Normal çalışma (yanlış alarm ölçümü).
  - Ödeme yavaşlatma: `tc netem` ile 500 ms gecikme (`ODEME-YAVASLAT.cmd` / `ODEME-NORMAL.cmd`).
  - Ödeme erişilemez (`paymentUnreachable`): servis çökmesi benzetimi.
  - Reklam CPU darboğazı (`adHighCpu`).
  - Yüksek yük: 40 kullanıcı.
  - Ödeme %25 hata (şiddet).
- **Analiz sürümleme:** Tamamlanmış deneyler, analyzer açılışında güncel analiz koduyla yeniden hesaplanır. Ham pencere verisi değişmez. Gerçek zamanlı ölçülmüş tespit süreleri korunur. Yalnız yeni yöntemler için pencere sonu + 20 sn formülü kullanılır.
- **Panel:**
  - zaman içinde anomali skoru grafiği (arıza aralığı ve eşik çizgisiyle)
  - rol rozetleri
  - ablasyon tablosu
  - rapor çubuk grafikleri
  - AUROC sütunu
  - analiz süresi
- **Araçlar:**
  - `tools/run_queue.py`: tekrarlı deney kuyruğu; netem gecikmesini ve yük ayarını her durumda geri alır.
  - `tools/export_results.py`: rapor, CSV, arşiv, SVG grafikler, OZET.md.
  - `tests/ui_smoke.py`: tarayıcı testi; API kesintisi hata durumu dahil.

## Düzeltilen hatalar

| Sorun | Kök neden | Düzeltme |
|---|---|---|
| Kargo servisinin logları hiç görünmüyordu | Rust log köprüsü kayda olay zamanı koymuyor; OpenSearch `@timestamp`'i 1970 yazıyordu | Collector'da yalnız zaman eksikse `observed_time` (`otelcol-config.yml`). Kargo artık 3/3 kaynakta. |
| Gemini ödeme hata deneyinde yavaşlatma betiğini öneriyordu | Senaryo açıklaması varyantlar arasında paylaşılıyordu | Kanıta yalnız uygulanan mekanizma gider (`scenario_evidence`). |
| Geç kontrol tespit süresini kontrol anına yazıyordu; yeniden analiz süreleri bozabilirdi | Tespit süresi işlem anına bağlıydı | Gerçek zamanlı değer korunur. Geç veriyle ilk kez mümkün olan alarm geriye çekilmez. |
| Deney sırasında `BASLAT.cmd` | RootLens konteynerlerini yeniden oluşturur (~15 sn) | Deney kaldığı yerden devam eder. Yine de deney sürerken çalıştırılmaması önerilir. |

## Gerçek deneyler sırasında bulunan yöntem açıkları (14 Kasım gecesi)

| Gözlem (canlı) | Neden | Değişiklik | Gerçek arşivlerde etkisi |
|---|---|---|---|
| Normal senaryoda pencere kaydı `KeyError('normal')` ile duruyordu | İşlem denetimi her senaryoda hedef işlem varsayıyordu; birim testleri bu yolu kapsamıyordu | Hedef işlem yoksa "uygulanamaz"; gerçek kayıt yolunu kapsayan test eklendi | Düzeltme dağıtılınca bekleyen deneyin pencereleri geriye dönük toplandı. |
| Sepet arızası hata üretmek yerine sipariş trafiğini durdurdu (3 dk'da 4 sipariş; normalde ~45). EmptyCart çağrısı hiç görülmedi. | İstek hızı yalnız artışa karşı izleniyordu | İstek hızı iki yönlü: medyanın belirgin altına düşüş de anomali. SVM'e ikinci kez verilmez. | Yanlış alarm değişmedi. Sepette düşüş checkout'ta görüldüğü için sepet hedefi hâlâ kaçırılıyor (senaryonun sınırı). |
| Ödemeye 500 ms netem gecikmesi eklenince ödemenin kendi span'ları değişmedi (1,4 ms); yalnız checkout'un ödemeye istemci span'ı uzadı | Ağ gecikmesi servisin dışında oluşur | Trace'e "çağıranın gördüğü süre": çağıranın istemci span süresi çağrılan servise yazılır | Yavaşlatma: Trace/SVM recall 0 → %100, Top-1 0 → %100. Normal deneyde Birleşik ve Trace'te 36 pencerede +1 yanlış alarm. |
| Bir yavaşlatma deneyinde arıza açılmadan önceki kontrol dakikasında bütün sistem sarsıldı (checkout trafiği ⅓'e indi, cart 43 sn) | Ortam kaynaklı (OOM ya da yeniden başlama yok; ana makine yükü olası) | Veri atılmadı; deney olduğu gibi rapora girer | O deneyin yanlış alarm sayısı yüksek görünür. Bu bir ortam olayıdır. |

| Ödeme erişilemez (`paymentUnreachable`) iken ödeme hiç span/log üretmedi; log, trace, birleşik ve SVM ödemeyi ölçemedi ("veri yetersiz") | Veri yokluğu "ölçüm yok" sayılıyordu | **Telemetri kesintisi**: normal dönemde her dakika ≥5 kayıt üreten bir servisin tamamen susması o kaynak için anomali. SVM'in girdisi kaybolursa SVM de anomali der. | Erişilemez ödeme tespiti tüm yöntemlerde %100. Diğer senaryolarda tespit, yanlış alarm ve Top-1 değişmedi. |
| Çökmede kök neden olarak hataları gösteren checkout öne çıkıyor | Çöken servisin span'ı yok, canlı çağrı grafiğinde görünmüyor | **Denendi ve geri alındı:** susan servisi normal dönem çağrı grafiğiyle öne almak | Ödeme hatasında Top-1 %100 → %22–33'e düştü: sessizlik aşağı da yayılıyor (ödeme hata verince e-posta da susar). Çökmede RCA sınırlılık olarak raporlanır. |

Analiz sürümü bu düzeltmelerden sonra `v16.3-telemetry-absence` olarak donduruldu. Tüm deneyler bu sürümle yeniden hesaplandı. Değişiklikler test etiketlerine göre eşik ayarı değildir; her biri bir arıza türünün nasıl görüldüğüne dair gözlemden çıkar ve normal deneylerde yanlış alarm etkisiyle birlikte raporlanır.

## Altyapı kararları

- **OpenSearch:**
  - JVM heap 400 MB'ın ~260 MB'ı kullanılıyor (sağlıklı). Konteynerde görünen ~980 MB'ın çoğu dosya önbelleği.
  - Bellek sınırını değiştirmek konteyneri yeniden oluşturur. Veri birimi olmadığından **tüm loglar silinir**; bu yüzden onaysız yapılmadı.
  - Önerilen güvenli adım (onayla): 9–12 Kasım günlük indekslerini silmek. Deney arşivleri RootLens veritabanında olduğu için kayıp olmaz.
- **Kargo imajı:** Upstream'in gecelik imajı da aynı log sorununu taşıyordu. 12 saat test edilmiş eski imaja dönüldü (`rootlens-backup/shipping:2026-09-19` yedeği duruyor).
- **Ajan/sohbet botu:** LLM erişimi gerektirdiği için Astronomy'nin ajan servisleri açılmadı. Yük üretecindeki `/prompt` hataları bundandır.

## Test özeti

- Analyzer: 140+ test (V15'in 128 testi korunarak).
- Arayüz: üretim ve lab derlemeleri, 18 kontrollü tarayıcı testi (mobil ve API kesintisi dahil).
- Gerçek ortam:
  - `BASLAT.cmd` çıkış 0
  - KONTROL: ödeme, sepet, reklam ve kargo 3/3 kaynak
  - AI-KONTROL geçti
  - yedek model canlıda doğrulandı (3.8-flash → flash-lite)
  - API anahtarı durum yanıtında yok
- Deneyler ve tekrar sayıları: `deneyler/OZET.md`.
