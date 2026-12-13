# RootLens

**Mikroservis sistemlerinde arızayı fark eden ve ilk bakılması gereken servisi gösteren bir sistem.**

MFK420 Mezuniyet Projesi · İstanbul Gedik Üniversitesi · Bilgisayar Mühendisliği · Grup 4

## Tanıtım videosu

[![RootLens tanıtım videosu](gorseller/video_onizleme.gif)](../../raw/main/tanitim/rootlens_demo.mp4)

▶ **[Videonun tamamını indir ve izle (2 dakika, sesli, 8 MB)](../../raw/main/tanitim/rootlens_demo.mp4)**

**İçindekiler:** [Problem ve çözüm](#problem-ve-çözüm) · [Ekran görüntüleri](#ekran-görüntüleri) · [Sistem mimarisi](#sistem-mimarisi) · [Sonuçlar](#deneyler-ve-sonuçlar) · [Kurulum](#kurulum) · [Ekip](#ekip)

## Problem ve çözüm

Bir mikroservis uygulamasında tek bir servis bozulunca hata diğer servislere de yayılır. Ekibe çok sayıda alarm düşer, ama asıl kaynak belli değildir.

RootLens **metrik, log ve trace** verilerini birlikte inceler, her servisi kendi normal davranışıyla karşılaştırır, arızayı fark eder ve olası kök neden servislerini sıralar.

## Ekran görüntüleri

### Sonuç: bozuk servis ve servis haritası
Ödeme servisi bilerek bozuldu; sistem kaynağı doğru gösterdi.

![Sonuç ve servis haritası](gorseller/sonuc_ve_servis_haritasi.png)

### Genel özet: tüm deneylerde yöntemlerin başarısı
![Panel özeti](gorseller/panel_ozet.png)

### Ham veriler: log, trace ve metrik
Aynı arıza üç veri kaynağında da görünür.

![Hatalı log satırları](gorseller/ham_loglar.png)

| Trace | Metrik |
|---|---|
| ![Trace kayıtları](gorseller/ham_trace.png) | ![Metrikler](gorseller/ham_metrik.png) |

## Sistem mimarisi

```mermaid
flowchart LR
    LG["Yük üreteci<br/>(sürekli trafik)"] --> AS["Astronomy Shop<br/>19 servis"]
    FL["flagd<br/>kontrollü arıza"] --> AS
    AS --> OT["OpenTelemetry<br/>Collector"]
    OT -->|metrik| PR[("Prometheus")]
    OT -->|log| OS[("OpenSearch")]
    OT -->|trace| JG[("Jaeger")]
    PR --> AN
    OS --> AN
    JG --> AN
    AN["RootLens Analyzer<br/>Python / FastAPI<br/>anomali + kök neden"] --> UI["Web paneli<br/>React"]
    AN --> AI["Yapay zekâ asistanı<br/>(Gemini, yalnız açıklar)"]
    AI --> UI
```

1. **Veri toplama:** OpenTelemetry; metrikler Prometheus'ta, loglar OpenSearch'te, trace'ler Jaeger'da.
2. **Pencereleme:** her servisin her dakikası bir örnek.
3. **Özellik çıkarma:** servisin kendi normaline göre sapma, BERT ile log yeniliği, çağrı grafiği bilgisi (38 özellik).
4. **Modeller:** SVM, Random Forest, XGBoost, LSTM; ortalamaları **Ensemble**.
5. **Karar:** alarm ve kök neden sıralaması. Yapay zekâ asistanı (Gemini) sonucu yalnız açıklar.

## Deneyler ve sonuçlar

Test ortamı OpenTelemetry **Astronomy Shop** (19 servis). Arızalar `flagd` ile ödeme, sepet, reklam ve kargo servislerinde oluşturuldu. 59 deneyin 37'si geçerli sayıldı (632 örnek: 111 arıza, 521 normal). Her deney sırayla eğitimin dışında bırakılıp sınandı.

| Yöntem | Duyarlılık | Kesinlik | F1 | Yanlış alarm | Top-1 |
|---|---|---|---|---|---|
| Eşik kuralı | 83,8 | 60,8 | 70,5 | 11,5 | – |
| SVM | 87,4 | 57,7 | 69,5 | 13,6 | 60,4 |
| Random Forest | 75,7 | 91,3 | 82,8 | 1,5 | 83,8 |
| XGBoost | 74,8 | 84,7 | 79,4 | 2,9 | 82,9 |
| LSTM | 78,4 | 77,0 | 77,7 | 5,0 | 78,4 |
| **Ensemble** | **81,1** | **88,2** | **84,5** | **2,3** | **85,6** |
| **Hibrit Ensemble** | **83,8** | **91,2** | **87,3** | **1,7** | **88,3** |

Değerler yüzdedir. Ensemble'da bozuk servis arıza dakikalarının %96,4'ünde ilk üç sırada; ilk alarm ortanca 231 saniyede gelir.

**Sınırlılıklar:** tek test uygulaması ve tek eğitim çalıştırması; sepet arızaları yakalanamadı; log metni yalnız 20 deneyde saklandı; Hibrit Ensemble'ın üstünlüğü istatistiksel olarak kesin değil.

## Kurulum

### Gereksinimler

| Gerekli | Açıklama |
|---|---|
| Windows 10 / 11 | Başlatma dosyaları (`.cmd`) Windows içindir |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | Docker Compose ile birlikte gelir; bütün servisler Docker'da çalışır |
| [Git](https://git-scm.com/downloads) | Depoyu indirmek için (ZIP olarak da indirilebilir) |
| Bellek ve disk | En az 16 GB RAM ve yaklaşık 20 GB boş disk önerilir |
| İnternet | İlk açılışta Docker imajları indirilir |
| Gemini API anahtarı | **İsteğe bağlı**; yalnız yapay zekâ asistanı için |

Python ya da Node.js kurmanız gerekmez; her şey Docker içinde çalışır.

### 1. Projeyi indirin

```bash
git clone https://github.com/betulyilddiz/GEDIK-2026-BITIRME-GRUP4.git
cd GEDIK-2026-BITIRME-GRUP4
```

Git kullanmıyorsanız: sayfanın üstündeki yeşil **Code → Download ZIP** ile indirip bir klasöre çıkarın.

### 2. Docker Desktop'ı açın

Docker'ın tamamen hazır olmasını bekleyin.

### 3. Sistemi başlatın

Ana klasördeki **`BASLAT.cmd`** dosyasına çift tıklayın. İlk açılış, indirme ve derleme nedeniyle uzun sürer. Adresler ekrana yazılana kadar pencereyi kapatmayın.

Yapay zekâ asistanını da kullanmak isterseniz `GEMINI-BASLAT.cmd` dosyasını çalıştırın; anahtarı gizli olarak sorar.

### 4. Paneli açın

| Adres | Ne var? |
|---|---|
| http://localhost:5173 | RootLens paneli |
| http://localhost:8080 | Astronomy Shop mağazası |
| http://localhost:8080/feature | Arıza ayarları (flagd) |

### 5. İlk deneyi yapın

1. Panelde **Deney** sayfasını açın, **Ödeme** servisini ve arıza türünü seçin.
2. **Kontrol et** ile metrik, log ve trace verisinin geldiğini doğrulayın.
3. **Deneyi başlat** deyin; yaklaşık 7–9 dakika normal ölçüm alınır.
4. **Arızayı aç** deyin.
5. Ölçüm bitince **Sonuç** sayfasında bozuk servisi ve kanıtları görün.

### Durdurma

```bash
cd astronomy-shop
docker compose -f compose.rootlens.yaml stop
docker compose --env-file compose.demo.env -f compose.yaml -f compose.full.yaml -f compose.observability.yaml stop
```

### Sorun yaşarsanız

| Sorun | Ne yapmalı |
|---|---|
| "Docker Desktop'u acin" yazıyor | Docker Desktop'ı açın, hazır olunca yeniden deneyin |
| Panel açılmıyor | `KONTROL.cmd` ile servislerin durumuna bakın |
| `5173` ya da `8080` portu dolu | O portu kullanan programı kapatın |
| Asistan yanıt vermiyor | `AI-KONTROL.cmd` ile Gemini bağlantısını sınayın |

Daha fazlası: [BASLA.md](BASLA.md) · [Kullanma kılavuzu (PDF)](RootLens_Kullanma_Kilavuzu.pdf) · [Sonuçları yeniden üretme](rootlens/tools/REPRODUCE.md)

## Klasörler

| Klasör | İçerik |
|---|---|
| [rootlens/](rootlens/) | Analiz servisi (Python/FastAPI), web paneli (React), model ve analiz betikleri |
| [astronomy-shop/](astronomy-shop/) | Test uygulaması ve Docker Compose dosyaları |
| [deneyler/](deneyler/) | Deney sonuçları ve grafikler |
| [sunum/](sunum/) | Proje süresince hazırlanan sunumlar |
| [gorseller/](gorseller/), [tanitim/](tanitim/) | Bu sayfadaki görseller ve tanıtım videosu |
| [arsiv/](arsiv/) | Eski sürüm notları |

## Ekip

| Üye | Görev alanı |
|---|---|
| Betül Yıldız | Mikroservis ve telemetri altyapısı |
| Muhammed Emir Tel | Anomali tespiti ve kök neden analizi |
| Fatıma İsali | RootLens uygulaması, test ve değerlendirme |

Proje danışmanı: Dr. Öğr. Üyesi Hikmet Canlı
