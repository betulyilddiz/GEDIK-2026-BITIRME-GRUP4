# Çalışma Durumu

Son güncelleme: 2026-12-03

## Tamamlanan
- **Deney kuyruğu bitti:** 54 tamamlanmış arıza deneyi (37'si hesaba girdi, 17'si önceden belirlenen kurallarla dışarıda).
- **Arayüz (6 sayfa):** Özet, Deney, Sonuç, Karşılaştırma, Nasıl çalışır?, Asistan. Sonuç sayfası tek "Sonuç ve kanıt" kartıyla açılır. Tarayıcı testi (56 kontrol, masaüstü ve 390 px mobil) tamamı geçti.
- **Sayı doğrulaması:** `rootlens/tools/hesap_dogrulama.py` tüm ölçüleri ve Top-1/Top-3'ü bağımsız hesaplar; son çalıştırmada birebir tuttu.
- **Testler:** backend 189 test geçti; arayüz tarayıcı testi (masaüstü ve 390 px mobil) tamamı geçti.
- **Önceki sade arayüz** (4 bölüm) `gelistirme-v18` dalında ve `son-hal-12-01-2115` etiketinde saklı; güncel arayüz `pazar-arayuz` dalında.
- **Log dosyaları:** analiz servisi her dakika OpenSearch'teki yeni logları `rootlens/log_kayitlari/` altına günlük dosyalar olarak yazar: `odeme/` (ödeme servisi) ve `uygulama/<servis>/` (her servis ayrı klasörde), her biri `_saglikli` (INFO) ve `_sagliksiz` (WARN/ERROR) olarak ayrı. Mesajlar değiştirilmez; ödeme ve tüm sağlıksız kayıtların orijinal belgesi `.jsonl` olarak da tutulur. 3 günden eski dosyalar silinir. Ham kayıtlar sayfasındaki düğmelerle bir deneyin (normal / arıza dönemi ayrı) ya da son 1 saatin logları zip olarak indirilir.
- **5 yöntem × 4 veri türü (danışman önerisi):** SVM, Random Forest, XGBoost, LSTM ve Ensemble (dördünün puan ortalaması); her biri Metrik, Log (BERT), Trace ve Üçü birlikte verisiyle ayrı eğitildi (20 model). Arayüzdeki tüm model seçicileri ve tablolar bu modelleri gösterir (varsayılan XGBoost · Üçü birlikte; Karşılaştırma'da her veri türünün en iyisi çerçeveli). Eski beş model (One-Class SVM, LOF, Autoencoder, Isolation Forest, KNN) arayüzden çıkarıldı, sonuçları raporda kayıtlı. Güncelleme: `bash rootlens/tools/modelleri_guncelle.sh`.
- **Log dosyaları sayfası:** menüde "Log dosyaları": ödeme ve her servis ayrı, sağlıklı/sağlıksız ayrı; son satırlar ekranda, dosya ve orijinal .jsonl indirilebilir.
- **Yan menü:** ana sekmeler ve alt sekmeler (Sonuç → Ham kayıtlar, Teknik ayrıntılar; Karşılaştırma → Tüm tablolar; Yardım grubu).
- **Güvenilirlik:** sipariş akışı sessizken arıza başlatılmaz; checkout koruyucusu; analiz servisi 2 CPU ile sınırlı; çağrı izleri kalıcı saklanır.
- **Belgeler:** [GELISTIRME_VE_DENEY_RAPORU.md](GELISTIRME_VE_DENEY_RAPORU.md), [SUNUM_OZETI.md](SUNUM_OZETI.md).

## Ana sonuçlar (37 geçerli deney, bir deneyi dışarıda bırakma)
En iyi model Ensemble · Üçü birlikte: F1 %84,5 · Precision %88,2 · Yakalama %81,1 · Yanlış alarm %2,3 · Top-1 %85,6 · Top-3 %96,4.
Log metni olan 20 deneyde beş yöntemin hepsi en yüksek F1'i log verisiyle aldı (%79,0–%87,3; en yüksek Random Forest · Log). Tek veri türüyle en iyi F1: metrik %70,1, trace %71,8 (Ensemble).
Sepet %50 arızasını Ensemble hiçbir veri türünde yakalayamadı (logda iz yok). LSTM'deki zaman sızıntısı bulundu ve düzeltildi. Ayrıntı: [GELISTIRME_VE_DENEY_RAPORU.md](GELISTIRME_VE_DENEY_RAPORU.md) bölüm 6.5.

## Eksik / açık kalanlar
- %100 sepet boşaltma hatası için geçerli deney yok (`EmptyCart` arıza döneminde gözlenmedi).
- Kilitlenmiş ayrı test kümesi yok; model seçimi eski geliştirme kümesinde yapıldı.
- Ödeme gecikmesi (netem) elle uygulanır, kuyruğa eklenemez.
- Sürekli izleme / alarm bildirimi kapsam dışı.
- README'nin alt bölümleri eski haftalık notlardır (geliştirme geçmişi).

## Çalıştırma
Arayüz: http://localhost:5173 · Analiz servisi: http://localhost:8002 · Ayrıntı: [BASLA.md](BASLA.md).
