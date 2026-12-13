# V12 doğrulanabilir deneyler ve telemetri düzeltmeleri

## Mevcut kurulumu güncelleme

Docker Desktop açıkken ZIP'i tamamen çıkar ve içindeki `V11-UZERINE-GUNCELLE.cmd` dosyasını çalıştır. Bu bilgisayarda V11 güncellemesi mevcut V10 klasörüne uygulanmıştı. Güncelleyici önce kurulu RootLens konteynerinin kaynak klasörünü, sonra standart V10 yolunu arar. Bulamazsa BASLAT.cmd bulunan çalışan proje klasörünü seçmeni ister. Seçilen yol terminalde yazılır. Program kaynakları yedeklenir; .env dosyası ve Docker deney veri birimi silinmez. Açık deney varsa önce tamamla/durdur. RootLens imajları yeniden derlenir; Astronomy Shop kaynakları ve imajları değiştirilmez. İşlem sonunda localhost:5173 üzerinde Ctrl+F5 yap.

Windows/Docker güncelleyicisi bu geliştirme ortamında çalıştırılamadı. Kullanıcı ortamındaki doğrulama ayrıca gereklidir. Güncelleyici gerçek AI bağlantısını bir kez sınar; kota/kullanım uygulanabilir.

## Düzeltilen ölçüm okuması

OpenSearch iç içe `severity.number` ve `severity.text` alanlarını da okuyabilir. Önceki sürüm bu biçimde hata/uyarı seviyesini kaçırabiliyordu. Trace hata durumunda OTLP status koduna ek olarak gRPC ve HTTP anlamsal durum kodları dikkate alınır. Sıralama algoritması, eşikler ve model hiperparametreleri değiştirilmedi. Doğru okunan girdiler değişirse yeni deney sonuçları doğal olarak değişebilir.

## Deneyde neyin gerçekleştiği

Yeni arşivler bilinen RPC işlem adını, span türünü ve izin verilen durum kodlarını korur. Kullanıcı kimlikleri, adresler, serbest işlem adları, log gövdeleri ve hata mesajları eklenmez. EmptyCart, Charge, GetAds ve GetQuote için örneklenmiş gelen çağrı ve hatalı çağrı span sayıları görünür. Bu sayılar gerçek toplam çağrı sayısı değildir. İşlem gözlenmesi, koşullu arızanın o çağrıda uygulandığını tek başına kanıtlamaz. İşlem gözlenmemesi, örnekleme veya metadata eksikliğinden kaynaklanabilir.

Sepet ayarı yalnız sepeti boşaltma işlemini etkiler. Arayüz artık bütün sepet çağrılarının bozulacağı izlenimini vermez. Reklam rastlantısal, kargo yalnız ABD dışı adreslerde koşulludur. Ayarın açık olması ile ölçülmüş arıza etkisi aynı şey değildir.

Sonuç ekranındaki doğrulama tablosu seçilen yönteme göre her aralıkta hedefte sapma olup olmadığını, aday sırasını ve eşit puanı açıklar. Başarısız aralıklar gizlenmez. Akademik tablodaki formüller ve küçük örnek sayısının etkisi açılır açıklamada yer alır. Gemini yalnız sınırlı operasyon özeti alır; ham kayıt gönderilmez.

## Eski deneyler ve karşılaştırma

Eski deneyler ve kaydedilmiş sonuçları korunur. Eski kayıtta işlem adı yoksa geri üretilemez; arayüz bunu belirtir. Aktif eski toplama politikasıyla yeni arıza ölçümü karıştırılmaz. Yeni arşiv toplama politikası `operation_evidence_and_nested_severity_v3` olur ve tekrarlı raporlar eski politikadan ayrı gruplandırır. Ölçüm süreleri, örnekleme üst sınırları ve toplanan veri miktarı azaltılmadı.

Kullanıcının Sepet kaydı V12 koduyla çevrim dışı tekrar hesaplandı. SVM sonucu hâlâ iki doğru alarm, bir kaçırılan arıza ve bir yanlış alarm: düzeltmeler bu eski deneyi başarılıya çevirmiyor. Eski kayıtta EmptyCart işlem bilgisi bulunmadığından eksik neden kanıtı yeni deney gerektiriyor.

## Sıradaki gerçek doğrulama

1. Sepet testini yeni sürümle çalıştır ve arşivi indir. Her arıza aralığında EmptyCart gelen çağrı örneklerini ve hata durumunu incele.
2. Gözlenen kapsam eksikse önce hedef işlemin trafiğini ve örnekleme durumunu kontrol et. Yeterli hata kanıtı olup model kaçırıyorsa ayrı doğrulama deneylerinde özellik/model ayarını değerlendir.
3. Aynı işlemleri Reklam ve Kargo için uygula. Sonuçları iyileştirmek için bilinen hedefi model girdisine ekleme veya sıralamaya zorlama.
4. Tekrarlı deneyleri, farklı yükleri ve eksik kaynak koşullarını raporla. Çok kaynaklı yöntemin üstünlüğünü sonuçlar göstermedikçe iddia etme.

Bu sürüm daha denetlenebilir bir prototiptir. Dört gerçek senaryonun tamamının sorunsuz çalıştığı veya Sepet tutarsızlığının canlı ortamda giderildiği henüz iddia edilmez.

## V12 son kontrol ve sade arayüz

89 otomatik test geçti. Geçersiz gRPC durum kodları hata olarak uydurulmaz; bozuk metadata işlem denetimini çökertmez. Gelen çağrı kanıtı dört hedefin gerçek RPC adlarıyla kontrollü test verisinde arşivden özellik çıkarımına kadar kontrol edildi. Bu, gerçek dört servisli Astronomy deneylerinin tamamının başarılı olduğu anlamına gelmez.

Ana alan ekran genişliğini kullanır. Büyük bilgi kartları yerine küçük bağlantı satırı vardır. Sonuçlarda servis sıralaması ve gözlenen çağrı grafiği öndedir. İşlem doğrulaması, servis ölçümleri, yöntem formülleri ve AI model/bağlantı ayarları açılır bölümlerde korunur. Sohbette temel kalın yazı ve listeler HTML çalıştırmadan gösterilir. Eksik son ölçüm doğrulama tablosundan kaybolmaz; veri yetersizliği olarak görünür.

Ölçüm sırasında tahmini bitiş ve geçiş aşaması görünür; kaynak gecikmesi süreyi uzatabilir. Normal hazırlık yaklaşık 8 dakika, arıza aşaması yaklaşık 6 dakika kalır. Veri azaltılmadan bu süreler saniyelere indirilmedi. Sunumdan hemen önce normal ölçümü hazırlamak ve canlı deney sürerken kayıtlı sonuçları göstermek beklemeyi azaltır. Kayıtlı sonuçlar açıkça etiketlenir. Hazır referansın son kullanım saati ekranda görünür.

Güncelleyici, çalışan analiz servisinin deney durumunu okuyamazsa dosya değiştirmeden durur. Anahtar ve deney veri birimi silinmez. Başlatıcı alt işlemin hata kodunu doğru aktarır. Windows ve Docker burada mevcut olmadığından bu yollar statik olarak kontrol edildi; kullanıcı makinesinde gerçek başlatma kontrolü hâlâ gerekir.
