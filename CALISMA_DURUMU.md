# RootLens geliştirme: çalışma durumu

Bu dosya, oturum kesilirse kaldığı yerden devam edebilmek için tutulur. Her aşama bitince güncellenir.

## Kontrol noktaları
- Git: dal `gelistirme-v18`, etiket `kontrol-noktasi-2026-12-01` (öncesi: `main` 5a45880).
- Veritabanı yedeği: `deneyler/yedek/rootlens-2026-12-01-oncesi.db` (32 deney, 308 pencere; git dışı).

## Kararlar
- Donanım: 15 GB RAM, 8 çekirdek, Docker 9,7 GB. Astronomy Shop ~4,5 GB → **ikinci yalıtılmış ortam sığmaz**. Hatalar sırayla, veri toplama ve analiz paralel.
- Ana model: Autoencoder (25 deneyde F1 %65,5, yanlış alarm %12,5). Diğerleri modüler eklenir.

## Aşamalar
| # | İş | Durum |
|---|---|---|
| 0 | Kontrol noktası, kaynak kontrolü | bitti |
| 1 | Backend incelemesi (model, sızıntı, RCA, metrikler, etiketler) | bitti |
| 2 | Kalıcı deney verisi + ham telemetri uç noktaları | bitti (telemetry.py, fault-stats, by_run) |
| 3 | Başarı hesapları (TP/FP/TN/FN, precision, recall, F1, accuracy, yanlış alarm, Top-k, tespit süresi) | bitti (accuracy, precision, by_run) |
| 4 | Kök neden algoritması ve kanıtlar | bitti (puan parçaları + Autoencoder açıklaması) |
| 5 | Backend deney kuyruğu (kalıcı, devam, güvenli temizlik, ilerleme/ETA) | bitti (experiment_queue.py, 7 test) |
| 6 | Arayüz: 5 bölüm | bitti (Genel Bakış+bağımlılık haritası, Servisler ve Telemetri canlı metrik/iz, Lab+kuyruk, Analiz puan dökümü, Başarı tıklanabilir); Playwright 45 kontrol geçti |
| 7 | Gerçek deneyler (kuyruk ile) | SÜRÜYOR: kuyruk bd490360, 36 deney (12 senaryo x3), ~11,7 saat; başlangıç 2026-12-01 00:24 |
| 8 | Testler, ekran görüntüleri | backend 166 + kuyruk/açıklanabilirlik geçti; arayüz smoke geçti; kuyruk bitince bütün senaryo testleri yeniden |
| 9 | README, GELISTIRME_VE_DENEY_RAPORU.md, sunum özeti | bekliyor |

## Notlar
(Aşama sırasında bulunan sorunlar buraya yazılır.)
- Kuyruk çalışırken analyzer konteynerini YENİDEN BAŞLATMA (kuyruk durumu kalıcıdır ama deney bölünür). Ön yüz ayrı konteynerdir, güvenle yenilenebilir.
- Gecikme (latency) senaryosu elle: kuyruğa alınamaz, kuyruk bitince tools/run_queue.py benzeri ile ayrıca koşulacak.
- Kuyruk durumu: GET localhost:8002/queue. Durdurma: POST /queue/stop (arızalar temizlenir).
- Yedek commit: 80fa3c3 (kuyruk, açıklanabilirlik, telemetri uçları).
- SIRADAKİ: kuyruk bitince (≈ 2026-12-01 12:00) gecikme senaryosu elle, sonra GELISTIRME_VE_DENEY_RAPORU.md, README güncellemesi, sunum özeti. Kuyruk sonucu eksik kalan deneyleri raporda dürüstçe belirt.
