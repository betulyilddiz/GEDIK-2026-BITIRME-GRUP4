# RootLens V14 — veri okuma ve kullanıcı arayüzü düzeltmeleri

## Güncelleme

Açık deney varsa önce tamamla veya arayüzden durdur. Docker Desktop açık kalsın. ZIP'i tamamen yeni bir klasöre çıkar; paketin içindeki `V13-UZERINE-GUNCELLE.cmd` dosyasını çalıştır. PowerShell: `.\V13-UZERINE-GUNCELLE.cmd`. İşlem bitince http://localhost:5173 adresinde Ctrl+F5 yap.

Güncelleyici mevcut kurulumun kaynak klasörünü otomatik bulur, eski program dosyalarını yedekler ve yalnız iki RootLens servisini yeniden oluşturur. `.env` ve deney veri birimi korunur. Çalışan Docker'a ulaşılamazsa veya açık deney varsa güncellemeyi başlatmaz. Eski projedeki dosyaları elle silme; Astronomy servislerini orphan olarak temizleme.

## Düzeltilenler

- Jaeger API v3 FindTraces bir akış API'sidir. Bir HTTP gövdesinde birden çok JSON zarfı olabildiğinde yalnız `response.json()` çağırmak veriyi okuyamıyordu. Tek zarf, çoklu zarf ve boşluk/satır ayrımlı zarflar şimdi okunuyor. Bozuk veya hata içeren akış başarılı/boş yanıt gibi gösterilmiyor. Önce okunabilen geçerli kayıtlar korunuyor.
- Sepet genel sorgusu başarılı, ek işlem sorgusu hatalı olduğunda geçerli genel kayıtlar da atlanıyordu. Geçerli yeni span'lar artık ekleniyor; eksik kontrol yine açıkça eksik sayılıyor ve toplu başarı raporuna alınmıyor. Sorguların ayrı durumları kontrol kaydında belirtiliyor.
- Başlatma/durdurma isteği sırasında önceki durumun gecikmiş sorgu yanıtıyla ekrana geri gelmesi önlendi.
- Asistan geniş sohbet alanı, alt mesaj kutusu ve kapalı model ayarlarıyla sadeleştirildi. Tekrarlanan başlık ve büyük sonuç kutuları kaldırıldı. Enter gönderir, Shift+Enter yeni satır ekler. HTML çalıştırılmaz; güvenli Markdown görünümü korunur.
- Sonuç ekranında Precision, Recall, F1, Top-1, yanlış alarm kartları var. Her kartın hesabı açılabilir. TP/FP/FN/TN, ortak aralık sayısı ve ilk tespit süresi görünür. Model/yöntem değişince kartlar aynı seçili yöntemi izler.
- Grafikte çakışan bağlantı sayıları çizgilerden kaldırıldı; bağlantı üstünde bekleyince gerçek yön ve sayı gösteriliyor. Düğüm yerleşimi genişletildi.

## Kontrol sonucu

111 analyzer testi geçti. İki React/Vite derlemesi ve tarayıcı akışı geçti. Sekme geçişi, gerçek biçimli kaynak yanıtları, arıza uygulama/geri alma, sohbet, güvenli metin gösterimi, hesap kartları ve 390 piksel mobil taşma kontrol edildi. Kullanıcının Sepet JSON'u arayüzde açılarak %75 precision, %100 recall, %85,7 F1 ve %100 yanlış alarm değerlerinin doğru gösterildiği ayrıca kontrol edildi. Bu küçük deneyde %100 yanlış alarm yalnız bir normal aralıktan geliyor.

Windows Docker ortamına doğrudan erişim yoktur. Güncelleme betiği statik kontrol edildi; gerçek Reklam ve Kargo deneyleri bu sürümle henüz doğrulanmadı. 111 test, 111 gerçek arıza deneyi veya %100 genel başarı anlamına gelmez.

## Korunan sınırlar

Ölçüm süreleri ve veri toplama sınırları azaltılmadı. Etiket, SVM eşikleri ve RCA puanları sonucu iyileştirmek amacıyla değiştirilmedi. Yanlış alarm hâlâ araştırılacak bir bulgudur; tek normal aralıkla kalibrasyon veya genel başarı iddiası yapılmaz. Yeni toplama politikası önceki sürümlerle aynı başarı tablosunda karıştırılmaz. Eski JSON'lar otomatik düzeltilmez; yeni kod eksik geçmiş veriyi üretmez. Geç çağrı kontrolü hâlâ sınırlı ve örneklenmiştir.

## Sonraki gerçek ortam doğrulaması

Yeni kurulumdan sonra açık deney yokken kaynak kontrolünü çalıştır. Önce mevcut deney JSON'larını sakla. Kalan Reklam ve Kargo testlerinin geç kayıt kontrolü bitmiş son JSON'larıyla gerçek etki ve tahminleri karşılaştır. Kaynak hatasında kaydı silip yeniden denemek yerine eksik kontrol bilgisini de sakla.
