# RootLens — ara sunum anlatımı (tamamlanan çalışma)

## Problem ve çözüm

Bir mikroservis sisteminde çok sayıda servis birlikte çalıştığı için sistem yavaşladığında veya hata verdiğinde sorunun **hangi servisten başladığını** bulmak zordur. Bir servisteki sorun, onu çağıran diğer servislerde de görünür.

RootLens bu sorun için geliştirdiğimiz platformdur: sistemi izler, bir sorun olup olmadığını tespit eder, sorunun olası kaynağı olan servisi sıralar ve sonucu kullanıcıya gösterir. Projenin araştırma sorusu şudur: **Metrics, Logs ve Traces verilerini birlikte kullanmak, tek bir kaynak kullanmaya göre anomali ve kök neden tespitinde daha başarılı mıdır?**

## Test ortamı

RootLens'in inceleyebileceği çalışan bir sisteme ihtiyacımız vardı. Sıfırdan sistem yazmak yerine OpenTelemetry'nin demo projesi **Astronomy Shop**'u kullandık. Docker Compose ile 28 konteyner çalışıyor: sepet, ödeme, kargo, ürün kataloğu, sipariş akışı, Kafka, muhasebe ve dolandırıcılık tespiti dahil.

Servislerin veri üretmesi için Astronomy Shop'un **Load Generator** aracı gerçek kullanıcı gibi sürekli istek gönderiyor. Biz bu aracı 20 kullanıcıya çıkardık; sistem dakikada yaklaşık 16 ödeme işlemi yapıyor. (Önceki ayarla dakikada yaklaşık 1'di; her 60 saniyelik pencerede yeterli veri olması için artırdık.)

## Veri toplama

Servisler çalıştıkça üç tür telemetri oluşuyor:

| Veri | Soru | Nerede tutuluyor |
|---|---|---|
| Metrics | Sayısal olarak ne değişti? (istek hızı, hata hızı, yanıt süresi) | Prometheus |
| Logs | Ne oldu? (hata ve uyarı kayıtları) | OpenSearch |
| Traces | İstek hangi servislerden geçti, nerede gecikti? | Jaeger |

OpenTelemetry Collector bu verileri servislerden toplayıp ilgili sisteme yazıyor. RootLens'in **Analyzer** adlı backend'i üç sisteme API ile bağlanıp her 60 saniyelik zaman penceresi için veriyi çekiyor, servise ve zamana göre eşleştiriyor.

Bu aşamada bulup düzelttiğimiz gerçek sorunlar:
- Jaeger "bu aralıkta trace yok" yanıtını hata olarak döndürdüğü için bazı pencereler eksik sayılıyordu.
- Metrik tarafı sadece 7 servisi görüyordu. Servislerin kendi metriği olmadığında collector'ın trace'ten ürettiği metriği kullanarak 19 servise çıkardık.
- Kargo servisinin logları OpenSearch'e yanlış zaman damgasıyla (1970) yazılıyordu, bu yüzden hiç bulunamıyordu. Collector'da düzelttik.
- Kafka, muhasebe ve dolandırıcılık tespiti servisleri hiç başlatılmıyordu. Artık başlatılıyor.

## Anomali tespiti

Her deneyde önce sistem **arıza olmadan** 6 dakika izleniyor; bu, normal davranışın referansı. Sonra kontrollü arıza uygulanıyor ve yeni veriler normalle karşılaştırılıyor. Karşılaştırdığımız yöntemler:

- **Yalnız Metrics**, **yalnız Logs**, **yalnız Traces**: her kaynakta her servis için normal davranışın eşiği hesaplanır; aşılırsa o pencere anomalidir.
- **Birleşik (Metrics+Logs+Traces):** üç kaynağın skorlarının ortalaması.
- **One-Class SVM:** normal pencerelerden öğrenen makine öğrenmesi modeli. Arıza örneği görmeden eğitilir.
- **Ablasyon:** kaynakları ikili kombinasyonlarla (Metrics+Logs, Metrics+Traces, Logs+Traces) da denedik; hangi kaynağın ne kattığını görmek için.

Hiçbir yöntem hangi servisin bozuk olduğunu bilmeden çalışır; bu bilgi sadece sonucu değerlendirmek için kullanılır.

## Kök neden analizi (RCA)

Anomali yalnızca "bir sorun var" der. Kök nedeni bulmak için RootLens:
1. Anormal servisleri sapma skoruna göre sıralar.
2. Trace'lerden servislerin birbirini çağırma ilişkisini çıkarır. Bir anormal servis, başka bir anormal servisi çağırıyorsa, çağıran servis hatayı **yukarı taşıyan, etkilenen** servis sayılır; çağrılan servis kök neden adayıdır.
3. Panelde her servis "kök neden adayı", "etkilenen" veya "sapma var" olarak gösterilir.

## Yapay zekâ (Gemini) ne yapıyor?

Gemini anomaliyi veya kök nedeni **bulmaz**; bunları yukarıdaki algoritmalar bulur. Gemini, sunucuda hesaplanmış sonuçları Türkçe açıklar: sonuç, kanıt, etkilenen servisler, önerilen kontroller ve sınırlar. Skorları değiştirmez, ham log ve trace almaz. Seçilen model yanıt vermezse otomatik olarak yedek modele geçer ve yanıtta hangi modelin kullanıldığı yazar.

## Deneyler

Her deney aynı akışı izler: normal ölçüm, kontrollü arıza, sonuç. Arıza RootLens tarafından Astronomy'nin kendi ayarıyla açılır, geri okunarak doğrulanır ve deney sonunda geri alınır. Ödeme yavaşlatma için ödeme konteynerine gerçek ağ gecikmesi (500 ms) ekledik.

| Senaryo | Tekrar |
|---|---|
| Ödeme %100 hata | 3 |
| Ödeme yavaşlatma (500 ms ağ gecikmesi) | 3 |
| Ödeme erişilemez (servis çökmesi) | 3 |
| Sepet arızası | 3 |
| Kargo gecikmesi | 3 |
| Normal çalışma (arıza yok; yanlış alarm ölçümü) | 3 |
| Reklam yüksek CPU (kaynak darboğazı) | 2 |
| Ödeme %100 hata, yüksek yük (40 kullanıcı) | 1 |
| Ödeme %25 hata (arıza şiddeti) | 1 |

Toplam 22 gerçek deney, 321 değerlendirilen servis-pencere. Ayrıca iki servisli yerel laboratuvarda (sipariş → ödeme) 4 senaryoyu 3'er kez tekrarladık.

## Sonuçlar

Tüm deneyler birlikte:

| Yöntem | F1 | Yanlış alarm | AUROC | Kök neden Top-1 |
|---|---|---|---|---|
| Yalnız Metrics | %55,0 | %19,3 | %77,9 | %21,1 |
| Yalnız Logs | %67,4 | %0,8 | %74,2 | %47,4 |
| Yalnız Traces | %55,5 | %15,9 | %81,1 | %47,4 |
| **Birleşik (M+L+T)** | **%69,6** | **%11,7** | %84,9 | %43,9 |
| One-Class SVM | %64,1 | %18,6 | **%91,5** | **%56,1** |

Senaryoya göre (F1):

| Senaryo | Metrics | Logs | Traces | Birleşik | SVM |
|---|---|---|---|---|---|
| Ödeme %100 hata | %90 | %100 | %90 | %95 | %86 |
| Ödeme yavaşlatma | %17 | %0 | %75 | %72 | %72 |
| Ödeme erişilemez | %82 | %100 | %75 | %95 | %69 |
| Sepet | %53 | %0 | %0 | %36 | %50 |
| Kargo | %38 | %0 | %17 | %44 | %53 |
| Reklam CPU | %83 | %100 | %67 | %100 | %86 |

Normal çalışma deneyinde (arıza yokken) yanlış alarm oranı: Metrics %12, Logs %1, Traces %14, Birleşik %9, SVM %11.

**Bulgular:**
- **Birleşik yöntem en yüksek F1'e ulaştı ve yanlış alarmı düşük tuttu**, ama avantajı küçük. Sonucu senaryo belirliyor.
- **Yavaşlatmada Logs hiçbir şey göremedi** (gecikme hata logu üretmiyor), Metrics zayıf kaldı; **Traces** sorunu yakaladı. Ağ gecikmesi ödeme servisinin kendi içinde görünmüyordu; ancak çağıran servisin trace'indeki süre bunu gösterdi.
- **Çökmede Logs en iyisiydi:** ödeme sustuğu için hata logu kesildi. Diğer dört yöntemde ödeme hiçbir pencerede kök neden olarak ilk sıraya çıkamadı (Top-1 %0); incelediğimiz örnekte ilk sırada hatayı taşıyan sipariş servisi vardı. Yani **etkilenen servis ile gerçek kök neden karışabiliyor**.
- **Hiçbir tek kaynak her senaryoda yeterli değil**; bu, çoklu kaynak kullanımının gerekçesini oluşturuyor.
- **Kök neden için en iyi yöntem SVM** (Top-1 %56); ama yanlış alarmı Birleşik'ten yüksek.

## Sınırlar

- **Sepet:** bu Astronomy sürümünde arıza hata üretmek yerine sipariş trafiğini durduruyor; Logs ve Traces bunu göremedi.
- **Kargo:** yalnız ABD dışı siparişler (~%11) yavaşlıyor; bu yüzden tüm yöntemlerde yanlış alarm yüksek.
- **Tekrar sayıları:** yüksek yük ve %25 hata birer, reklam CPU iki tekrarla ölçüldü; bunlar ön sonuçtur.
- Metrics ve Traces bazı servislerde aynı izlerden türediği için tam bağımsız değildir.
- Eşikler önceden sabitlendi, test sonuçlarına göre ayarlanmadı; ancak ayrı bir doğrulama kümesiyle seçilmedi. Hata payları (güven aralıkları) hesaplanmadı.
- Deney sırasında gözlenen üç durum için (trafik düşüşü, ağ gecikmesinin çağıranda görünmesi, servisin telemetri üretmemesi) tespit mantığına ekleme yaptık; bu eklemeler sonuçlarda kullanılan verilerle geliştirildi. Bağımsız bir test kümesiyle doğrulanması kalan çalışmadır.

## Kalan çalışmalar

Hiperparametrelerin ayrı doğrulama verisiyle seçilmesi; yukarıdaki eklemelerin yeni, bağımsız deneylerle sınanması; çökme durumunda kök neden ile etkilenen servisin daha iyi ayrılması; tez ve makale yazımı.

## Tek cümleyle

RootLens'i geliştirdik, kontrollü hatalarla gerçek bir mikroservis sisteminde 22 kez test ettik ve Metrics, Logs ve Traces'in tek tek ve birlikte kullanımının anomali ve kök neden tespitine etkisini ölçtük: birleşik kullanım en dengeli sonucu verdi, ancak kazanç hata türüne bağlı.
