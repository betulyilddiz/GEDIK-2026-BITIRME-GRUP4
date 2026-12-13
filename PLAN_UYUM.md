# Grup4_Plan.docx gereksinimleri — karşılanma durumu (14 Kasım 2026, son durum)

Durum anahtarı: ✅ karşılandı ve çalışan sistemde doğrulandı · 🟡 kısmen · ❌ yapılmadı.
Tez ve makale yazımı bu çalışmanın kapsamı dışında bırakıldı (ekip kararı).

## Haftalık plan

| Hafta | Plandaki gereksinim | Durum | Kanıt / not |
|---|---|---|---|
| 1 | Topoloji, telemetri kaynakları, senaryolar; anomali ve RCA'nın ayrı problemler olarak tanımı; hipotez | ✅ | README §1–2. Anomali (pencere etiketi) ve RCA (Top-k sıralama) ayrı ölçülür. |
| 1 | Kod deposu, deney günlüğü, veri saklama | ✅ | Yerel git deposu ve etiketler (`v15-calisan`). Deney günlüğü SQLite + `rootlens/tools/run_queue.py` günlüğü. |
| 2–3 | Literatür matrisi, araştırma boşluğu, baseline stratejileri | 🟡 | `RootLens_Literatur_Taramasi.xlsx` var. Baseline'lar (tek kaynak, basit füzyon, ML) kodda. Yazılı bölüm tezde. |
| 4 | Test ortamı, ortak zaman çizelgesi, servis eşleme, fault injection | ✅ | Astronomy Shop (28 konteyner), 60 sn hizalı pencereler. Arıza: bayrak + `tc netem`. |
| 4 | Eğitim/doğrulama/test ayrımı, zaman sızıntısı önleme | 🟡 | Referans pencereler her zaman test penceresinden önce; etiketler modele girmez (testlerle korunur). Ayrı **doğrulama** seti yok (bkz. Hafta 7). |
| 5 | Telemetri toplama, ortak kayıt şeması, veri bütünlüğü, eşik baseline'ı | ✅ | Üç kaynak, kaynak/kapsam denetimi, eksik veri "normal" sayılmaz. |
| 6 | Ön işleme, pencereleme, log/trace özellikleri, zaman-servis hizalama, etiket sözlüğü | ✅ | Log: hata/uyarı oranı, sayım. Trace: gelen istek medyan süresi, hata oranı, çağrı ilişkileri. Kontrol: tüm servisler normal; arıza: yalnız hedef. |
| 7 | Tek kaynaklı baseline'lar + çok kaynaklı yöntem | ✅ | Metrik, Log, Trace, Birleşik (M+L+T), One-Class SVM; ablasyon için iki kaynaklı çiftler. |
| 7 | Pencere/eşik/hiperparametrelerin **doğrulama verisiyle** ayarı | ❌ | `nu=0.10`, eşik payları önceden sabitlendi; test etiketlerine göre ayarlanmadı. Ayrı doğrulama ayarı yapılmadı; sınırlılık olarak raporlanmalı. |
| 7 | Precision/Recall/F1, yanlış alarm | ✅ | Her deney ve tekrarlı rapor. |
| 8 | Trace'ten bağımlılık, sıralama, Top-1/Top-k, farklı arıza türlerinde uçtan uca | ✅ | Çağrı grafiği, kök neden/etkilenen rolleri, Top-1/Top-3/MRR. Ödeme hata/yavaşlama/erişilemezlik, sepet, kargo, reklam CPU, normal. |
| 9 | Tek vs çok kaynak aynı senaryolarda | ✅ | Ortak pencerelerde karşılaştırma + ablasyon (`deneyler/OZET.md`). |
| 9 | Yanlış alarm / kaçırma / yanlış kök neden örneklerinin sınıflandırılması | 🟡 | Ekranda pencere bazında görünür (TP/FP/FN, rol, sıra). Ayrı hata taksonomisi raporu yazılmadı. |
| 9 | Deney konfigürasyonunun dondurulması, tekrarlanabilir betikler | ✅ | Politika `spanmetrics_empty_trace_aware_v6`, analiz `v16`. `tools/run_queue.py`, `tools/export_results.py`. |
| 10 | P/R/F1, AUROC/AUPRC, tespit gecikmesi | ✅ | AUROC/AUPRC skorlardan; tespit süresi arıza onayından ilk alarma. |
| 10 | RCA Top-1/Top-k, arıza türüne göre farklar | ✅ | Koşul bazında tablolar ve grafikler. |
| 10 | Yanlış alarm ile hassasiyet arasındaki trade-off | 🟡 | AUROC eşikten bağımsız ayırt etme gücünü verir. Eşik taraması (ROC eğrisi çizimi) yapılmadı. |
| 11 | Farklı yük seviyeleri | ✅ | 20 ve 40 kullanıcı; 40 kullanıcıyla 1 ödeme deneyi. |
| 11 | Gecikme, servis çökmesi, hata oranı artışı, kaynak darboğazı | ✅ | Yavaşlatma ×3, çökme ×3, CPU darboğazı ×2, %100 hata ×3. |
| 11 | Eksik telemetri / bozuk veri | ✅ | Birim testleri (kaynak düşmesi, bozuk yanıt, Jaeger 404). Ablasyon gerçek eksik kaynakları ayırır. |
| 11 | Farklı şiddetlerde tespit süresi ve RCA | ✅ | Ödeme %100 ×3, %25 ×1. |
| 12 | Uçtan uca sistem testleri | ✅ | 140+ birim/API testi, Docker lab 4 senaryo × 3, gerçek Astronomy deneyleri, tarayıcı duman testi, BASLAT/KONTROL/AI-KONTROL. |
| 12 | Mimari, servis grafikleri, zaman serileri, vaka ekranları | ✅ | Panel: anomali skor grafiği, çağrı grafiği, roller, karşılaştırma; SVG grafikler. |
| 12–14 | Rapor/tez, makale, dergi gönderimi | ❌ | Kapsam dışı (ekip kararı). |
| 13 | Final demo/fault injection senaryosu ve prova | ✅ | `DEMO_AKISI.md`, yedek arşiv sonuçları, 90 sn'lik lab yedeği. |

## Plan notları

| Not | Durum |
|---|---|
| Zaman sızıntısı yok | ✅ Referans pencereler testten önce; etiketler eğitim ve sıralamada kullanılmaz (test `test_analysis` tekrar hesaplamada skorların aynı kaldığını doğrular). |
| Tek kaynaklı baseline'larla karşılaştırma | ✅ |
| RCA nicel (Top-k) değerlendirme | ✅ |
| Anomali ve RCA ayrı ölçülür; füzyonun katkısı ablasyonla | ✅ |
| Sürüm kontrolü | ✅ Yerel git. Uzak depoya (GitHub) gönderim ekipçe yapılmalı. |
| Üretken yapay zekâ beyanı | 🟡 Gemini'nin rolü belgelendi (yalnız açıklama). Akademik beyan metni tezde yazılmalı. |

## 15 Kasım'a yetişmeyecek veya bilinçli olarak dışarıda bırakılanlar

1. Hiperparametrelerin ayrı doğrulama verisiyle seçimi (ek deney seti ve protokol gerekir).
2. ROC eğrisi / eşik taraması grafiği (veriler hazır, çizim yapılmadı).
3. Hata taksonomisi raporu (yanlış alarm ve kaçırmaların türlerine göre sınıflandırılması).
4. Tez, makale ve dergi gönderimi.
