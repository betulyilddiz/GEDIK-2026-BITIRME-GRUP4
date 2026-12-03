# RootLens — Geliştirme ve Deney Raporu

Mikroservislerde anomali tespiti ve kök neden analizi. Test sistemi: OpenTelemetry Demo (Astronomy Shop). Tüm sayılar gerçek deneylerden gelir; sayıların hepsi `rootlens/tools/rapor_sayilari.py` ile üretilir ve `rootlens/tools/hesap_dogrulama.py` ile bağımsız olarak yeniden hesaplanıp doğrulanır.

## 1. Özet

| Soru | Sonuç |
|---|---|
| Kaç deney yapıldı? | 54 tamamlanmış arıza deneyi |
| Kaçı hesaba girdi? | 37 (17 deney önceden belirlenen kurallarla dışarıda, gerekçeleri kayıtlı) |
| Ana model | Autoencoder (metrik + log + trace birlikte) |
| Arızayı yakalama (Recall) | %84,7 (94 / 111 arıza dakikası) |
| Yanlış alarm oranı | %10,7 (56 / 521 sağlıklı dakika) |
| Precision | %62,7 |
| F1 | %72,0 |
| Kök nedeni ilk sırada bulma (Top-1) | %63,1 (70 / 111) |
| Kök nedeni ilk üçte bulma (Top-3) | %70,3 |
| Alarm gecikmesi (ortanca) | 229 sn (arıza onayından alarma) |
| **Veri türüne göre modeller (bölüm 6.5)** | 5 yöntem × 4 veri türü. En iyi: Ensemble · Üçü birlikte F1 %84,5, Top-1 %85,6, Top-3 %96,4 (37 deney); log metni olan 20 deneyde Random Forest · Log F1 %87,3 |
| Log verisiyle 5 yöntem (BERT özellikleri, 20 deney) | F1 %79,0–%87,3 (en yüksek Random Forest); yanlış alarm %0,8–%6,0 |

**Önemli bulgu (dürüst yorum):** Yapay zekâsız basit eşik kuralı, üç veri kaynağı birlikte kullanıldığında F1 = %70,5 verir. Bu, Autoencoder'ın %72,0'sinden yalnız 1,5 puan düşüktür. Bu veriyle yapay zekânın belirgin bir üstünlüğü kanıtlanmış değildir. Üç veri kaynağını birlikte kullanmanın tek başına metrik veya trace kullanmaktan açıkça daha iyi olduğu ise görülmüştür.

## 2. Deney düzeneği

**Test sistemi.** Astronomy Shop mikroservisleri (19 servis), OpenTelemetry Collector, Prometheus (metrik), OpenSearch (log), Jaeger (çağrı izi).

**Arıza enjeksiyonu.** Arızalar flagd bayraklarıyla uygulanır:

| Servis | Arıza türleri |
|---|---|
| Ödeme | %25 / %50 / %100 hata, erişilemez, gecikme (500 ms, elle) |
| Sepet | %25 / %50 / %100 sepet boşaltma hatası (yalnız `EmptyCart`) |
| Reklam | ≈%10 hata, yüksek CPU |
| Kargo | 5 sn / 10 sn gecikme (yalnız ABD dışı gönderimler) |
| Kontrol | Arıza yok (yanlış alarm ölçümü için) |

**Deney akışı.** Her deney: normal ölçüm (sağlıklı dönem) → arıza açılır → arıza dönemi ölçümü (3 dakika) → sonuç. Her dakika bir pencere olarak etiketlenir (normal / arıza). Deneyler kalıcı bir kuyrukta sırayla, tek seferde bir tane çalışır; deneyler arasında 150 sn soğuma süresi vardır. Kuyruk, her deneyden önce sistemin hazır olup olmadığını denetler (örneğin sipariş akışı arızaları için checkout servisi son 3 dakikada istek almış olmalıdır).

**Neden paralel arıza yok.** Aynı anda birden fazla arıza uygulamak etiketleri karıştırır ve bu bilgisayarın kaynaklarını aşar (analiz servisi daha önce CPU'yu doldurup mağazayı yavaşlatmıştı; artık 2 CPU ile sınırlı).

## 3. Yöntem

**Özellikler.** Her servis için dakikalık pencerelerde: metrikler (istek hızı, hata hızı, yanıt süresi), loglar (hata/uyarı sayıları ve oranları) ve çağrı izleri (hatalı çağrı oranı, süre dağılımları).

**Modeller.**
- **Isolation Forest** ve **KNN:** sonradan eklenen iki alternatif model (bölüm 6.4).
- **Autoencoder** (ana model, sinir ağı): yalnız normal dakikaları yeniden kurmayı öğrenir; yeniden kurma hatası büyüdükçe dakika "normalden sapmış" sayılır.
- **One-Class SVM** ve **Local Outlier Factor (LOF):** karşılaştırma modelleri.
- **Eşik kuralı:** yapay zekâsız taban çizgisi (normal dönemin istatistiğinden sapma).

**Anomali skoru.** `skor = sınırla(1 + (kesim − normallik) / yayılım, 0, 4)`; skor 1'in üstündeyse alarm. Kesim ve yayılım yalnız normal pencerelerden öğrenilir (One-Class SVM için `nu = 0,10`, LOF için 5 komşu, Autoencoder için tek gizli katmanlı sinir ağı).

**Sızıntı önlemi.** Her servis için ayrı model, yalnız önceki normal dakikalarla öğrenir (arıza dakikaları eğitime hiç girmez); alarm sınırı (kesim), ayrı tutulan normal dakikalarla kalibre edilir. Değerlendirilen dakika, kendi modelinin eğitiminde yer almaz. Etiket geçerliliği kuralı (bölüm 4) model skorlarına hiç bakmadan, önceden belirlenmiştir.

**Kök neden sıralaması.** Her servisin kök neden puanı: `anomali skoru + bağımlılık bonusu − bağımlılık cezası`. Bonus: o servisi çağıran servisler de olağandışıysa; ceza: o servis olağandışı bir servisi çağırıyorsa (sorun muhtemelen çağrılanda). Çağrı ilişkileri o dakikanın gerçek çağrı izlerinden çıkarılır. Eşit puan, doğru bulma olarak sayılmaz.

**Alarm gecikmesi.** Arıza onayından, hedef servisin ilk alarm veren arıza penceresinin sonu + 20 sn veri alım payı anına kadar geçen süre. 10 deneyde elle yeniden hesaplanıp doğrulandı.

## 4. Deney geçerlilik kuralı (önceden belirlenmiş)

Aşağıdaki deneyler hesaba girmez. Kural model skorlarına bakılmadan konmuştur:

1. Ayarlanan hata oranı ≥ %25, en az 20 istek gözlenmiş ve hiç hata yok → arıza etkili olmadı.
2. Ayarlanan hata oranı ≥ %25 ve hedef işlem arıza döneminde hiç gözlenmedi → arızanın uygulandığı doğrulanamadı.
3. Farklı veri toplama politikasıyla alınmış eski deneyler.
4. Geç gelen çağrı izi kontrolü tamamlanmamış deneyler.

**Olay kaydı.** Sepet deneylerinin bir bölümü, checkout servisinin takılması (bellek sınırında kilitlenme, sonra Kafka üreticisinde nil-işaretçi paniği) yüzünden hiç sipariş almadığı için geçersiz çıktı. Bu deneyler kuralla otomatik dışarıda bırakıldı; kuyruk artık sipariş akışı sessizse arıza başlatmıyor ve checkout takılırsa otomatik yeniden başlatan bir koruyucu çalışıyor.

## 5. Deneyler

| Senaryo | Tekrar | Hesaba giren |
|---|---:|---:|
| Reklam yüksek CPU | 4 | 4 |
| Reklam hatası (~%10) | 3 | 2 |
| %100 sepet boşaltma hatası | 10 | 0 |
| %25 sepet boşaltma hatası | 3 | 1 |
| %50 sepet boşaltma hatası | 4 | 2 |
| %100 ödeme hatası | 7 | 6 |
| %25 ödeme hatası | 5 | 5 |
| %50 ödeme hatası | 3 | 2 |
| Ödeme gecikmesi (500 ms, elle) | 3 | 3 |
| Ödeme servisi erişilemez | 5 | 5 |
| Kargo gecikmesi (10 sn) | 2 | 2 |
| Kargo gecikmesi (5 sn) | 5 | 5 |
| **Toplam** | **54** | **37** |

Dışarıda kalan 17 deneyin her birinin gerekçesi arayüzde (Başarı → herhangi bir ölçümün "Hesabı göster" ayrıntısı) ve `rapor_sayilari.py` çıktısında listelidir.

**Kapsam eksiği:** %100 sepet boşaltma hatası senaryosundan 10 deneyin hiçbiri geçerli sayılmadı; `EmptyCart` işlemi arıza döneminde hiç gözlenmedi. Bu senaryo için sonuç yoktur.

## 6. Sonuçlar

### 6.1 Model ve veri kaynağı karşılaştırması

Tüm modeller ve veri kaynakları aynı 37 deneyin aynı etiketli dakikaları üzerinde değerlendirildi (TP / FP / FN / TN sayımından).

| Model | Veri | TP | FP | FN | TN | Precision | Recall | F1 | Yanlış alarm | Accuracy |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Eşik kuralı | Metrik | 80 | 111 | 31 | 555 | %41,9 | %72,1 | %53,0 | %16,7 | %81,7 |
| Eşik kuralı | Log | 67 | 12 | 44 | 511 | %84,8 | %60,4 | %70,5 | %2,3 | %91,2 |
| Eşik kuralı | Çağrı izi | 82 | 59 | 29 | 289 | %58,2 | %73,9 | %65,1 | %17,0 | %80,8 |
| Eşik kuralı | Üçü birlikte | 93 | 60 | 18 | 461 | %60,8 | %83,8 | %70,5 | %11,5 | %87,7 |
| One-Class SVM | Metrik | 52 | 99 | 44 | 566 | %34,4 | %54,2 | %42,1 | %14,9 | %81,2 |
| One-Class SVM | Log | 58 | 49 | 37 | 474 | %54,2 | %61,1 | %57,4 | %9,4 | %86,1 |
| One-Class SVM | Çağrı izi | 62 | 66 | 33 | 282 | %48,4 | %65,3 | %55,6 | %19,0 | %77,7 |
| One-Class SVM | Üçü birlikte | 95 | 113 | 16 | 408 | %45,7 | %85,6 | %59,6 | %21,7 | %79,6 |
| LOF | Metrik | 44 | 68 | 52 | 597 | %39,3 | %45,8 | %42,3 | %10,2 | %84,2 |
| LOF | Log | 45 | 31 | 50 | 492 | %59,2 | %47,4 | %52,6 | %5,9 | %86,9 |
| LOF | Çağrı izi | 42 | 48 | 53 | 300 | %46,7 | %44,2 | %45,4 | %13,8 | %77,2 |
| LOF | Üçü birlikte | 85 | 69 | 26 | 452 | %55,2 | %76,6 | %64,2 | %13,2 | %85,0 |
| **Autoencoder** | Metrik | 58 | 93 | 38 | 572 | %38,4 | %60,4 | %47,0 | %14,0 | %82,8 |
| **Autoencoder** | Log | 48 | 42 | 47 | 481 | %53,3 | %50,5 | %51,9 | %8,0 | %85,6 |
| **Autoencoder** | Çağrı izi | 60 | 69 | 35 | 279 | %46,5 | %63,2 | %53,6 | %19,8 | %76,5 |
| **Autoencoder** | Üçü birlikte | 94 | 56 | 17 | 465 | %62,7 | %84,7 | %72,0 | %10,7 | %88,4 |

Formüller: Precision = TP / (TP + FP); Recall = TP / (TP + FN); F1 = 2·TP / (2·TP + FP + FN); Yanlış alarm oranı = FP / (FP + TN); Accuracy = (TP + TN) / (TP + TN + FP + FN). "Genel doğruluk" tek başına başarı ölçütü olarak kullanılmaz; arıza dakikaları azınlıkta olduğu için yanıltıcıdır.

Not: Tablodaki sayımlar, her ölçümün kendi kaynağında değerlendirilebilen dakikaları üzerinden alınır; "Üçü birlikte" satırlarındaki sayım toplamı bu yüzden kaynak satırlarından farklıdır.

### 6.2 Kök neden bulma (111 ortak arıza dakikası)

| Yöntem | Top-1 | Top-3 | Ortanca alarm süresi (sn) |
|---|---:|---:|---:|
| Autoencoder | %63,1 | %70,3 | 228 |
| One-Class SVM | %55,0 | %68,5 | 228 |
| LOF | %44,1 | %55,9 | 228 |
| Yalnız metrik | %18,0 | %48,6 | 230 |
| Yalnız log | %55,9 | %57,7 | 231 |
| Yalnız çağrı izi | %50,5 | %55,9 | 228 |
| Üçü birlikte (istatistiksel) | %53,2 | %72,1 | 230 |

### 6.3 Arıza türüne göre kök neden (Autoencoder)

| Arıza | Top-1 | Top-3 |
|---|---:|---:|
| Reklam yüksek CPU | %100 | %100 |
| %50 ödeme hatası | %100 | %100 |
| %25 ödeme hatası | %93 | %100 |
| %100 ödeme hatası | %87 | %87 |
| Ödeme gecikmesi (elle) | %78 | %100 |
| Reklam hatası (~%10) | %67 | %67 |
| %25 sepet hatası | %67 | %67 |
| Kargo gecikmesi (10 sn) | %50 | %50 |
| Kargo gecikmesi (5 sn) | %40 | %53 |
| %50 sepet hatası | %0 | %0 |
| Ödeme servisi erişilemez | %0 | %20 |

### 6.4 Alternatif modeller: Isolation Forest ve KNN

Karşılaştırma için iki alternatif anomali modeli eklendi: **Isolation Forest** (ağaç tabanlı; az bölmeyle yalıtılabilen dakikayı olağandışı sayar) ve **KNN** (uzaklık tabanlı; en yakın 5 normal dakikaya ortalama uzaklık). Aynı protokolle eğitildiler: yalnız normal dakikalar, alarm sınırı ayrı tutulan normal dakikalarla. Aynı 37 deneyin aynı dakikalarında, üç veri birlikte:

| Model | TP | FP | FN | TN | Precision | Recall | F1 | Yanlış alarm | Top-1 | Top-3 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Autoencoder | 94 | 56 | 17 | 465 | %62,7 | %84,7 | %72,0 | %10,7 | %63,1 | %70,3 |
| LOF | 85 | 69 | 26 | 452 | %55,2 | %76,6 | %64,2 | %13,2 | %44,1 | %55,9 |
| KNN | 96 | 106 | 15 | 415 | %47,5 | %86,5 | %61,3 | %20,3 | %56,8 | %70,3 |
| One-Class SVM | 95 | 113 | 16 | 408 | %45,7 | %85,6 | %59,6 | %21,7 | %55,0 | %68,5 |
| Isolation Forest | 66 | 157 | 45 | 364 | %29,6 | %59,5 | %39,5 | %30,1 | %14,4 | %27,9 |

Yorum: Autoencoder en yüksek F1'i korur. KNN arızaları en çok yakalayan modeldir (Recall %86,5) ve Top-3'te Autoencoder'la eşittir, ancak yanlış alarmı iki kat fazladır. Isolation Forest bu küçük eğitim kümelerinde (servis başına 6–256 normal dakika) zayıf kalmıştır. Eklenen modeller önceki üç modelin sonuçlarını değiştirmemiştir (bağımsız doğrulamayla birebir aynı).

### 6.5 Veri türüne göre modeller (danışman önerisi)

Danışmanın önerisiyle **5 yöntem** (SVM, Random Forest, XGBoost, LSTM ve bu dördünün alarm puanlarının ortalaması olan **Ensemble**) her veri türüyle ayrı ayrı eğitildi: **Metrik**, **Log** (BERT ile anlam vektörüne çevrilen log mesajları + log yapı özellikleri), **Trace** (sapmalar + çağrı grafiği) ve **Üçü birlikte**. Böylece 20 model oluşur; arayüz yalnız bunları gösterir. Önceki modellerin (One-Class SVM, LOF, Autoencoder, KNN, Isolation Forest) sonuçları bölüm 6.1–6.4'te, BERT/RoBERTa ön denemesi (RoBERTa F1 %84,5, BERT %84,7) aşağıda kayıtlıdır.

**Fark:** Eski modeller yalnız normal dakikalardan öğrenir (etiket kullanmaz). Bu modeller ise arıza örneklerinden öğrenir (denetimli). Sızıntıyı önlemek için **bir deneyi dışarıda bırakma** uygulandı: her deney, o deneyi hiç görmemiş, diğer 36 deneyle eğitilmiş modelle test edildi. Her ölçüm o deneyin kendi normal dönemine göre sapma olarak verilir; böylece model servis adını ezberlemez.

**Alarm ve kök neden ayrı öğrenilir.** Alarm modeli yalnız etiketi kesin dakikalarla eğitilir (arıza sırasında diğer servislerin belirti dakikaları alarm eğitimine girmez). Kök neden sıralaması için ayrı bir model, belirti dakikalarını "kaynak değil" örneği olarak görür. **Alarm eşiği** her test deneyi için yalnız eğitim deneylerinden seçilir: eğitim deneyleri 4 gruba bölünür, her grup diğer üçüyle eğitilen modelle puanlanır ve F1'i en yüksek eşik alınır; test deneyi bu seçime hiç katılmaz.

**Özellikler.**
- Metrik: istek hızı, hata hızı, başarılı ödeme hızı, yanıt süresi, HTTP hata oranı, erişilemeyen hedef; her biri normal döneme göre sapma (z) ve "veri kesildi" bilgisi. LSTM son 4 dakikanın dizisini kullanır (çağrı grafiği sütunları yalnız o anki dakikada).
- Log: log mesajları kalıba indirgenir (zaman, kimlik, sayı maskelenir; HTTP durum sınıfı korunur; 105 farklı kalıp). BERT ile her kalıbın anlam vektörü çıkarılır; dakikadaki mesajların normal dönemdekilere ne kadar benzemediği (yenilik) ve log seviyesi oranları sınıflandırıcıya verilir.
- Trace: gelen istek süresi, çağıranın gördüğü süre, hatalı span oranı sapmaları ve çağrı grafiği (servisi çağıranların ve servisin çağırdıklarının ne kadar bozuk olduğu).

**Sonuçlar** (37 geçerli deney; eski modellerle aynı etiketli dakikalar; Log satırları log metni saklanan 20 deneyde, Trace satırları trace verisi olan dakikalarda):

| Yöntem | Veri | TP | FP | FN | TN | Precision | Recall | F1 | Yanlış alarm | Top-1 | Top-3 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| SVM | Metrik | 73 | 44 | 38 | 477 | %62,4 | %65,8 | %64,0 | %8,4 | %45,0 | %75,7 |
| SVM | Log | 49 | 15 | 11 | 237 | %76,6 | %81,7 | %79,0 | %6,0 | %46,7 | %78,3 |
| SVM | Trace | 80 | 140 | 31 | 208 | %36,4 | %72,1 | %48,3 | %40,2 | %28,8 | %72,1 |
| SVM | Üçü birlikte | 97 | 71 | 14 | 450 | %57,7 | %87,4 | %69,5 | %13,6 | %60,4 | %90,1 |
| Random Forest | Metrik | 61 | 16 | 50 | 505 | %79,2 | %55,0 | %64,9 | %3,1 | %59,5 | %74,8 |
| Random Forest | Log | 48 | 2 | 12 | 250 | %96,0 | %80,0 | %87,3 | %0,8 | %66,7 | %73,3 |
| Random Forest | Trace | 71 | 20 | 40 | 328 | %78,0 | %64,0 | %70,3 | %5,7 | %46,8 | %85,6 |
| Random Forest | Üçü birlikte | 84 | 8 | 27 | 513 | %91,3 | %75,7 | %82,8 | %1,5 | %83,8 | %95,5 |
| XGBoost | Metrik | 66 | 15 | 45 | 506 | %81,5 | %59,5 | %68,8 | %2,9 | %63,1 | %74,8 |
| XGBoost | Log | 47 | 4 | 13 | 248 | %92,2 | %78,3 | %84,7 | %1,6 | %73,3 | %83,3 |
| XGBoost | Trace | 66 | 10 | 45 | 338 | %86,8 | %59,5 | %70,6 | %2,9 | %56,8 | %87,4 |
| XGBoost | Üçü birlikte | 83 | 15 | 28 | 506 | %84,7 | %74,8 | %79,4 | %2,9 | %82,9 | %96,4 |
| LSTM | Metrik | 64 | 21 | 47 | 500 | %75,3 | %57,7 | %65,3 | %4,0 | %51,4 | %76,6 |
| LSTM | Log | 45 | 5 | 15 | 247 | %90,0 | %75,0 | %81,8 | %2,0 | %71,7 | %85,0 |
| LSTM | Trace | 67 | 29 | 44 | 319 | %69,8 | %60,4 | %64,7 | %8,3 | %61,3 | %82,9 |
| LSTM | Üçü birlikte | 87 | 26 | 24 | 495 | %77,0 | %78,4 | %77,7 | %5,0 | %78,4 | %92,8 |
| Ensemble | Metrik | 68 | 15 | 43 | 506 | %81,9 | %61,3 | %70,1 | %2,9 | %64,9 | %77,5 |
| Ensemble | Log | 47 | 2 | 13 | 250 | %95,9 | %78,3 | %86,2 | %0,8 | %85,0 | %90,0 |
| Ensemble | Trace | 75 | 23 | 36 | 325 | %76,5 | %67,6 | %71,8 | %6,6 | %68,5 | %85,6 |
| Ensemble | Üçü birlikte | 90 | 12 | 21 | 509 | %88,2 | %81,1 | %84,5 | %2,3 | %85,6 | %96,4 |
| Autoencoder (eski ana model, karşılaştırma) | Üçü birlikte | 94 | 56 | 17 | 465 | %62,7 | %84,7 | %72,0 | %10,7 | %63,1 | %70,3 |

**Aynı 20 deneyde F1** (log metni olan deneyler; her satırda en yüksek değer log verisinde):

| Yöntem | Metrik | Log | Trace | Üçü birlikte |
|---|---:|---:|---:|---:|
| SVM | %62,8 | **%79,0** | %46,4 | %69,7 |
| Random Forest | %63,4 | **%87,3** | %65,4 | %84,4 |
| XGBoost | %66,7 | **%84,7** | %63,9 | %82,6 |
| LSTM | %60,2 | **%81,8** | %57,7 | %74,2 |
| Ensemble | %66,7 | **%86,2** | %64,9 | %83,9 |

Yorum: Beş yöntemin her biri en yüksek F1'i log verisiyle alır; log, aynı yöntemin metrik halini 16,2–23,9 puan geçer. Tüm 37 deneyde en iyi model **Ensemble · Üçü birlikte**: F1 %84,5, Top-1 %85,6, Top-3 %96,4. En az yanlış alarm (37 deneyde) Random Forest · Üçü birlikte (%1,5); log metni olan deneylerde Random Forest · Log ve Ensemble · Log (%0,8). Tek veri türüyle en iyi F1 metrikte %70,1, trace'te %71,8 (ikisi de Ensemble). Sepet %50 arızasını Ensemble hiçbir veri türünde yakalayamaz (logda iz yok); bir kısmını yakalayan tek yöntem çok yanlış alarm veren SVM'dir (trace ile 6 pencerenin 4'ü, yanlış alarm %40,2). Sınırlılık: denetimli modeller bu 11 senaryonun arıza örnekleriyle eğitildi; hiç görülmemiş bir arıza türünde başarı düşebilir. Log metni yalnız 30 Kasım sonrası deneylerde saklandığı için Log satırları 20 deneyle ölçüldü.

**LSTM'de zaman sızıntısı (düzeltildi).** İlk çalıştırmada LSTM · Trace %100 F1 aldı. Neden: çağrı grafiği özellikleri normal dönem dakikalarında hesaplanamaz (0), kontrol ve arıza dakikalarında doludur; LSTM son 4 dakikaya baktığı için deneyin hangi aşamasında olduğunu (dolayısıyla etiketi) bu farktan öğreniyordu. Düzeltme: geçmiş dakikalarda çağrı grafiği sütunları herkes için 0, yalnız o anki dakikada kullanılır (`sequences` fonksiyonu). Sonuç LSTM · Trace %64,7, LSTM · Üçü birlikte %77,7; diğer modeller değişmedi.

**Eşik seçiminin etkisi.** İlk sürümde alarm eşiği 0,5'e sabitti ve alarm modeli belirti dakikalarını da "normal" örneği olarak görüyordu. Yukarıdaki sonuçlar son sürümündür. İlk sürümde de bulunan yedi modelin F1'i (ilk sürüm → son sürüm): SVM · Metrik %61,6 → %64,0, Random Forest · Metrik %66,3 → %64,9, XGBoost · Metrik %66,0 → %68,8, LSTM · Metrik %56,5 → %65,3, XGBoost · Log %85,5 → %84,7, XGBoost · Trace %69,5 → %70,6, XGBoost · Üçü birlikte %80,2 → %79,4; ortalama %69,4 → %71,1. İki değişiklik birlikte yapıldığı için ayrı etkileri ölçülmedi. Kök neden sıralaması aynı kaldığından Top-1 / Top-3 değişmedi.

Yeniden üretme: `bash rootlens/tools/modelleri_guncelle.sh` (dışa aktarma, eğitim/test ve sonucu panele yükleme; yaklaşık 50 dakika). Adımlar: `rootlens/tools/model_veri_aktar.py` (analiz servisinin pencerelerini ve etiketlerini dışa aktarır; mevcut modellerin TP/FP/FN/TN sayıları ekrandakiyle birebir aynı çıkar) ve `rootlens/tools/model_karsilastirma.py` (eğitim ve test; sonuç `rootlens/services/analyzer/kaynak_modelleri.json`). Arayüzde Karşılaştırma → Model raporu ve Özet.

### 6.6 Alarm gecikmesi

Autoencoder: ortanca 229 sn, en kısa 203 sn, en uzun 354 sn. 54 arıza deneyinin 44'ünde alarm üretildi. Süre, bir pencerenin tamamlanması ve veri alım payının (20 sn) toplamıyla belirlenir; bu yüzden tüm yöntemlerde birbirine yakındır.

## 7. Yorum

1. **Üç veri birlikte, tek veriden iyidir.** Autoencoder için F1: metrik %47,0, log %51,9, çağrı izi %53,6, üçü birlikte %72,0.
2. **Model üstünlüğü kanıtlanmadı.** Eşik kuralı (üçü birlikte) F1 %70,5; Autoencoder %72,0. Fark küçük ve bu deney sayısında anlamlı sayılamaz. Tek başına log verisinde eşik kuralı %84,8 Precision ve %2,3 yanlış alarmla çok temiz çalışır, ancak arızaların yalnız %60'ını yakalar.
3. **Kök neden bulmada Autoencoder en iyisi** (Top-1 %63,1), ancak üç veriyi birleştiren istatistiksel yöntem Top-3'te biraz önde (%72,1 / %70,3).
4. **Hata türüne göre fark büyük.** Ödeme hataları ve yüksek CPU neredeyse hep doğru bulunur. Erişilemez ödeme servisinde Top-1 %0: servis hiç yanıt vermediği için kendi çağrı izi ve logu oluşmaz, model sessizliği anomali olarak yakalamakta zorlanır ve çağıran servisleri işaretler. Sepet hatalarında doğru kaynak sıkça başka servisle karışır (örneğin e-posta).
5. **Kargo gecikmesi** yalnız ABD dışı gönderimleri etkilediği için etkisi zayıf görünür.

## 8. Sınırlılıklar

- Deney sayısı küçüktür (37 geçerli deney, 12 senaryo). Sonuçlar bu sistem ve bu yük için geçerlidir, genellemeye uygun değildir.
- Ana model (Autoencoder) seçimi, geliştirme sırasındaki eski 25 deneylik kümede yapılmıştır; yeni deneyler bağımsız bir sınama olarak okunmalıdır, ancak ayrı bir "kilitlenmiş test kümesi" kurulmamıştır.
- %100 sepet hatası senaryosu için geçerli deney yoktur.
- Elle uygulanan ödeme gecikmesi (netem) kuyruğa eklenemez.
- Jaeger bellek içi depolama kullanır; eski çağrı izleri silinir. Bu nedenle deney sırasında seçilen çağrı izleri RootLens veritabanında ayrıca saklanır (`trace_store`) ve eski çağrı izleri RootLens içinden açılabilir.
- Sistem deney sırasında sürekli izleme veya alarm bildirimi yapmaz; her deney sonrası dakikalık pencerelerle çözümleme yapar. Üretim ortamı değil, değerlendirme düzeneğidir.

## 9. Bu çalışmada yapılanlar

**Arayüz (6 sayfa, seçili deney sayfalar arasında korunur).**
- *Özet ("Şu an durum ne?"):* son ya da seçili deneyin sonucu, deney için tek ana düğme ("Yeni deney başlat" / "Çalışan deneyi aç"), servislere göre deney dağılımı.
- *Deney:* servis → arıza türü → veri kontrolü ("Kontrol et") → başlat; her arıza türünün kısa açıklaması ve "Ne yapar?" penceresi; deney dört aşamalı ilerleme çubuğuyla izlenir.
- *Sonuç ("Bu deneyde ne oldu?"):* en üstte tek "Sonuç ve kanıt" kartı (model hangi servisi işaretledi, doğru mu, hangi gerçek ölçüm destekliyor); puan hesabı ve ham kayıtlar düğmeyle; altında deneyin adımları, veri şeması, alarm dağılımı, servis haritası, model karneleri ve dakika dakika durum.
- *Karşılaştırma ("Hangi model daha iyi?"):* üç model için yakalama, yanlış alarm ve denge puanı (F1) ayrı adlarla; kazanan F1 ölçütüyle seçilir ve ölçüt yazılıdır; senaryo tablosunda dört ölçüt sekmesi.
- *Nasıl çalışır?:* verinin mağazadan sonuca yolculuğu, seçili deneyin gerçek sayılarıyla.
- *Asistan:* sonuçları sade dille anlatır (sorular dış bir yapay zekâ servisine gönderilir).

**Veri bütünlüğü ve güvenilirlik.**
- Tek uygunluk kuralı: F1 ve Top-1/Top-3 aynı deney kümesinden hesaplanır.
- Hedef işlem hiç gözlenmeyen deneyler otomatik geçersiz sayılır.
- Kuyruk: sipariş akışı sessizken arıza başlatmaz; takılan çalışan deney onarıldı; checkout koruyucusu.
- Analiz servisi 2 CPU ile sınırlandı (mağazanın yavaşlamasını önlemek için).
- Çağrı izi kalıcılığı ve eski izlerin yeniden kurulması.

## 10. Doğrulama

- Backend: 174 test geçti (`python -m pytest rootlens/services/analyzer/test_*.py`).
- Arayüz: gerçek veriyle tarayıcı testi `rootlens/tests/ui_smoke.py` (32 kontrol; masaüstü ve 390 px mobil; test hiçbir deney başlatmaz, yazma isteklerini engeller) geçti.
- Sayılar: `rootlens/tools/hesap_dogrulama.py`, ham dakikalık skor ve etiketlerden TP/FP/FN/TN, tüm ölçüleri ve Top-1/Top-3'ü bağımsız hesaplar ve ekrandakiyle karşılaştırır. Son çalıştırma: "Tüm sayılar bağımsız hesapla birebir tuttu".

## 11. Nasıl çalıştırılır

Ayrıntı için [BASLA.md](BASLA.md). Kısaca: Astronomy Shop ve RootLens `docker compose` ile başlatılır; arayüz `http://localhost:5173`, analiz servisi `http://localhost:8002`.

```
python rootlens/tools/rapor_sayilari.py      # rapordaki tabloları üretir
python rootlens/tools/hesap_dogrulama.py     # sayıları bağımsız doğrular
ROOTLENS_BROWSER=msedge python rootlens/tests/ui_smoke.py <çıktı-klasörü>   # arayüz testi
```

## 12. Gelecek çalışma

- Kilitlenmiş, ayrı bir test kümesi ve daha çok tekrar (her senaryo için en az 5 geçerli deney).
- %100 sepet hatası ve erişilemez servis için özel kök neden mantığı (sessizliği anomali sayma).
- Sürekli izleme ve alarm bildirimi; kalıcı çağrı izi depolaması.
- Eşik kuralı ile Autoencoder farkının anlamlılık testi (örneğin deney bazında yeniden örnekleme).
