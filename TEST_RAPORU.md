# RootLens — test ve doğrulama kaydı

## V16 özeti (14 Kasım 2026)

| Kontrol | Sonuç | Kapsam |
|---|---|---|
| Analyzer birim/API testleri | 144 geçti | V15'in 128 testi korunarak. Canlı ortamda bulunan her hata için regresyon testi var (`test_live_findings.py`, `test_v16_features.py`). |
| Arayüz derlemeleri | Geçti | Üretim + lab |
| Tarayıcı duman testi (`rootlens/tests/ui_smoke.py`) | 18/18 kontrol | Sonuç ekranı, grafik, roller, ablasyon, kaynak sayfası, asistan seçimi, 390 px mobil, API kesintisinde hata mesajı, konsol hatası yok |
| `BASLAT.cmd` | Çıkış 0 | Çalışan sistemde ve yeniden açılıştan sonra (18–21 sn) |
| `KONTROL.cmd` | Ödeme, sepet, reklam, kargo: 3/3 kaynak | Kargo log sorunu collector düzeltmesiyle giderildi |
| `AI-KONTROL.cmd` ve canlı Gemini | Geçti | Yedek model canlıda doğrulandı: 3.8-flash → flash-lite (12,4 sn), olmayan model → flash-lite (1,2 sn). Anahtar durum yanıtında yok. |
| Docker lab | 4 senaryo × 3 tekrar = 12 deney | `deneyler/lab_ozet.json` |
| Gerçek Astronomy deneyleri | `deneyler/OZET.md` | Senaryo başına tekrar sayısı ve ortak pencere sayısı tablolarda |

Önemli: canlı deneyler, birim testlerinin göremediği altı gerçek sorunu ortaya çıkardı (normal senaryoda kayıt hatası, sepet trafiği düşüşü, ağ gecikmesinin çağıranda görünmesi, kargo log zaman damgası, çöken servisin telemetri üretmemesi, varyanta yanlış AI açıklaması). Hepsi düzeltilip testle kalıcı hâle getirildi; ayrıntı `V16_NOTLARI.md`.

> **V15 (14 Kasım 2026):** Bu sürümde testler ilk kez çalışan Docker ortamında da yapıldı: gerçek Astronomy Shop ödeme ve sepet deneyleri, Docker lab'da dört senaryo, gerçek Gemini çağrısı ve Chromium tarayıcı testi. Ayrıntılar ve sayılar: [V15_NOTLARI.md](arsiv/V15_NOTLARI.md). Aşağıdaki V10–V14 kayıtları geçmiştir.

## V15 özeti

| Kontrol | Sonuç | Kapsam |
|---|---|---|
| Analyzer testleri | 128 geçti | 17 yeni test canlıda bulunan hataları tekrar üretir |
| Arayüz derlemeleri | Geçti | Üretim + lab |
| KONTROL (gerçek kaynaklar) | payment, cart, ad: 3/3 kaynak; shipping: log yok | shipping servisi log göndermiyor |
| AI-KONTROL (gerçek Gemini) | Geçti | gemini-3.5-flash-lite; 3.8-flash yoğunluk nedeniyle yedeğe geçer |
| Docker lab, 4 senaryo | Geçti | payment/order × slow/down |
| Gerçek Astronomy ödeme %100 | Birleşik/Jaeger/OpenSearch F1=1, Top-1=%100 | Tek deney; arıza otomatik açıldı/geri alındı |
| Gerçek Astronomy sepet %100 | SVM/Birleşik F1=0,8 | Tek deney; Jaeger/OpenSearch EmptyCart hatasını görmedi |
| Tarayıcı (Chromium) | Konsol hatası yok, mobil taşma yok | Bir seçim kaybı hatası bulundu ve düzeltildi |

## V14 kaydı

Tarih: 13 Kasım 2026

## Çalıştırılan kontroller

| Kontrol | Sonuç | Kapsam ve sınır |
|---|---|---|
| Analyzer testleri | 111 geçti | Gerçek üretim başarımı değildir; otomatik mühendislik kontrolleridir. |
| Üretim arayüzü derlemesi | Geçti | React/Vite üretim çıktısı üretildi. |
| İki servisli laboratuvar derlemesi | Geçti | Eski laboratuvar modu derleniyor; ana Astronomy akışıyla aynı deney olarak sunulmuyor. |
| Tarayıcı akışı | Geçti | Başlatma, kaynak kontrolü, %50 koşulunun kaydı, normal/arıza aşaması, aday sıralaması, JSON/CSV indirme, durdurma, sohbet sekme geçişi, mobil taşma kontrolü. |
| HTTP üzerinden uçtan uca akış | Geçti | Yerel HTTP test sunucusunun Prometheus/OpenSearch/Jaeger biçimli yanıtları gerçek HTTP istemcisiyle toplandı; modele, sıralamaya ve arayüze taşındı. Bu sunucu gerçek Astronomy Shop değildir. |
| Docker yapılandırması | Statik kontrol geçti | Compose sağlık koşulu ve Dockerfile dosya kaynakları kontrol edildi. Bu çalışma ortamında Docker çalıştırılamadığı için imaj derlemesi/konteyner başlatılması doğrulanmadı. |
| Gemini API sözleşmesi | Geçti | Sağlayıcı yanıtları taklit edildi. Gerçek API anahtarı kullanılmadı. |
| Kullanıcının gerçek Astronomy ve Gemini ortamı | Kısmen gözlendi | Kullanıcı ekranında ödeme deneyi ve gerçek Gemini açıklaması çalıştı. Sepet kaydı tutarsız; dört senaryonun tamamı doğrulanmadı. |

## Otomatik testlerin ele aldığı durumlar

- Normal referansın analiz aralığından önce olması ve etiketlerin tahmini/sıralamayı değiştirmemesi.
- %25, %50 ve %100 hata örnekleri; hata logu oluşturmayan gecikme örneği.
- Metrik, log veya trace kaynağının eksilmesi; eksik ölçümün sıfır/normal olarak uydurulmaması.
- Tek kaynak zaman aşımında diğer kaynakların örneklerinin korunması ve sorguların paralel yürütülmesi.
- Bozuk Prometheus yanıtlarının diğer kaynakların toplanmasını çökertmemesi.
- Tekrarlı kayıtların ve giriş sırasının skorları değiştirmemesi.
- Hedef kök neden servisi ilgili kaynakta ölçülemiyorsa RCA karşılaştırmasına başarılıymış gibi alınmaması.
- İki kaynakla eğitilen modelin görünür olması, tam kaynaklı ortak karşılaştırmada veri yoksa başarı oranı verilmemesi.
- Aynı anda ikinci deneyin engellenmesi, yanlış aşamada arıza kaydının reddedilmesi, yetersiz referansla arıza aşamasının engellenmesi.
- SQLite üzerinden yeniden başlatma/devam etme ve eski sürüm şemasının veri kaybı olmadan yükseltilmesi.
- Ölçüm pencereleri, geçiş süresi, veri ulaşma beklemesi ve tespit süresi hesabı.
- Tamamlanan deney dışa aktarımının aynı girdilerle yeniden hesaplanabilmesi; ham log gövdesi ve span özniteliklerinin arşivden çıkarılması.
- Aynı arşivin iki kez eklenmesinin tekrar sayılmaması; farklı veri toplama/timing politikalarının karıştırılmaması.
- Deney koşullarının saklanması; oran/yük/not girdi doğrulaması; durdurulmuş deneylerin teşhis için indirilmesi.
- Tekrarlı deney JSON/CSV raporu, arıza şiddeti ve yük beyanına göre gruplama, boş raporun anlaşılır hata vermesi.
- Gemini'ye seçili deneyin sunucuda hesaplanmış ve sınırlandırılmış kanıtının gönderilmesi; bulunamayan deney için çağrı yapılmaması.
- Anahtarların durum yanıtına/hata mesajına sızmaması; HTTP 401/403/404/429/500, zaman aşımı, boş ve kesilmiş AI yanıtları.
- Çalışan ortam kontrolünün “anahtar tanımlı”, “gerçek AI çağrısı geçti” ve “çağrı yapılmadı” durumlarını ayırması.

## Yeniden çalıştırma

Windows + Docker Desktop: proje kökünde `TESTLER.cmd`.

Yerel Python geliştirme ortamında: analyzer/requirements.txt ve pytest kurulduktan sonra analyzer klasöründe `python -m pytest -q`.

Gerçek kurulum: `BASLAT.cmd`, ardından `KONTROL.cmd`. Anahtar tanımlı gerçek AI denemesi için `AI-KONTROL.cmd`. Bu komutların sonuçları burada yapılmış gibi gösterilmemiştir.

## Açık kalan bilimsel ve ortam doğrulamaları

Bu testler, projenin makale/tez çalışmasının tamamlandığını kanıtlamaz. Gerçek Astronomy kaynaklarının yeterli hedef servis verisi ürettiği, farklı arıza oranı ve yüklerde başarı, yanlış alarm ve tespit süresi, gerçek eksik kaynak koşulları ve Gemini erişimi kullanıcı ortamında ölçülmelidir. Hiperparametre seçiminin ayrı doğrulama verisiyle desteklenmesi, tez/makale, danışman kontrolü ve final öncesi dergi gönderimi ayrıca yapılmalıdır.

Varsayılan demo imaj etiketleri upstream ayarlarla gelir; araştırma arşivine kullanılan imaj kimlikleri/sürümleri de kaydedilmelidir. Log ve trace toplama üst sınırları vardır; bunlar sonuçlarda görünür ve tam evren ölçümü olarak yorumlanmamalıdır.

## V10 ek doğrulamaları

- Dört hedefin kendi yerleşik variantları doğrulanır: payment/cart oran, ad açık, shipping 5/10 saniye. Desteklenmeyen seçim reddedilir.
- Eski normal referansla manuel/otomatik arıza başlatma engellenir. Eski deneyi kapatma ve yeni başlangıç test edilir.
- Native feature API biçimiyle ayarı açma, geri okuma, deney zamanını yalnız doğrulamadan sonra işaretleme ve durdurmada geri alma test edilir.
- Başarısız yazımda yanlış fault aşaması oluşmaz. Başka variantla dış değişiklik ezilmez; yeniden başlatmadan sonra bekleyen geri alma sürer.
- Tarayıcıda eski kayıt kapatma, dört hedef, gerçekten ölçülen yedi TEST servisi, HTTP toplama, otomatik arıza/geri alma, sıralama, çağrı grafiği, yapılandırılmış/doğrulanmış AI ayrımı ve 390 px mobil taşma kontrolü geçti. Bu yedi servisli ortam simülasyondur; kullanıcının gerçek ortamında yedi servis görüldüğü iddia edilmez.
- Gerçek Gemini çağrısı ve gerçek Windows/Docker kurulumunda dört senaryonun uçtan uca çalışması bu ortamda denenmedi. API/test yanıtları bu amaçla taklit edildi.

V10 kontrol dosyası seçilen servisin çağrı akışını sorgular. Otomatik feature değişimi yerleşik demo API'sine dayanır; gerçek kurulumda sürüm/API uyumu ve geri alma kontrol edilmelidir. Test sırasında aynı feature dosyasını dışarıdan eşzamanlı değiştirmeyin.

## V11 doğrulaması

73 analiz/API testi: bağlantı kontrolünün deney verisi okumaması, model seçiminin kanıtı değiştirmemesi, tam sağlayıcı zaman aşımında isteğin iptal edilmesi dahil. Üretim ve laboratuvar derlemeleri kontrol edildi. Tarayıcıda sağ alanın kaldırılması, servis kapsamı açılır alanı, dört hedef, deney akışı, gerçek ölçüme dayalı sıralama/grafik ve model seçimi kontrollü HTTP/AI test yanıtlarıyla kontrol edildi.

Veri toplama ve anomali/RCA algoritması dosyaları V10 ile aynı; sorgu sınırları ve ölçüm süreleri düşürülmedi. Güncel gerçek kullanıcı ödeme deneyinin sonucunu sunulan ekranlarda gördük; bu kullanıcı gözlemidir, burada çalıştırılan testlerin parçası değildir. Gerçek Gemini üretim yanıtı kullanıcı hesabıyla henüz başarıyla doğrulanmadı. Windows güncelleyicisi ve Docker imajları bu ortamda çalıştırılamadı; yalnız statik paket/yol kontrolleri yapıldı.
# V12 ek doğrulama

79 otomatik test geçti. Yeni regresyonlar gerçek OpenSearch iç içe hata/uyarı seviyesi biçimini, gRPC hata kodunun arşivden özellik çıkarımına kadar korunmasını, özel verilerin arşive eklenmemesini, tekrarlanan spanların sayılmamasını ve iç/client spanların gelen işlem çağrısı sayılmamasını kapsar.

Üretim ve laboratuvar arayüz derlemeleri geçti. Gerçek kullanıcı Sepet arşivi yeni kodla çevrim dışı yeniden hesaplandı: SVM TP=2, FP=1, FN=1, TN=0 kaldı. Bu bulgu, arşivin eksik işlem metadata'sının sonradan geri üretilemediğiyle birlikte değerlendirilmelidir. Yeni sürümün canlı ortamda Sepet'i kesin düzelttiği iddia edilmez. Veri pencereleri, sorgular ve örnekleme sınırları azaltılmadı. Yeni toplama politikası önceki deneylerden ayrı tutulur.

V12 tarayıcı doğrulaması da geçti: üç aralıklı doğrulama tablosu, arıza uygulama/geri alma, sonuç ve sohbet akışı kontrollü test sunucusunda denendi. Ekran görüntüsü incelendi; bu gerçek Astronomy/Gemini deneyi değildir.

## V12 son kontrol

- 89 otomatik test geçti: dört hedefin operasyon kanıtı, nested log seviyesi, gRPC durumları, geçersiz/bozuk kayıtlar ve özel veri koruması dahil.
- Üretim ve laboratuvar derlemeleri geçti. Kontrollü HTTP kaynaklarıyla tarayıcıda eski kayıt kapatma, dört hedef, normal ölçüm, arıza açma/geri alma, grafik ve sıralama, örneklenmiş operasyon tablosu, AI ayarları, sohbet ve mobil görünüm denendi.
- Son hedef ölçümü ve zaman kovası olmayan bir test yanıtında doğrulama tablosu üç aralığı korudu, 2/3 tespit ve son aralıkta veri yetersiz gösterdi.
- Sohbetin kalın yazı/listeleri görüntülemesi ve HTML benzeri AI metninin çalıştırılmadan metin olarak kalması kontrol edildi. Tarayıcı JavaScript hatası görülmedi.
- Windows PowerShell ve Docker bu ortamda mevcut değil. Güncelleyicide açık deney koruması, çalışır kaynak klasörünü bulma, dosya listesi, program yedeği ve .env/veri biriminin korunması statik olarak kontrol edildi. Gerçek Windows çalıştırması ve V12 ile dört gerçek arıza senaryosu doğrulanmış sayılmaz.
- Ölçüm süreleri, sorgular, veri üst sınırları, model hiperparametreleri ve servis sıralama formülü azaltılmadı/değiştirilmedi.

## V13 ek kontrolleri

Sekiz yeni test: geciken gerçek biçimli hata kanıtının tekilleştirilerek eklenmesi ve yeniden analiz; kayıtların diskte kalıp yeniden başlatma sonrası devam etmesi; son kontrol zamanına kadar ilk sonuç durumu; kaynak hatasında arşivin korunması ve rapordan dışlama; arıza geri alınmadan yeniden sorgu yapılmaması; yalnız Jaeger'a işlem filtreli sorgu; genel Sepet sorgusunun korunması; metrik/log arşivinin korunması; .NET gRPC hata alanının HTTP 200'e rağmen okunması. Bazı testler birden fazla koşulu kapsar.

Arayüzde ilk sonuç uyarısı ve mobil taşma kontrol edildi. Üretim ve laboratuvar derlemeleri geçti. Windows PowerShell ve Docker bu çalışma ortamında yürütülmedi; güncelleyici statik olarak kontrol edildi. Kullanıcının yeni V13 gerçek ortam deneyi bekleniyor.

## V14 ek kontrolleri

14 ek otomatik test: dört çoklu JSON zarf ayrımı, sekiz geçersiz/hatalı akış gövdesi, sonradan kesilen/hatalanan akışın önceki kaydını koruma ve kısmi geç sorguda kayıtları korurken başarı raporunu engelleme. 111 test toplamı önceki regresyon kontrollerini içerir.

Sade sohbet ve başarı kartları masaüstü/mobil tarayıcıda kontrol edildi. Kullanıcının Sepet dosyasındaki %75 precision, %100 recall, %85,7 F1 ve %100 yanlış alarmın gösterimi doğrulandı. Bunlar yeni gerçek Docker deneyi değildir. Gerçek Gemini çağrısı burada yapılmadı.
