# Sonuçların yeniden üretilmesi (RootLens)

Bu belge, makaledeki sayıların hangi betikle, hangi girdiden üretildiğini ve nasıl yinelenebileceğini özetler.

## Ortam
- Python 3.12.4, yalnızca CPU (GPU kullanılmadı). Kütüphane sürümleri: `requirements-modeller.txt`.
- Donanım: Intel Core i7-1195G7 (4 çekirdek / 8 iş parçacığı), 15,7 GB bellek, Windows 11.
- Veri toplama: Docker Compose ile Astronomy Shop + RootLens (`astronomy-shop/compose.rootlens.yaml`).

## Rastgelelik ve ayarlar
- Tüm modellerde tohum **0** (`model_karsilastirma.py`, sabit `SEED`). Tek çalıştırma yapılmıştır; farklı tohumlarla tekrar **yapılmamıştır** (makalede sınırlılık olarak belirtilmiştir).
- Hiperparametreler `model_karsilastirma.py` içindeki `make_model` ve LSTM bölümünde tanımlıdır; özeti Ek Materyal Tablo S8'dedir.
- Alarm eşiği yalnızca eğitim deneylerinden seçilir (4 katlı, deneye göre iç çapraz doğrulama). Test deneyi eşik seçiminde kullanılmaz.

## Adımlar
1. **Deney verisi**: `run_queue.py` arıza deneylerini sırayla çalıştırır (59 deney: 54 arıza, 5 normal). Ham veri `rootlens/data/` altındadır (git'e eklenmez).
2. **Özellik tablosu**: `export_results.py` ve ilgili aktarım betiği `.modeller_calisma/model_veri.json` dosyasını üretir (37 geçerli deney).
3. **Ana karşılaştırma**: `.venv-modeller/Scripts/python.exe model_karsilastirma.py` → `.modeller_calisma/model_sonuclari_genis.json` (≈ 69 dk). Not: `model_sonuclari.json` eski/hatalı bir dosyadır, kullanılmaz.
4. **Ek analizler** (hepsi `.modeller_calisma/` altına JSON yazar): `ek_temel_yontemler.py` (LR, z-maks), `ek_mikrorca.py` (sadeleştirilmiş PageRank), `ek_grafsiz.py` (çağrı grafiği çıkarılmış), `ek_hibrit*.py` (hibrit), `ek_stacking.py`, `ek_aciklanabilirlik.py`, `ek_istatistik.py` (makro/mikro, karışıklık matrisleri, Holm düzeltmeli Wilcoxon, senaryo tablosu).

## Veri ve kod erişilebilirliği
- Kaynak kod: https://github.com/betulyilddiz/GEDIK-2026-BITIRME-GRUP4. Veri seti (özellik tablosu ve deney özetleri): bu depodaki `deneyler/` klasörü.
- Ham log gövdeleri ve span öznitelikleri paylaşılacak arşivlerden çıkarılmıştır (`export_results.py`).

## Gizli bilgiler
- `.env` (örn. `GEMINI_API_KEY`) **gizlidir**, `.gitignore` ile dışarıda tutulur; paylaşılan arşive, veri setine veya makaleye eklenmemelidir. Yalnızca arayüzdeki isteğe bağlı Gemini açıklaması için gereklidir; makaledeki sonuçlar bu anahtara bağlı değildir.

## Bilinen sınırlar
Tek sistem (Astronomy Shop), tek çalıştırma/tohum, cart ve shipping senaryolarında az geçerli deney, çoklu arıza ve farklı yük koşulları denenmedi.
