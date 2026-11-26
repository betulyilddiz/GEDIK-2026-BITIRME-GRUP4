# V11 - mevcut V10 projesini güncelleme

Bu paket tam kaynak kodunu da içerir. Mevcut deneyleri koruyarak güncellemek için:

1. ZIP'i yeni bir klasöre tamamen çıkar; ZIP'in içinden çalıştırma.
2. İçindeki `V10-UZERINE-GUNCELLE.cmd` dosyasını çift tıkla. Docker Desktop açık olmalı.
3. Güncelleyici, standart Downloads/V10 klasörünü bulur; bulamazsa BASLAT.cmd bulunan eski proje klasörünü seçmeni ister. Seçilen yol ekrana yazılır. Kaynak değişiklikleri yedeklenir, eski projenin program dosyaları güncellenir. .env ve Docker deney veri birimi silinmez. Devam eden deney varsa önce bitirmen/durdurman istenir.
4. İki RootLens imajı bir kez yeniden hazırlanır; Astronomy Shop'u tekrar derlemez veya kaldırmaz. Sonunda bir gerçek AI bağlantı isteği yapılır. Gerçek yanıt alınmadıysa başarı iddia edilmez. Windows/Docker güncelleyicisi bu geliştirme ortamında çalıştırılamadı; kendi makinenizde doğrulanmalıdır.
5. Tarayıcıda localhost:5173 üzerinde Ctrl+F5 yap. Açıklama modeli varsayılanı Gemini 3.5 Flash-Lite. Gerekirse ekrandan 3.8 Flash veya ortam modelini seçebilirsin. Anahtarın hesaptaki erişim/kotasına bağlıdır.

Güncellemeden sonra eski proje klasöründeki HIZLI-BASLAT.cmd, hazır imajları yeniden derlemeden açar. Kod değiştiyse normal BASLAT.cmd ile yeniden derle. İlk kurulumda HIZLI-BASLAT kullanma.

## Süreler hakkında net bilgi

Ölçüm pencereleri, sorgular, örnekleme sınırları, eğitim referansı, 20 saniye veri ulaşma beklemesi ve 2 dakika geçiş aynıdır. Aynı ölçümleri korumak için normal ve arızalı trafik toplama süreleri kısaltılmadı. Sunumda normal referansı önceden toplamak, canlı beklemeyi azaltır. Eski referans veya eksik veriyle hızlandırılmış bilimsel sonuç üretilmez.

AI bağlantı kontrolü artık küçük, ayrı bir istektir. Açıklama için aynı ölçüm kanıtı gönderilir; yanıt içeriğini zorla kısaltan kelime sınırı eklenmedi. Daha hızlı açıklama modeli ve düşük düşünme düzeyi kullanılır. AI'nın anlatımı birebir aynı olmak zorunda değildir; hesaplanan analiz değişmez. Sunucu üretim isteği toplam 22 saniyede, tarayıcı isteği 30 saniyede sınırlandırılır. Bu süreler gerçek yanıt garantisi değildir. Kota veya sağlayıcı sorunu sürerse açık hata gösterilir; hesaplanan özet, Gemini yanıtıymış gibi sunulmaz.

Sağdaki açıklama alanı kaldırıldı; servis listesi açılır “Servis kapsamı” bölümüne taşındı. Grafik, yöntem karşılaştırması, dışa aktarım, tekrarlı rapor ve dört hedef korunuyor. Model seçimi yalnız dil modeli açıklamasını değiştirir; SVM veya kök neden puanına girmez.
