# RootLens — buradan başla

RootLens, çalışan Astronomy Shop servislerinden metrik, log ve çağrı izi toplar. Normal davranıştan sapmayı tespit eder ve sorunun başladığı servis için adayları sıralar. Trafiği demo yük üreteci oluşturur; gerçek müşteri işlemi değildir.

Bu klasör doğrudan çalıştırılır; eski sürümlerin üzerine kopyalama betiği yoktur. Son değişiklikler ve doğrulama sonuçları: `V16_NOTLARI.md`.

## Çalıştırma

1. Docker Desktop'ı aç ve hazır olmasını bekle.
2. ZIP'i yeni bir klasöre çıkar. `BASLAT.cmd`, `rootlens` ve `astronomy-shop` bulunan klasörde terminal aç.
3. ` .\BASLAT.cmd ` çalıştır. Bu klasördeki `.env` dosyasında `GEMINI_API_KEY` varsa AI açıklaması da açılır. `.env` yoksa ` .\GEMINI-BASLAT.cmd ` anahtarı gizli olarak sorar. Model erişimi/kota hesaba bağlıdır.
4. İşlem bitip adresler yazılana kadar Ctrl+C yapma. http://localhost:5173 aç, Ctrl+F5 yap.

Varsayılan Gemini modeli `gemini-3.5-flash-lite` (13 Kasım ölçümü: ~1 sn yanıt). `gemini-3.8-flash` aynı anahtarla 503 "yoğunluk" veya 45 sn+ zaman aşımı verdi; bu yüzden seçilen model yanıt vermezse RootLens aynı istekte otomatik olarak flash-lite'a geçer ve yanıtın altında gerçekten kullanılan modeli yazar. Model listesi yalnız açıklamayı değiştirir; analiz puanlarını değiştirmez. Başka bir model için `.env` içindeki `GEMINI_MODEL` satırını değiştir. Anahtar model seçmez; sunucu bu kodla istek gönderir. Geçerli kodlar: https://ai.google.dev/gemini-api/docs/models

Anahtarı dosyaya, sohbete veya GitHub'a yapıştırma. Başlatıcı anahtarı sunucu ortamına aktarır; Docker yöneticisi bu ortamı görebilir. Anahtar yokken analiz çalışır, Gemini açıklaması çalışmaz.

## Önce eski deneyi kapat

Docker verileri korunur. Eski sürümden kalan açık deney yeni deneyi engelleyebilir. V10 bunu açıkça gösterir: **Eski deneyi kapat**. Kayıt silinmez. Eski sonuçlar yeni kodla geriye dönük düzeltilmez. Normal ölçüm hazırlandıktan sonra 15 dakika içinde arıza aşamasına geç; daha eski referansla yeni arızayı karşılaştırma. Toplama aşamasında bir saatten eski açık kayıt da yeniden kullanılmaz.

## Panel: dört bölüm

Soldaki menü, bir yazılımcının izleyeceği sırayı izler:

1. **Sistem:** verinin yolu (Astronomy Shop → Metrik/Prometheus, Log/OpenSearch, İz/Jaeger → RootLens) ve bütün servislerin listesi: kaç log yazdı, kaç hata var, hangisinde hata oluşturulabilir, kaç deney yapıldı. Bir servise tıklayınca o servisin **Sağlıklı** ve **Bozuk** hâli yan yana açılır (loglar, çağrı izleri, metrikler; bir log satırına tıklayınca ayrıntısı).
2. **Deney:** servisi ve hata türünü seç, **Deneyi başlat**. Veri kontrolü kendiliğinden yapılır; yaklaşık 7 dakika normal ölçümden sonra **Arızayı aç**.
3. **Analiz:** seçilen deneyde bozulan servis ile RootLens'in bulduğu kaynak, **kök neden sıralaması**, çağrı yolu, etkilenen servisler, arıza skorunun zaman çizelgesi, ilk hatalı çağrı ve bozuk loglara bağlantı.
4. **Başarı:** modelin tüm deneylerdeki başarısı ve **nasıl hesaplandığı**: alarm sayımı (yakaladı, kaçırdı, **boşuna alarm**, doğru sessiz) ve kesirli formüller; log / iz / metrik tek başına ve birlikte; her arıza türünde kök nedeni ilk sırada ve ilk üçte bulma.

Şimdilik tek model kullanılır: **Autoencoder** (25 deneyin toplamında en yüksek genel başarı %65,5 ve en az boşuna alarm %12,5). Üç modelin karşılaştırması Başarı sayfasındaki bağlantıdan açılır. Model `PRIMARY_MODEL` ile değişir (`rootlens/frontend/src/lib/labels.js`).

Tüm servislerin log gezgini (zaman aralığı, seviye, arama) `#/loglar` adresindedir.

Loglar OpenSearch'ten, çağrı izleri ve metrikler deneyle birlikte kaydedilen veriden gelir. Log mesajları yalnız bu özellikten sonra başlatılan deneylerde veritabanına da kaydedilir; OpenSearch yenilenirse eski günlerin logları silinir, bu durumda ekran bunu açıkça yazar.

“3/3 kaynak erişilebilir” yalnız bağlantıdır; hedef serviste yeterli veri veya doğru tahmin demek değildir. “Anahtar tanımlı” da Gemini yanıtı alındığı anlamına gelmez; **AI bağlantısını sına** ile kontrol et.

## Yeni deneyi adım adım çalıştır

1. http://localhost:8080/feature sayfasında test arızalarını kapat. Önceden arıza açıksa normal trafiğe dönmesi için en az iki dakika bekle. Yük üretecini çalışır tut.
2. **Deney** ekranında ilk doğrulama için **Ödeme** seç.
3. **Veri hazır mı? → Kontrol et**: seçilen servis için metrik, log ve trace bulunmalı. Eksikse deneye devam etmek yerine eksik kaynak çözülür. Veri gelmeyen servis normal sayılmaz.
4. **Deneyi başlat**: sonraki dakika sınırından itibaren 6 referans + 1 normal kontrol aralığı toplanır. Her biri 60 saniye, veri ulaşması için 20 saniye beklenir. Yaklaşık 7–9 dakika.
5. Referans ve ortak kontrol yeterliyse **Arızayı aç**. V11 yerleşik Astronomy ayarını değiştirir, API'den geri okuyarak doğrular, sonra arıza zamanını kaydeder. Deney sırasında başka bir feature ekranından ayar değiştirme.
6. İki dakika geçiş + dakika hizalamasından sonra 3 arıza aralığı toplanır. Yaklaşık 5–7 dakika. Erken “sonuç yok” görmek model başarımı değildir.
7. Bitişte **Sonucu gör**: ilk adayı, etkilenen servisleri ve gerçek gözlenen çağrıları incele. Model yanlış aday da üretebilir; bu araştırmanın ölçülen sonucudur.
8. RootLens'in otomatik açtığı arıza bitişte/durdurmada geri alınır. Ekranda kapalı olduğunun doğrulandığını gör. API erişimi yoksa uyarıyı izle ve feature sayfasından kapat. Elle uygulanan arızayı kendin kapatmalısın.
9. Tamamlanan deneyi JSON olarak indir. Sonraki koşulu ayrı deney olarak çalıştır. Tekrarlı deney raporu tamamlanan ve karşılaştırılabilir kayıtları birleştirir.

Otomatik değiştirme desteklenmezse arayüzde elle uygulama seçeneği vardır. Bu seçenek yalnız zamanı kaydeder; arızayı kendi açmaz/kapatmaz. Başkasının değiştirdiği hedef ayar tespit edilirse RootLens bunu ezmeden uyarır. Yerleşik API tüm feature dosyasını yazar; eşzamanlı dış düzenlemeler yapma.

## Kaç servis var?

Başlatıcı tam mağazayı açar: `compose.yaml` + `compose.full.yaml` (Kafka, accounting, fraud-detection) + `compose.observability.yaml`. Son kontrolde 21 servis üç kaynağın en az birinde görüldü; Prometheus tek başına 19 servisi görür (yerel metriği olmayan servisler için collector'ın span-metrics verisi kullanılır). Yapay zekâ ajanı/sohbet botu servisleri (`compose.agent.yaml`) LLM erişimi gerektirdiği için açılmaz; yük üretecinin `/prompt` hataları bu yüzdendir ve RootLens analizini etkilemez. jaeger, otel-collector, load-generator ve tarayıcı (frontend-web) servis adayı olarak değerlendirilmez.

**Dört kontrollü arıza hedefi var; izlenen servis sayısı bundan bağımsızdır.** Envanter son kaynak kontrolünde gerçekten görülen servisleri sayar. Sonuçlar deney boyunca ölçülen servisleri listeler; seçili aralıkta verisi yoksa “Veri yetersiz” der. Çağrı grafiği gözlenen ilişkilerdir, sabit çizim değildir; gösterim sınırı ayrıca yazılır.

| Hedef | Yerleşik ayar | Gerçek davranış |
|---|---|---|
| Ödeme / payment | paymentFailure | %25, %50 veya %100 hata |
| Sepet / cart | cartFailure | %25, %50 veya %100 hata |
| Reklam / ad | adFailure | Açıkken rastlantısal yaklaşık %10 hata; %100 değildir |
| Kargo / shipping | intlShippingSlowdown | ABD dışı teslimatta 5 veya 10 saniye gecikme; bütün siparişlere uygulanmaz |

Bunlar kodda desteklenen dört yerleşik senaryodur. Dördünün de senin canlı ortamında yeterli veriyle başarılı tespit edildiği henüz kanıtlanmış değildir. Reklam/kargo için yeterli trafik yoksa veri kontrolü bunu göstermeli; başarılı sonuç uydurulmamalı. Normal/yüksek yük alanı yalnız operatör kaydıdır, kullanıcı sayısını değiştirmez. Varsayılan yük: 20 HTTP kullanıcı (`astronomy-shop/compose.demo.env`, dakikada ~16 ödeme); tarayıcı simülasyonu CPU tasarrufu için kapalı. Gerçek yük ayarını deney notuna yaz.

## Ek senaryolar (V16)

| Senaryo | Nasıl uygulanır | Ne ölçer |
|---|---|---|
| Normal çalışma | Arıza açılmaz; "Arıza açmadan ölçüme devam et" | Yanlış alarm oranı |
| Ödeme · yavaşlatma | `ODEME-YAVASLAT.cmd` → "Gecikmeyi uyguladım" → bitince `ODEME-NORMAL.cmd` | Gecikme (500 ms ağ gecikmesi, tc netem) |
| Ödeme · erişilemez | Otomatik (`paymentUnreachable`) | Servis çökmesi benzetimi: ödemeye hiç istek ulaşmaz |
| Reklam · yüksek CPU | Otomatik (`adHighCpu`) | Kaynak darboğazı |
| Ödeme · %25 hata | Otomatik | Arıza şiddeti |

Tekrarlı deneyler için `python rootlens/tools/run_queue.py <klasör>` (ayrıntı dosyanın başında). Sonuçları dışa aktarmak için `python rootlens/tools/export_results.py deneyler`.

## Yapay zekâ ne yapıyor?

- **One-Class SVM:** İlk altı normal pencereden öğrenir, yeni ölçümlerde sapma arar.
- **Kök neden algoritması:** Sapma skorlarını çağrı ilişkileriyle birleştirip servisleri sıralar. Puan, yüzde veya kesinlik değildir.
- **Gemini:** Sunucuda hesaplanan sonuçları açıklar; skorları değiştirmez, servisi onarmaz.

Kontrollü arızayı biz biliyoruz. Hangi servisin bozulduğunu modele özellik olarak vermiyoruz; etiket yalnız tahmini sonradan değerlendirmek içindir. Amaç, bilinen doğru cevaba karşı yöntemi sınamak. Yöntem karşılaştırması eksik veriyi başarı kabul etmez.

## Kontrol komutları

```powershell
.\KONTROL.cmd
.\KONTROL.cmd --service cart
.\KONTROL.cmd --service ad
.\KONTROL.cmd --service shipping
.\AI-KONTROL.cmd
.\TESTLER.cmd
```

İlk dört komut kaynakları okur. AI kontrolü tek gerçek sağlayıcı isteği gönderir (kota/ücret olabilir). TESTLER izolasyonlu mühendislik testidir; gerçek bilimsel deneyi tamamlamaz ve deney verilerini silmez.

Sunum için **ARA_SUNUM_REHBERI.md**, doğrulama sınırları için **TEST_RAPORU.md** dosyasını oku.

## V11: veri eksiltmeden yapılan süre ve arayüz düzeltmeleri

- Sağdaki açıklama paneli kaldırıldı; ana deney alanı tam genişlikte. Servis listesi, “Servis kapsamı” açılır bölümüne taşındı.
- Deney bitince yeni deney başlatma formu yerine önce sonucu açma ve dışa aktarma gösterilir. Yeni deney için ayrıca “Yeni deneyi hazırla” seçilir.
- Normal aşamadaki hata oranı “Planlanan ayar” diye gösterilir; arıza açıkmış gibi yorumlanmamalı.
- “HIZLI-BASLAT.cmd”, daha önce derlenmiş yerel imajları yeniden derlemeden açar. İlk kurulum veya kod güncellemesinden sonra önce normal başlatma/güncelleme ile imajlar hazırlanmalı. İnternet indirmesi, Docker açılışı ve servis sağlık beklemeleri yine gerekebilir.
- Kök klasördeki `.env` dosyası RootLens Compose tarafından okunur. GEMINI-BASLAT.cmd bu dosyada anahtar varsa tekrar gizli giriş istemez. Anahtar veya modelin eski terminal ortamıyla ezilmemesi için bu başlatıcıyı kullan.
- Gemini açıklamalarında hızlı model varsayılanı var. Arayüzden ortamda tanımlı model de seçilebilir; yanıt vermezse hızlı modele geçilir, gerçek kullanılan model yanıt üzerinde gösterilir. Kullanılabilirlik ve kota hesabına bağlı.
- Açıklama içeriği veya deney verisi kesilmedi. Bağlantı kontrolü ayrı, kısa bir sorudur. Gemini 3 ailesinde daha düşük düşünme düzeyi kullanılır. Bu, aynı anlatım cümlelerini garanti etmez; hesaplanan metrikler ve aday sıralaması değişmez.
- AI isteğine sunucuda toplam 22 saniye, tarayıcıda 30 saniye sınır kondu. Bu, yanıtın bu sürede geleceği garantisi değildir: sağlayıcı yavaşsa açık hata gösterilir; sahte AI yanıtı üretilmez.
- AI beklenirken analiz motorunun mevcut özeti ayrıca görünür; Gemini çıktısı diye gösterilmez.
- **Pencereler aynı:** 6 referans + 1 kontrol + 3 arıza, her biri 60 saniye. 20 saniye veri ulaşma beklemesi ve 2 dakika geçiş korunur. Ham veri sorguları, kapsam sınırları, model eğitimi ve aday sıralama algoritması değişmedi. Daha kısa bilimsel ölçüm modu eklenmedi; eksik veriyle hız iddia edilmedi.

V10 PDF kılavuzundaki sağ panel artık açılır alandadır; üç ana menü ve deney sırası aynıdır. Sunum beklemesini azaltmak için normal referansı önceden topla; geçmiş deney gösteriyorsan arşiv olduğunu belirt.
