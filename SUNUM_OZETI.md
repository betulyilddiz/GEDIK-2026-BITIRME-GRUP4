# RootLens — Sunum Özeti (basit anlatım)

## 1. Sorun
Bir alışveriş sitesi onlarca küçük servisten oluşur. Bir servis bozulunca belirtiler başka servislerde de görünür. "Asıl bozuk olan hangisi?" sorusu zordur.

## 2. Ne yaptık
RootLens, servislerin üç tür kaydına birlikte bakar:
- **Metrik:** sayılar (kaç istek, kaç hata, ne kadar yavaş)
- **Log:** servislerin yazdığı olay satırları
- **Çağrı izi:** bir isteğin hangi servislerden geçtiği

Bozulmayı fark eder ve bozulmanın kaynağı olarak en olası servisi sıralar.

## 3. Nasıl denedik
Gerçek bir örnek mağazayı (Astronomy Shop) bilerek bozduk. Ödeme, sepet, reklam ve kargo servislerine kontrollü arızalar verdik. Sistem arızayı bulabildi mi diye ölçtük. 54 deney yaptık, geçerli olan 37'sini hesapladık. Geçersiz olanlar (arıza gerçekten uygulanamadı) önceden belirlenen kurala göre dışarıda bırakıldı.

## 4. Sonuç (tek bakışta)
| Soru | Cevap |
|---|---|
| Gerçek arızaların kaçını yakaladı? | %85 (111 arıza dakikasının 94'ü) |
| Arıza yokken kaç kez boşuna alarm verdi? | %11 (521 sağlıklı dakikanın 56'sı) |
| Bozuk servisi ilk tahminde buldu mu? | %63 |
| İlk üç tahminde buldu mu? | %70 |
| Alarm ne kadar sürede geldi? | Yaklaşık 4 dakika |

## 5. En önemli üç bulgu
1. **Üç kaydı birlikte kullanmak tek kayıttan çok daha iyi.** Denge puanı: metrik %47, log %52, çağrı izi %54, üçü birlikte %72.
2. **Yapay zekâ basit kuraldan çok daha iyi değil.** Yapay zekâsız eşik kuralı %70,5, Autoencoder %72. Bunu dürüstçe söylüyoruz.
3. **Bazı arızalar kolay, bazıları zor.** Ödeme hataları ve yüksek işlemci kullanımı neredeyse hep doğru bulundu. Hiç yanıt vermeyen (erişilemez) servis zor: sessizlik iz bırakmıyor.

## 6. Sınırlar (açıkça)
- Deney sayısı küçük, sonuçlar bu sistem için geçerli.
- %100 sepet hatası için geçerli deney yok.
- Bu bir izleme ürünü değil, yöntemleri ölçen bir değerlendirme düzeneği.

## 7. Canlı gösterim (http://localhost:5173)
1. **Özet:** son deneyin sonucu ve tek "Yeni deney başlat" düğmesi.
2. **Deney:** servis seç, arıza türü seç. Seçince "bu ne demek, kaç istek bozulacak" yazar; veri kendiliğinden kontrol edilir; başlat.
3. **Sonuç:** "Sonuç ve kanıt" kartı: modelin bulduğu servis, doğru mu, destekleyen gerçek ölçüm. Ayrıntılar tek tıkla açılır.
4. **Karşılaştırma:** üç model; yakalama, yanlış alarm ve denge puanı (F1) ayrı; kazanan F1 ile seçilir.
5. **Nasıl çalışır?:** verinin mağazadan sonuca yolculuğu, gerçek sayılarla.
6. **Asistan:** sonuçları sade dille anlatır.

## 8. Hocanın olası sorularına kısa cevaplar
- **"%25 ödeme hatası ne demek?"** Ödeme isteklerinin dörtte biri hata verir. Deney ekranı bunu ve tahmini kaç isteğin bozulacağını gösterir.
- **"Sayılar nereden geliyor?"** Gerçek deneylerin dakikalık alarm sayımlarından (TP/FP/FN/TN). Formüller ve tüm tablolar raporda (GELISTIRME_VE_DENEY_RAPORU.md); Karşılaştırma'da bir senaryo hücresine tıklayınca o senaryonun deneyleri açılır. Ayrı bir betik bütün sayıları sıfırdan hesaplayıp doğrular.
- **"Yapay zekâ gerçekten gerekli mi?"** Bu veriyle kesin üstünlüğü kanıtlamadık; üç kaydı birleştirmenin değeri açık. Gelecek çalışma: daha çok deney.
- **"Neden aynı anda birden fazla arıza yok?"** Etiketleri karıştırır ve bu bilgisayarın kaynaklarını aşar.
