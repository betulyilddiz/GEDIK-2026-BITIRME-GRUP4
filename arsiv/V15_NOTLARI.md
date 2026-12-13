# RootLens V15 — canlı ortamda bulunan hataların düzeltilmesi

Tarih: 14 Kasım 2026. Bu sürüm, V14 paketinin çalışan Astronomy Shop ve RootLens kurulumunda tek tek sınanmasıyla bulunan hataları düzeltir. Her madde canlı sistemde yeniden doğrulandı. Değişiklikler yerel git deposunda iki ayrı kayıtta durur (`git log`).

## Nasıl çalıştırılır

Bu klasör doğrudan çalıştırılır; eski sürümlerin üzerine kopyalama betikleri kaldırıldı. Eksik dosya listeleri yüzünden yarım kurulum üretiyorlardı.

1. Docker Desktop açık olsun.
2. Proje kökünde `.\BASLAT.cmd` çalıştır. Kökteki `.env` dosyası Gemini anahtarını ve modeli verir.
3. Aç: http://localhost:5173

Deney geçmişi korunur (Docker birimi `astronomy-shop_rootlens-data`). Eski deneyler farklı veri toplama politikasıyla toplandığından tekrarlı deney raporuna girmez; arşiv olarak açılabilir.

Yerel sipariş/ödeme laboratuvarı artık Docker ile de çalışır:

```powershell
docker compose -f rootlens/docker-compose.yml up -d --build
```

Adres: http://127.0.0.1:8013

## Düzeltilen hatalar

| # | Sorun (canlıda görülen) | Düzeltme |
|---|---|---|
| 1 | Ayarlı model `gemini-3.8-flash` her istekte 20 sn'de zaman aşımına düşüyordu; AI-KONTROL başarısızdı. Doğrudan ölçümde 503 "high demand" / 45 sn+ yanıtsız. | Varsayılan `gemini-3.5-flash-lite` (~1 sn). Seçilen model yanıt vermezse aynı istekte flash-lite'a geçilir ve yanıtta gerçek model yazılır. Anahtar hatası (401/403) yeniden denenmez. |
| 2 | Jaeger, eşleşen trace yokken `HTTP 404 "No traces found"` döndürüyor; RootLens bunu kaynak hatası sayıyordu. Sepet deneyi bu yüzden "eksik" kalıp rapordan dışlanmıştı. | 404 / NOT_FOUND "boş pencere" sayılır. Gerçek hatalar hata olarak kalır. |
| 3 | Trace limiti `query.numTraces` ile gönderiliyordu; Jaeger 2.21 bu adı yok sayıyor. | `query.num_traces` ve `query.search_depth`. |
| 4 | Metrik kaynağı payment, currency, email, quote, recommendation, image-provider için istek/hata/gecikme metriği bulamıyordu (yalnız 7 servis görünüyordu). | Yerel metriği olmayan servislerde collector'ın span-metrics verisi kullanılır. Bir servis iki kaynağı karıştırmaz. Prometheus artık 19 servisi görüyor. |
| 5 | %100 ödeme arızasında metrik yöntemi hiçbir şey görmüyordu: seyrek veride "başarılı ödeme hızı" alt eşiği 0'a çöküyordu. | Alt eşik normal medyanın en az %25'i. Gerçek ödeme arşivinde Prometheus recall 0 → %100. |
| 6 | `jaeger` (gözlem aracının kendisi) kök neden adayı olarak çıkıyordu. | jaeger, otel-collector, load-generator, frontend-web analiz ve aday dışı. |
| 7 | Skorlar 4'te kırpıldığından eşitlikler alfabetik bozuluyordu; lab'da "order" adı yüzünden Top-1 kaybediliyordu. | Eşitlikte kırpılmamış sapma kullanılır. Tam eşitlik Top-1/Top-3'te başarı sayılmaz. |
| 8 | Yanlış alarm oranı tek normal pencereden (n=1) hesaplanıyordu; diğer servislerdeki yanlış alarmlar hiç ölçülmüyordu. | Kontrol aralığında arıza kapalı olduğundan tüm servisler "normal" etiketlenir; ölçüm n=1 yerine servis sayısı kadar. |
| 9 | Trace gecikmesi bir servisin tüm span'larının ortalamasıydı; işlem karışımı arıza yokken alarm üretiyordu (ör. checkout 218 ms / eşik 74 ms). | Servisin karşıladığı (server/consumer) span'ların medyanı. |
| 10 | One-Class SVM 5 gerçek deneyin 4'ünde kontrol penceresine alarm veriyordu. | Sınır, her normal pencere dışarıda bırakılarak (leave-one-out) eğitilen modellerle gevşetilir. RBF doyum tabanının altına inmez; böylece %100 hata gibi bariz sapmalar her zaman alarm verir. |
| 11 | `/system/check`, ödeme kontrolünde reklam/sepet hedeflerine "Jaeger eksik" diyordu (yanlış). | Yalnız kontrol edilen hedef raporlanır. |
| 12 | Panelin servis kapsamı 13 servislik sabit listeyle filtreliyordu; flagd, flagd-ui, telemetry-docs ve load-generator görünmüyordu. | Filtre kaldırıldı; yalnız gözlem araçları gizlenir. Kafka/accounting/fraud-detection adları eklendi. |
| 13 | Asistan her zaman One-Class SVM ve son pencereyi açıklıyordu; Sonuçlar'da başka yöntem seçilse bile. Başka sayfaya geçince seçili deney kayboluyordu. | Sohbet, Sonuçlar'daki yöntem ve aralığı gönderir; seçimler sayfa değişince korunur. |
| 14 | Lab sohbeti her yerde "OpenAI" yazıyordu. Lab ilerleme döngüsü tek ağ hatasında takibi bırakıyor, sunucu yeniden başlarsa ekranda "undefined" kalıyordu. | Sağlayıcı adı sunucudan okunur. Döngü 10 ardışık hataya kadar dayanır; yeniden başlatma açıkça bildirilir. |
| 15 | "Kaynak durumu" sayfasına menüden ulaşılamıyordu. `index.html`'de doctype, charset ve başlık yoktu. | Menüye eklendi; HTML düzeltildi. |
| 16 | `rootlens/docker-compose.yml` (Docker lab) hiç veri üretmiyordu: order servisi var olmayan `/events` adresine yazıyordu. | Docker lab, çalışan tek lab yolunu (`live.py` + gerçek order/payment süreçleri) tek konteynerde çalıştırır. |
| 17 | Kafka, accounting ve fraud-detection hiç başlatılmıyordu. | Başlatıcı `compose.full.yaml`'ı doğru sırayla ekler (observability en sonda; yoksa collector ihracatçıları kaybolur). |
| 18 | Yük üreteci 5 kullanıcı: dakikada ~1 ödeme. Tarayıcı simülasyonu ~%70 CPU kullanıyordu. | 20 HTTP kullanıcı, tarayıcı simülasyonu kapalı: dakikada ~16 ödeme. |

## Doğrulama

### Otomatik testler

- 128 analyzer testi geçti: 111 eski ve 17 yeni (`test_live_findings.py`).
- Yeni testler canlıda bulunan her hatayı tekrar üretir: Jaeger 404 biçimi, parametre adları, span-metrics sorguları, seyrek ödeme eşiği, altyapı dışlama, eşitlik, kontrol etiketi, SVM doyumu, AI yedek modeli anahtar hatası ve tekrarlı rapordaki kontrol penceresi sayımı.
- Üretim ve lab arayüz derlemeleri geçti.

### Gerçek AI

- `AI-KONTROL`: `live_request: passed` (gemini-3.5-flash-lite).
- Gerçek ödeme deneyi hakkında soru: ekrandaki sayılarla tutarlı yanıt, ~2 sn.

### Gerçek arşivlerin yeni kodla yeniden analizi

Aynı veri kullanıldı. Kontrol penceresi artık tüm servisleri sayıyor.

| Deney | Yöntem | Önce | Sonra |
|---|---|---|---|
| Ödeme %100 | Prometheus recall | 0 | %100 |
| Ödeme %100 | Diğer 4 yöntem | %100 | %100, yanlış alarm 0/5 |
| 5 deney toplamı | SVM yanlış alarm (kontrol penceresi) | 11/20 (eski eşik, yeni etiketle) | 6/20 |
| 3 sepet deneyi | Birleşik yanlış alarm | 6/13 | 2/13 |

### Yerel lab — Docker, 4 senaryo

| Senaryo | Birleşik / Jaeger / SVM | Not |
|---|---|---|
| Payment slowdown (3 sn) | R=1, P=1, Top-1=1 | Log yöntemi gecikmeyi görmez (beklenen: hata logu yok) |
| Payment down (503) | R=1, P=1, Top-1=1 | Metrik/log tek başına order ve payment'ı ayıramaz (ikisi de %100 hata), Top-1=0. Bu dürüst bir sınırlılıktır; çağrı grafiği gerekir. |
| Order slowdown | R=1, P=1, Top-1=1 | — |
| Order down (503) | R=1, Top-1=1 | Arıza öncesi kontrol penceresinde order'ın tek yavaş isteği 1 yanlış alarm üretti (10 sn'de 6 istek) |

### Gerçek Astronomy Shop

Tam mağaza (28 konteyner), 20 kullanıcı. Arıza RootLens tarafından otomatik açıldı, doğrulandı ve sonunda geri alındı.

Ödeme %100 (deney `55fa3864`):

| Yöntem | Recall | Precision | Yanlış alarm (normal servis-pencere) | Top-1 |
|---|---|---|---|---|
| Birleşik | %100 | %100 | 0/7 | %100 |
| Jaeger | %100 | %100 | 0/7 | %100 |
| OpenSearch | %100 | %100 | 0/7 | %100 |
| One-Class SVM | %100 | %75 | 1/7 | %100 |
| Prometheus | %100 | %75 | 1/7 | %67 (ilk arıza dakikasında flagd önde: arıza ayarını değiştirmek flagd trafiğini de bir anlık artırıyor) |

İlk tespit süresi: 230 sn. Bu süreye 2 dk geçiş, dakika hizalaması, 60 sn pencere ve 20 sn veri bekleme dahildir.

Sepet %100 (deney `5cc7ee60`, arıza yalnız `EmptyCart`):

| Yöntem | Recall | Precision | Yanlış alarm | Top-1 |
|---|---|---|---|---|
| One-Class SVM | %67 | %100 | 0/7 | %67 |
| Birleşik | %67 | %100 | 0/7 | %33 |
| Prometheus | %67 | %67 | 1/7 | %67 |
| Jaeger | 0 | — | 0/7 | 0 |
| OpenSearch | 0 | — | 0/7 | 0 |

İkinci arıza dakikasında etki önce frontend/frontend-proxy'de görüldü; cart o dakikada ayrışmadı. Jaeger'da cart span'larının çoğu GetCart/AddItem olduğundan EmptyCart hataları oranı %5 tabanının altında kaldı. Bu, senaryonun bilinen sınırıdır; sonuç olduğu gibi raporlanmalıdır.

### Tarayıcı testi (Chromium)

- Konsol hatası yok; başarısız istek yok; 390 px mobilde yatay taşma yok.
- Sonuç kartları, yöntem seçimi, Kaynak durumu ve AI sohbeti denendi.
- Bu test, sohbetin yanlış deneyi açıklama hatasını (13. madde) yakaladı.

## Sınırlar (dürüstçe söylenmesi gerekenler)

- **Tek deney genel başarı değildir.** Ödeme sonucu bir koşudur. Makale için her senaryoda birden fazla bağımsız tekrar gerekir.
- **Metrik ile trace kaynağının bağımsızlığı.** Span-metrics kullanılan servislerde metrik ve trace kaynağı aynı izlerden türer. "Metrik tek başına" karşılaştırmasında bu belirtilmelidir.
- **Sepet senaryosu doğası gereği zayıf.** Arıza yalnız seyrek `EmptyCart` çağrısını etkiler. Eşikler sonucu iyi göstermek için test etiketlerine göre ayarlanmadı.
- **Hiperparametreler** (`nu=0.10`, sınır payı) ayrı doğrulama verisiyle seçilmedi; plandaki bu madde açık.
- **Kargo hedefinde log kaynağı yok.** shipping servisi OpenSearch'e log göndermiyor (Astronomy Shop'un kendi davranışı). `KONTROL.cmd --service shipping` bu yüzden "OpenSearch eksik" der. Kargo deneyi metrik ve trace ile değerlendirilebilir; log yöntemi bu hedefte ölçüm dışıdır.
- **Rapor kapsamı.** Tekrarlı deney raporu, kontrol penceresindeki tüm servisleri ve arıza pencerelerindeki hedefi deney ekranıyla aynı biçimde sayar. Yalnız bu sürümle toplanan deneyler rapora girer; şu an ödeme ve sepet birer deneyle var.
- **Ajan/sohbet botu servisleri açılmıyor.** `compose.agent.yaml` LLM erişimi istiyor. Yük üretecinin `/prompt` hataları bundandır; RootLens analizini etkilemez.
- **OpenSearch bellek sınırına yakın** (≈985 MB / 1 GB) ve indeks günde ~0,6 GB büyüyor. Sunumdan önce eski günlük indeksleri silmek (`otel-logs-2026-11-09` vb.) güvenlidir; deney arşivleri RootLens veritabanındadır.
