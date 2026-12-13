# Çalışma Durumu

Son güncelleme: 2026-12-01

## Tamamlanan
- **Deney kuyruğu bitti:** 54 tamamlanmış arıza deneyi (37'si hesaba girdi, 17'si önceden belirlenen kurallarla dışarıda).
- **Arayüz (6 sayfa):** Özet, Deney, Sonuç, Karşılaştırma, Nasıl çalışır?, Asistan. Sonuç sayfası tek "Sonuç ve kanıt" kartıyla açılır. Tarayıcı testi (32 kontrol, masaüstü ve 390 px mobil): Karşılaştırma sayfası telefonda 149 px yana taşıyor, geri kalanı geçti.
- **Sayı doğrulaması:** `rootlens/tools/hesap_dogrulama.py` tüm ölçüleri ve Top-1/Top-3'ü bağımsız hesaplar; son çalıştırmada birebir tuttu.
- **Testler:** backend 174 test geçti; arayüz tarayıcı testi geçti.
- **Önceki sade arayüz** (4 bölüm) `gelistirme-v18` dalında ve `son-hal-12-01-2115` etiketinde saklı; güncel arayüz `pazar-arayuz` dalında.
- **Log dosyaları:** analiz servisi her dakika OpenSearch'teki yeni logları `rootlens/log_kayitlari/` altına günlük dosyalar olarak yazar: `odeme/` (ödeme servisi) ve `uygulama/<servis>/` (her servis ayrı klasörde), her biri `_saglikli` (INFO) ve `_sagliksiz` (WARN/ERROR) olarak ayrı. Mesajlar değiştirilmez; ödeme ve tüm sağlıksız kayıtların orijinal belgesi `.jsonl` olarak da tutulur. 3 günden eski dosyalar silinir. Ham kayıtlar sayfasındaki düğmelerle bir deneyin (normal / arıza dönemi ayrı) ya da son 1 saatin logları zip olarak indirilir.
- **Beş model:** One-Class SVM, LOF, Autoencoder ve sonradan eklenen Isolation Forest ile KNN. Karşılaştırma ve Sonuç sayfalarında tek model raporu tablosu: Precision, Recall, F1, yanlış alarm ve karmaşıklık matrisi (TP/FN/FP/TN) yan yana; kazanan F1'e göre.
- **Log dosyaları sayfası:** menüde "Log dosyaları": ödeme ve her servis ayrı, sağlıklı/sağlıksız ayrı; son satırlar ekranda, dosya ve orijinal .jsonl indirilebilir.
- **Yan menü:** ana sekmeler ve alt sekmeler (Sonuç → Ham kayıtlar, Teknik ayrıntılar; Karşılaştırma → Tüm tablolar; Yardım grubu).
- **Güvenilirlik:** sipariş akışı sessizken arıza başlatılmaz; checkout koruyucusu; analiz servisi 2 CPU ile sınırlı; çağrı izleri kalıcı saklanır.
- **Belgeler:** [GELISTIRME_VE_DENEY_RAPORU.md](GELISTIRME_VE_DENEY_RAPORU.md), [SUNUM_OZETI.md](SUNUM_OZETI.md).

## Ana sonuçlar (Autoencoder, üç veri birlikte)
Yakalama %84,7 · Yanlış alarm %10,7 · Precision %62,7 · F1 %72,0 · Top-1 %63,1 · Top-3 %70,3 · alarm süresi ortanca 229 sn.
Yapay zekâsız eşik kuralı F1 %70,5: yapay zekâ üstünlüğü iddia edilmez.

## Eksik / açık kalanlar
- %100 sepet boşaltma hatası için geçerli deney yok (`EmptyCart` arıza döneminde gözlenmedi).
- Kilitlenmiş ayrı test kümesi yok; model seçimi eski geliştirme kümesinde yapıldı.
- Ödeme gecikmesi (netem) elle uygulanır, kuyruğa eklenemez.
- Sürekli izleme / alarm bildirimi kapsam dışı.
- README'nin alt bölümleri eski haftalık notlardır (geliştirme geçmişi).

## Çalıştırma
Arayüz: http://localhost:5173 · Analiz servisi: http://localhost:8002 · Ayrıntı: [BASLA.md](BASLA.md).
