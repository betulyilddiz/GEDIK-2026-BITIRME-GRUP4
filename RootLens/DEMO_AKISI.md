# RootLens — canlı demo akışı (19 Kasım, 15 dakika)

Gösterilecek akış: **normal sistem → kontrollü arıza → telemetri → anomali tespiti → kök neden analizi → Gemini açıklaması → tek kaynak / birleşik karşılaştırması**.

## Sunumdan önce (en geç 30 dakika önce)

1. Hazırlık:
   - Şarj kablosunu tak.
   - Windows güç ayarında **uykuyu kapat**. Bilgisayar uyursa telemetri o süre boyunca boş kalır.
   - Docker Desktop'ı aç.
2. Proje klasöründe `BASLAT.cmd` çalıştır. Adresler yazılınca pencereyi kapatabilirsin; konteynerler çalışmaya devam eder.
3. 3 dakika bekle (trafik otursun). Sonra `KONTROL.cmd` çalıştır: ödeme için `all_sources_observed: true` ve **exit 0** görmelisin.
4. `AI-KONTROL.cmd` çalıştır: `live_request: passed` görmelisin.
5. İsteğe bağlı: `python rootlens/tests/ui_smoke.py ui-kontrol`. Tüm kontroller "OK" olmalı.
6. http://localhost:8080/feature sayfasında hiçbir arıza açık olmamalı.

## Demo öncesi son 10 dakika: normal ölçümü başlat

Normal ölçüm 6 referans + 1 kontrol dakikası sürer (~8 dakika). Bu yüzden sunumdan **10 dakika önce** başlat:

1. http://localhost:5173 → **Deney** → **Ödeme** → ayar **%100 hata**.
2. **1. Canlı veriyi kontrol et**: "Veri hazır" yazmalı.
3. **2. Normal ölçümü başlat**.

Referans 15 dakika geçerlidir. Süre dolarsa ekran "eski referans" der ve yeniden başlatman gerekir.

## Sunum sırasında

| Dakika | Ne gösterilir | Ne söylenir |
|---|---|---|
| 0–2 | Mimari slaytı | Astronomy Shop → OpenTelemetry → Prometheus/OpenSearch/Jaeger → Analyzer → Dashboard. Üç kaynak aynı sisteme üç açıdan bakar. |
| 2–3 | **Deney** ekranı: "Normal ölçüm hazır" | Model 6 dakikalık normal davranışı öğrendi (SVM ve eşikler). Etiket modele verilmez. |
| 3 | **Arızayı aç** → "Arıza açık" bandı | RootLens Astronomy'nin kendi arıza ayarını açtı ve geri okuyarak doğruladı. |
| 3–9 | Beklerken: **Nasıl çalışır?** şeması (verinin yolu, kutulara tıkla), ardından arşiv sonuçları (aşağıda) | 2 dk geçiş + 3 arıza dakikası + 20 sn veri bekleme. Bu bekleme Prometheus'un 2 dakikalık hız penceresinden kaynaklanır. |
| 9–11 | **Sonuç**: hikâye şeridi, “Bu sonuç nereden geldi?”, arızanın kaynağı, servis haritası (Ödeme kutusuna tıkla: verisinin yolculuğu) | "Kök neden adayı: Ödeme. Checkout ve frontend **etkilenen**: ödeme hatasını yukarı taşıyorlar." |
| 11–12 | **Model karneleri** → **Tüm ayrıntılar** (yöntem tablosu, ablasyon) ve **Karşılaştırma** | Metrik / Log / Trace / Birleşik / SVM aynı aralıklarda karşılaştırılır. |
| 12–14 | **Asistan**: "Sorun ne, kök neden hangisi, ne yapmalıyım?" | Anomaliyi SVM/eşikler bulur, kök nedeni çağrı grafiği sıralar; Gemini yalnız açıklar. Yanıtın altında kullanılan model yazar. |
| 14–15 | Arızanın otomatik kapandığı ("✓ kapalı doğrulandı") ve `deneyler/OZET.md` | Tekrarlı deney sonuçları, sınırlar. |

## Yedekler

- **Gösterilecek hazır arşiv deneyleri (V16 analiziyle, 14 Kasım):**
  - Ödeme %100 hata: `55fa3864`, `1c1bf616`, `48f7ff56` (yüksek yükte: `cee485b4`)
  - Ödeme yavaşlatma: `439cc33d` (kontrol penceresi temiz)
  - Normal çalışma: `bb28de12`
  - **Sonuç** ekranının üstündeki deney seçicide tarihleriyle görünür.
- **Deney sürerken `BASLAT.cmd` çalıştırma.** RootLens konteynerlerini ~15 sn yeniden başlatır; deney kaldığı yerden sürer, ama sunumda gereksiz risk olur.
- **Canlı arıza bitmeden süre dolarsa:**
  - **Sonuç** ekranındaki deney seçiciden önceden tamamlanmış bir ödeme deneyi seç.
  - Arşiv olduğunu söyle.
  - Tüm ölçülmüş sonuçlar ve grafikler `deneyler/` klasöründedir (`OZET.md`, `grafikler/*.svg`).
- **Astronomy açılmazsa (90 saniyelik yedek demo):**
  1. `docker compose -f rootlens/docker-compose.yml up -d` çalıştır.
  2. http://127.0.0.1:8013 adresini aç.
  3. Ödeme · yanıt gecikmesi senaryosunu başlat.
  4. Gerçek order → payment HTTP çağrılarıyla ~90 sn'de sonuç verir.
- **Gemini yanıt vermezse:**
  - Sistem otomatik olarak hızlı modele geçer.
  - O da olmazsa ekrandaki hata mesajını göster. Tespit ve kök neden zaten AI'sız hesaplanır.

## Sık sorulabilecek sorular

- **"Arızayı siz açtınız, model bunu biliyor mu?"**
  - Hayır. Hedef servis yalnız değerlendirme etiketidir.
  - Model ve eşikler yalnız arızadan önceki normal pencerelerden öğrenir.
- **"Etkilenen servis ile kök neden nasıl ayrılıyor?"**
  - Trace'lerde çağıran → çağrılan ilişkisi çıkarılır.
  - İki anormal servisten çağrılan (alt) servis öne alınır; onu çağıran servis "etkilenen" sayılır.
- **"Üç kaynak birlikte daha mı iyi?"**
  - `deneyler/OZET.md` tablolarını göster.
  - Sonuç senaryoya göre değişiyor. Örneğin sepet arızasında log ve trace tek başına zayıf, metrik ve birleşik daha iyi. Dürüstçe anlat.
- **"Gemini ne yapıyor?"**
  - Sunucuda hesaplanmış özet ölçümleri Türkçe açıklar: sonuç / kanıt / etkilenen servisler / önerilen kontroller / sınırlar.
  - Skoru ve sıralamayı değiştirmez. Ham log ve trace göndermez.
