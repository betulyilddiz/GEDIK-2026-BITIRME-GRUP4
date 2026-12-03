# RootLens V13 — geç tamamlanan çağrıları yeniden kontrol et

## Mevcut kurulumu güncelle

1. Açık deney varsa önce arayüzden durdur veya tamamlanmasını bekle. Feature ekranında test arızalarının kapalı olduğunu kontrol et.
2. Docker Desktop açık kalsın. ZIP dosyasını yeni bir klasöre tamamen çıkar.
3. `V12-UZERINE-GUNCELLE.cmd` dosyasını çalıştır. Terminalden: `.\V12-UZERINE-GUNCELLE.cmd`.
4. Güncelleme bitince http://localhost:5173 adresinde Ctrl+F5 yap.

Güncelleyici çalışan analyzer konteynerinin kaynak klasörünü bulur. Bu, VS Code'da açık klasörden farklı olabilir. Bulamazsa mevcut proje klasörünü seçtirir. Önceki program dosyaları yedeklenir; `.env` ve Docker deney veri birimi kopyalanmaz veya silinmez. Sadece RootLens analyzer ve dashboard yeniden oluşturulur. Astronomy servislerini silmek için `--remove-orphans` kullanma.

## Ne düzeltildi?

Gerçek Sepet çağrılarında EmptyCart hatasının yaklaşık iki ila beş dakika sonra tamamlanabildiği gözlendi. Sadece pencere bitiminden 20 saniye sonra sorgulamak, henüz Jaeger'a aktarılmamış bu span'ları kaçırabilir.

- Normal ölçüm, arıza süresi, pencere sayısı ve ilk toplama sınırları azaltılmadı.
- İlk sonuç önceki aşama bittiğinde görünür. Test arızası normal şekilde geri alınır; geç kayıt beklemek için açık tutulmaz.
- Arıza geri alındıktan sonra referans, normal kontrol ve arıza pencerelerinin tamamı arka planda yeniden okunur. Her pencere en fazla iki kez kontrol edilir; son okuma pencere sonundan altı dakika sonra veya deney tamamlanmışsa daha sonra yapılabilir. Kaynak sorgusu ve iş kuyruğu ek gecikme yaratabilir.
- Sepet için genel trace sorgusuna ek olarak EmptyCart sunucu işlemi ayrıca sorgulanır. İlk sorgunun kayıtları atılmaz.
- Trace/span kimliğiyle tekilleştirilir. Yalnız kendi olay zamanı penceresine ait yeni span'lar eklenir; eski metrik/log/trace kayıtları korunur. Mevcut analiz aynı yöntemlerle yeniden hesaplanır; etiket, eşik ve aday sıralama kuralları değiştirilmez.
- .NET'in `grpc.status_code` alanı hata kanıtına dahil edildi. gRPC hatası varken HTTP 200 görünmesi çağrıyı başarılı yapmaz.
- Kontrol bitmeden “İlk sonuç” uyarısı görünür. Kontrol eksik kalırsa deney toplu başarı raporuna alınmaz. Önceden alınan ilk JSON ile sonraki JSON aynı sonucu vermek zorunda değildir.
- Arşiv ilk değerlendirmeyi, ek kayıt sayılarını, kontrol zamanlarını ve güncellenen değerlendirmeleri içerir. Geç eklenen kanıttan ilk kez tespit edilen hata için tespit zamanı geriye çekilmez.

## Sınırlar

Altı dakikalık kontrol sonrasında da çok geç biten veya hiç örneklenmeyen çağrılar eksik kalabilir. Kontrolün tamamlanması bütün çağrıların toplandığı anlamına gelmez. Gerçek yükün arıza uygulanan işlemi yeterince tetiklemesi ayrıca doğrulanmalıdır. Hedef servis otomatik olarak ilk sıraya konulmaz.

Eski deneyler bu güncellemeyle otomatik olarak yeniden toplanmaz veya düzeltilmez. Farklı toplama politikaları aynı başarı tablosunda karıştırılmaz. Quote servisi yeniden başlatıldıktan sonraki çağrıların saatleri kullanıcı çıktısında uyumluydu; önceki kayıtların zamanları değiştirilmedi.

## İlk doğrulama

Güncelleme sonrasında bir Sepet deneyi tamamla. Sonuçları ilk görünürken inceleyebilirsin. “Geç kayıt kontrolü tamamlandı” göründüğünde **Deney verisini indir** ile son JSON'u kaydet. Başarıyı yalnız yeşil tamamlandı yazısından değil, her arıza penceresindeki işlem/hata kanıtından ve hedefin sıralamasından değerlendir.

Bu ortamda otomatik test ve tarayıcı kontrolleri yapıldı. Kullanıcının Windows Docker ortamında V13 ile yeni gerçek deney henüz koşulmadı.
