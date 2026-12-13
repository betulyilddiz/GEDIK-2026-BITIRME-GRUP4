# RootLens — ara sunumda ne göstereceğiz?

> Adım adım 15 dakikalık demo: **[DEMO_AKISI.md](DEMO_AKISI.md)**. Ölçülmüş sonuçlar ve grafikler: **deneyler/**.

## Sunum günü hazırlığı (V15)

- Sunumdan **en az 20 dakika önce** `BASLAT.cmd` çalıştır. Tam mağaza 28 konteyner açar; trafiğin oturması 2–3 dakika sürer.
- Önce `KONTROL.cmd` çalıştır. Ödeme için üç kaynak da görülmeli (exit 0).
- Sonra `AI-KONTROL.cmd` çalıştır: `live_request: passed` görülmeli.
- Dizüstü bilgisayar uyku moduna girerse telemetri o süre boyunca boş kalır. Güç ayarında uykuyu kapat ve şarj kablosunu tak.
- Arşiv olarak gösterilebilecek gerçek deneyler (V15 kodu, 14 Kasım):
  - Ödeme %100 (`55fa3864`): Birleşik F1=1, Top-1=%100.
  - Sepet %100 (`5cc7ee60`): SVM F1=0,8.
  - Arşiv olduklarını söyle.
- Canlı demo için ödeme senaryosunu seç (en güçlü ve en kolay anlatılan senaryo). Sepet sonucunun zayıf olması bir bulgudur. Neden zayıf olduğunu (yalnız EmptyCart) anlat.
- Yedek demo: `docker compose -f rootlens/docker-compose.yml up -d` → http://127.0.0.1:8013. Lab deneyi ~90 sn sürer; internet veya Astronomy olmadan çalışır.

## Ders belgesindeki tarih ve beklenti

İletilen MFK420 ders planı/sunum belgesine göre ara sunum dosyası 16 Kasım 2026 23:59'a kadar yükleniyor. Grup 4 / Hikmet Canlı oturumu 19 Kasım 2026 11:30; 15 dakika erken hazır olun. Süre en fazla 15 dakika. Kavramsal anlatımın yanında çalışan, sona yaklaşmış prototip gösterimi isteniyor. Slaytlar sınıf bilgisayarında; canlı demo için kendi bilgisayarınızı hazırlayın. Güncel duyuru değişikliklerini danışmanla kontrol edin.

## Hocaya söyleyebileceğin açıklama

“Çalışan alışveriş servislerinden metrik, log ve çağrı izi topluyoruz. Model normal davranışı öğreniyor. Kontrollü bir arıza oluşturup hangi servislerde sapma görüldüğünü ve sorunun hangi servisten başlamış olabileceğini hesaplıyoruz. Arızayı bilmemiz, tahmini doğru cevapla karşılaştırmamızı sağlıyor. Gemini hesaplanan kanıtları açıklıyor.”

## Gösterim planı — 15 dakikaya sığdır

Tam ölçüm yaklaşık 14–16 dakika veya kaynak gecikmeleriyle daha uzun sürebilir; sıfırdan tamamını sunum süresine sıkıştırma. Öncesinde aynı bilgisayarda gerçek deneyi tamamlayıp JSON arşivini sakla. İnternet/Gemini çalışmasa da ölçüm ve sıralama sunulabilsin.

1. **Sunumdan hemen önce:** arızalar kapalı, trafik açık; güncel normal referansı topla. Hazır referansı 15 dakikadan fazla bekletme. Hocaya normal öğrenmenin önceden yapıldığını açıkça söyle.
2. **0–2 dakika:** problem ve üç bileşeni anlat: SVM tespit, çağrı tabanlı aday sıralama, Gemini açıklama.
3. **2–3 dakika:** güncel kaynak kontrolünü/servis envanterini göster. Dört test hedefinin toplam servis sayısı olmadığını anlat.
4. **3. dakika:** ödeme için Test arızasını uygula. Ayarın doğrulandığını göster. Ekranda geçiş ve toplama süresi görünür.
5. **Beklerken:** mimari, normal ölçüm örneği, eksik verinin nasıl ele alındığı ve daha önce tamamlanan GERÇEK deney sonuçlarını göster. Arşiv olduğunu belirt; canlı gibi sunma.
6. **Yaklaşık 9–11. dakika:** yeni sonuçta ilk aday, etkilenen servisler, çağrı ilişkileri ve karşılaştırmayı göster. Doğru/yanlış sonucu olduğu gibi anlat. Tespit süresinin geçiş ve toplama beklemesini içerdiğini söyle.
7. **11–13. dakika:** AI bağlantısı önceden doğrulanmışsa “İlk aday neden bu servis?” sor. Yanıt gerçek ölçümleri açıklamalı. AI kullanılamazsa hata durumunu açıkla; hesaplanan sonuç zaten görünür.
8. **13–15. dakika:** arızanın kapandığını, JSON çıktısını ve kalan bilimsel çalışmaları göster.

İlk canlı deneme başarısızsa: yanlış başarı yüzdesi üretme. Hedefte hangi kaynak eksik, kaç pencere ölçülebildi, neyi düzelteceğin somut olarak gösterilir. Fakat dersin çalışan prototip beklentisi için sunumdan önce en az bir gerçek ödeme deneyini baştan sona doğrulamak gerekir.

## Sunuma gitmeden işaretle

- [ ] Docker ve uygulama açılıyor; eski açık deney kapatıldı.
- [ ] Seçilen hedefte üç kaynaktan gerçek veri var.
- [ ] Yeni normal referans eğitildi; eski 10 Kasım kaydı kullanılmıyor.
- [ ] En az bir gerçek arıza deneyi tamamlandı ve JSON kaydedildi.
- [ ] İlk adayın doğru/yanlış olduğu gerçek etiketle kontrol edildi.
- [ ] Çağrı grafiği ve servis durumları ölçümlerle tutarlı.
- [ ] Otomatik test arızası kapalı doğrulandı.
- [ ] Gemini gerçek yanıtı denendi; kota/bağlantı sorunu varsa belirtildi.
- [ ] Gerçek deney yedek çıktısı ve ekran kaydı hazır; arşiv olarak etiketli.
- [ ] Slaytlar zamanında yüklendi ve 15 dakikalık prova yapıldı.

## Plana göre karşılananlar ve kalanlar

| Plan | Kodda bulunan | Henüz kanıt/çalışma gereken |
|---|---|---|
| Telemetri ve pencereleme | Üç kaynak, servis eşleme, 60 saniyelik pencereler | Gerçek ortamda dört hedefin kapsamı |
| 7. hafta anomali | One-Class SVM normal referansla eğitim/tahmin | Ayrı doğrulama verisiyle hiperparametre seçimi |
| 8. hafta RCA | Çağrı ilişkileri ve skorlarla aday sıralama | Çoklu gerçek senaryoda Top-1/Top-k ölçümü |
| 9–10. hafta karşılaştırma | Metrik/log/trace/birleşik/SVM, precision/recall/F1, süre ve arşiv | Yeterli tekrarlı gerçek deney ve yorum |
| 11. hafta sağlamlık | Eksik kaynak kontrolleri, hata ve gecikme hedefleri | Yük değişimi, çökme/kaynak baskısı ve eksik veri deneyleri |
| 12–14. hafta teslim | Çalıştırıcı, testler, dışa aktarım ve rehber | Tez/makale, gerçek sonuç grafikleri, danışman revizyonu |

Bu tablo “hocanın tüm istekleri karşılandı” veya proje %100 bitti anlamına gelmez. Arayüz ve kod doğrulaması bilimsel deneylerin yerine geçmez. Daha çok sekme ya da servis düğmesi eklemek de başarı kanıtı değildir.

Final için seçtiğiniz faaliyet akademik dergiye **makale gönderimi**. Gönderim kanıtı gerekiyor; henüz gönderim yapılmadı. Ders belgesinde faaliyet kanıtı ve final sunumu yüklemesi 14 Aralık, final sunumları 15–17 Aralık olarak belirtilmiş. Ara sunum için esas öncelik çalışan prototip ve gerçek ilk sonuçtur.

## Bilimsel deney kaydı

Her denemede: tarih, senaryo/variant, gerçek yük ayarı, kullanılan imaj kimlikleri, kaynak kapsamı, model parametreleri, sürüm, JSON arşivi saklanmalı. Tek başarılı deney genel üstünlük kanıtı değildir. Değişik koşulları ayrı grupla; model ayarı yaptığın veri ile son değerlendirme verisini ayır.
