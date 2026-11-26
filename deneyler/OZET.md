# RootLens — ölçülmüş deney sonuçları

Kaynak: çalışan analyzer'ın `/study/report` çıktısı. Veri toplama politikası `spanmetrics_empty_trace_aware_v6`, etiket protokolü `control_all_services_normal_fault_target_only_v2`. Rapora alınan deney: 22; dışlanan: 5 (neden `rapor.json` içinde).

Tespit süresi = arıza onayından hedef serviste ilk alarmın oluştuğu ana kadar; 2 dk geçiş, dakika hizalaması, 60 sn pencere ve 20 sn veri beklemesi dahildir.

## Reklam · highcpu

2 deney · ortak etiketli servis aralığı 12 (6 arızalı, 6 normal) · kök neden aralığı 6

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %83,3 | %83,3 | %83,3 | %16,7 | %94,4 | %16,7 | %66,7 | 231 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 231 sn |
| Trace | %100,0 | %50,0 | %66,7 | %0,0 | %100,0 | %50,0 | %50,0 | 231 sn |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %66,7 | %100,0 | 231 sn |
| One-Class SVM | %75,0 | %100,0 | %85,7 | %33,3 | %88,9 | %100,0 | %100,0 | 231 sn |

**Ablasyon** (üç kaynağın da ölçüldüğü 12 aralık):

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %83,3 | %83,3 | %83,3 | %16,7 | %94,4 | %16,7 | %66,7 | 231 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 231 sn |
| Trace | %100,0 | %50,0 | %66,7 | %0,0 | %100,0 | %50,0 | %50,0 | 231 sn |
| Metrik+Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %83,3 | %100,0 | 231 sn |
| Metrik+Trace | %100,0 | %83,3 | %90,9 | %0,0 | %100,0 | %83,3 | %83,3 | 231 sn |
| Log+Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 231 sn |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %66,7 | %100,0 | 231 sn |

**Eşik taraması** (R = recall, YA = yanlış alarm; aynı ortak pencereler; varsayılan eşik 1):

| Yöntem | eşik 0.5 | eşik 1 | eşik 1.5 | eşik 2 | eşik 3 |
|---|---|---|---|---|---|
| Metrik | R %100,0 · YA %100,0 | R %83,3 · YA %16,7 | R %16,7 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| Log | R %100,0 · YA %100,0 | R %100,0 · YA %0,0 | R %16,7 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| Trace | R %100,0 · YA %100,0 | R %50,0 · YA %0,0 | R %50,0 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| Birleşik (M+L+T) | R %100,0 · YA %100,0 | R %100,0 · YA %0,0 | R %33,3 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| One-Class SVM | R %100,0 · YA %33,3 | R %100,0 · YA %33,3 | R %66,7 · YA %16,7 | R %50,0 · YA %16,7 | R %50,0 · YA %0,0 |

**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):

| Yöntem | yanlış alarm | kaçırılan | yayılım (etkilenen önde) | ilişkisiz sapma önde | kök neden eşitliği | aday yok |
|---|---|---|---|---|---|---|
| Metrik | 1 (ad) | 1 | 0 | 5 (checkout, shipping) | 0 | 0 |
| Log | 0 | 0 | 0 | 0 | 0 | 0 |
| Trace | 0 | 3 | 0 | 1 (frontend) | 0 | 2 |
| Birleşik (M+L+T) | 0 | 0 | 0 | 2 (checkout, recommendation) | 0 | 0 |
| One-Class SVM | 2 (frontend, frontend-proxy) | 0 | 0 | 0 | 0 | 0 |

Grafikler: `grafikler/01-ad-highcpu-*.svg`

## Sepet · %100 hata

3 deney · ortak etiketli servis aralığı 34 (9 arızalı, 25 normal) · kök neden aralığı 9

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %66,7 | %44,4 | %53,3 | %8,0 | %62,2 | %22,2 | %22,2 | 259 sn |
| Log | — | %0,0 | %0,0 | %0,0 | %34,4 | %0,0 | %0,0 | — |
| Trace | %0,0 | %0,0 | %0,0 | %4,0 | %41,8 | %0,0 | %0,0 | — |
| Birleşik (M+L+T) | %100,0 | %22,2 | %36,4 | %0,0 | %49,3 | %0,0 | %0,0 | 227 sn |
| One-Class SVM | %100,0 | %33,3 | %50,0 | %0,0 | %90,2 | %22,2 | %22,2 | 289 sn |

**Ablasyon** (üç kaynağın da ölçüldüğü 34 aralık):

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %66,7 | %44,4 | %53,3 | %8,0 | %62,2 | %22,2 | %22,2 | 259 sn |
| Log | — | %0,0 | %0,0 | %0,0 | %34,4 | %0,0 | %0,0 | — |
| Trace | %0,0 | %0,0 | %0,0 | %4,0 | %41,8 | %0,0 | %0,0 | — |
| Metrik+Log | %100,0 | %22,2 | %36,4 | %0,0 | %57,3 | %0,0 | %0,0 | 225 sn |
| Metrik+Trace | %66,7 | %22,2 | %33,3 | %4,0 | %52,9 | %0,0 | %11,1 | 225 sn |
| Log+Trace | — | %0,0 | %0,0 | %0,0 | %34,7 | %0,0 | %0,0 | — |
| Birleşik (M+L+T) | %100,0 | %22,2 | %36,4 | %0,0 | %49,3 | %0,0 | %0,0 | 227 sn |

**Eşik taraması** (R = recall, YA = yanlış alarm; aynı ortak pencereler; varsayılan eşik 1):

| Yöntem | eşik 0.5 | eşik 1 | eşik 1.5 | eşik 2 | eşik 3 |
|---|---|---|---|---|---|
| Metrik | R %88,9 · YA %92,0 | R %44,4 · YA %8,0 | R %22,2 · YA %0,0 | R %22,2 · YA %0,0 | R %22,2 · YA %0,0 |
| Log | R %88,9 · YA %88,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| Trace | R %66,7 · YA %92,0 | R %0,0 · YA %4,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| Birleşik (M+L+T) | R %100,0 · YA %100,0 | R %22,2 · YA %0,0 | R %22,2 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| One-Class SVM | R %77,8 · YA %8,0 | R %33,3 · YA %0,0 | R %33,3 · YA %0,0 | R %22,2 · YA %0,0 | R %22,2 · YA %0,0 |

**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):

| Yöntem | yanlış alarm | kaçırılan | yayılım (etkilenen önde) | ilişkisiz sapma önde | kök neden eşitliği | aday yok |
|---|---|---|---|---|---|---|
| Metrik | 6 (accounting, checkout, flagd, fraud-detection) | 5 | 0 | 7 (accounting, checkout) | 0 | 0 |
| Log | 0 | 9 | 0 | 5 (accounting, currency) | 0 | 4 |
| Trace | 2 (frontend, shipping) | 9 | 0 | 9 (email) | 0 | 0 |
| Birleşik (M+L+T) | 2 (flagd, shipping) | 7 | 0 | 9 (accounting, checkout, email) | 0 | 0 |
| One-Class SVM | 3 (flagd, quote, shipping) | 6 | 0 | 7 (accounting, email) | 0 | 0 |

Grafikler: `grafikler/02-cart-100-*.svg`

## Normal çalışma · arıza yok

3 deney · ortak etiketli servis aralığı 108 (0 arızalı, 108 normal) · kök neden aralığı 0

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %0,0 | — | %0,0 | %12,0 | — | — | — | — |
| Log | %0,0 | — | %0,0 | %0,9 | — | — | — | — |
| Trace | %0,0 | — | %0,0 | %13,9 | — | — | — | — |
| Birleşik (M+L+T) | %0,0 | — | %0,0 | %9,3 | — | — | — | — |
| One-Class SVM | %0,0 | — | %0,0 | %11,1 | — | — | — | — |

**Ablasyon** (üç kaynağın da ölçüldüğü 108 aralık):

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %0,0 | — | %0,0 | %12,0 | — | — | — | — |
| Log | %0,0 | — | %0,0 | %0,9 | — | — | — | — |
| Trace | %0,0 | — | %0,0 | %13,9 | — | — | — | — |
| Metrik+Log | %0,0 | — | %0,0 | %4,6 | — | — | — | — |
| Metrik+Trace | %0,0 | — | %0,0 | %13,9 | — | — | — | — |
| Log+Trace | %0,0 | — | %0,0 | %8,3 | — | — | — | — |
| Birleşik (M+L+T) | %0,0 | — | %0,0 | %9,3 | — | — | — | — |

**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):

| Yöntem | yanlış alarm | kaçırılan | yayılım (etkilenen önde) | ilişkisiz sapma önde | kök neden eşitliği | aday yok |
|---|---|---|---|---|---|---|
| Metrik | 24 (accounting, ad, checkout, currency) | 0 | 0 | 0 | 0 | 0 |
| Log | 3 (ad, checkout) | 0 | 0 | 0 | 0 | 0 |
| Trace | 15 (cart, checkout, email, frontend) | 0 | 0 | 0 | 0 | 0 |
| Birleşik (M+L+T) | 15 (cart, checkout, flagd, frontend) | 0 | 0 | 0 | 0 | 0 |
| One-Class SVM | 17 (ad, cart, checkout, currency) | 0 | 0 | 0 | 0 | 0 |

Grafikler: `grafikler/03-normal-none-*.svg`

## Ödeme · %100 hata

1 deney · ortak etiketli servis aralığı 12 (3 arızalı, 9 normal) · kök neden aralığı 3

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 227 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %0,0 | %0,0 | 227 sn |
| Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 227 sn |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 227 sn |
| One-Class SVM | %75,0 | %100,0 | %85,7 | %11,1 | %88,9 | %0,0 | %0,0 | 227 sn |

**Ablasyon** (üç kaynağın da ölçüldüğü 12 aralık):

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 227 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %0,0 | %0,0 | 227 sn |
| Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 227 sn |
| Metrik+Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 227 sn |
| Metrik+Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 227 sn |
| Log+Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 227 sn |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 227 sn |

**Eşik taraması** (R = recall, YA = yanlış alarm; aynı ortak pencereler; varsayılan eşik 1):

| Yöntem | eşik 0.5 | eşik 1 | eşik 1.5 | eşik 2 | eşik 3 |
|---|---|---|---|---|---|
| Metrik | R %100,0 · YA %100,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| Log | R %100,0 · YA %100,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| Trace | R %100,0 · YA %77,8 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| Birleşik (M+L+T) | R %100,0 · YA %100,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| One-Class SVM | R %100,0 · YA %22,2 | R %100,0 · YA %11,1 | R %100,0 · YA %11,1 | R %0,0 · YA %11,1 | R %0,0 · YA %0,0 |

**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):

| Yöntem | yanlış alarm | kaçırılan | yayılım (etkilenen önde) | ilişkisiz sapma önde | kök neden eşitliği | aday yok |
|---|---|---|---|---|---|---|
| Metrik | 2 (ad, flagd) | 0 | 0 | 0 | 0 | 0 |
| Log | 0 | 0 | 0 | 0 | 3 | 0 |
| Trace | 0 | 0 | 0 | 0 | 0 | 0 |
| Birleşik (M+L+T) | 1 (flagd) | 0 | 0 | 0 | 0 | 0 |
| One-Class SVM | 3 (checkout, flagd, recommendation) | 0 | 0 | 3 (email) | 0 | 0 |

Grafikler: `grafikler/04-payment-100-*.svg`

## Ödeme · %100 hata

3 deney · ortak etiketli servis aralığı 32 (9 arızalı, 23 normal) · kök neden aralığı 9

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %81,8 | %100,0 | %90,0 | %8,7 | %97,8 | %22,2 | %33,3 | 229 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 229 sn |
| Trace | %81,8 | %100,0 | %90,0 | %8,7 | %100,0 | %100,0 | %100,0 | 229 sn |
| Birleşik (M+L+T) | %90,0 | %100,0 | %94,7 | %4,3 | %100,0 | %100,0 | %100,0 | 229 sn |
| One-Class SVM | %75,0 | %100,0 | %85,7 | %13,0 | %97,8 | %100,0 | %100,0 | 229 sn |

**Ablasyon** (üç kaynağın da ölçüldüğü 32 aralık):

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %81,8 | %100,0 | %90,0 | %8,7 | %97,8 | %22,2 | %33,3 | 229 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 229 sn |
| Trace | %81,8 | %100,0 | %90,0 | %8,7 | %100,0 | %100,0 | %100,0 | 229 sn |
| Metrik+Log | %90,0 | %100,0 | %94,7 | %4,3 | %100,0 | %33,3 | %33,3 | 226 sn |
| Metrik+Trace | %81,8 | %100,0 | %90,0 | %8,7 | %100,0 | %100,0 | %100,0 | 226 sn |
| Log+Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 226 sn |
| Birleşik (M+L+T) | %90,0 | %100,0 | %94,7 | %4,3 | %100,0 | %100,0 | %100,0 | 229 sn |

**Eşik taraması** (R = recall, YA = yanlış alarm; aynı ortak pencereler; varsayılan eşik 1):

| Yöntem | eşik 0.5 | eşik 1 | eşik 1.5 | eşik 2 | eşik 3 |
|---|---|---|---|---|---|
| Metrik | R %100,0 · YA %95,7 | R %100,0 · YA %8,7 | R %100,0 · YA %4,3 | R %100,0 · YA %4,3 | R %100,0 · YA %4,3 |
| Log | R %100,0 · YA %82,6 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| Trace | R %100,0 · YA %69,6 | R %100,0 · YA %8,7 | R %100,0 · YA %4,3 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| Birleşik (M+L+T) | R %100,0 · YA %100,0 | R %100,0 · YA %4,3 | R %100,0 · YA %4,3 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| One-Class SVM | R %100,0 · YA %17,4 | R %100,0 · YA %13,0 | R %100,0 · YA %4,3 | R %100,0 · YA %4,3 | R %100,0 · YA %4,3 |

**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):

| Yöntem | yanlış alarm | kaçırılan | yayılım (etkilenen önde) | ilişkisiz sapma önde | kök neden eşitliği | aday yok |
|---|---|---|---|---|---|---|
| Metrik | 2 (checkout, email) | 0 | 0 | 3 (accounting, flagd) | 4 | 0 |
| Log | 0 | 0 | 0 | 0 | 0 | 0 |
| Trace | 2 (payment, shipping) | 0 | 0 | 0 | 0 | 0 |
| Birleşik (M+L+T) | 1 (checkout) | 0 | 0 | 0 | 0 | 0 |
| One-Class SVM | 5 (ad, checkout, currency, fraud-detection) | 0 | 0 | 0 | 0 | 0 |

Grafikler: `grafikler/05-payment-100-*.svg`

## Ödeme · 25%

1 deney · ortak etiketli servis aralığı 13 (3 arızalı, 10 normal) · kök neden aralığı 3

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %33,3 | %100,0 | 222 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 222 sn |
| Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 222 sn |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %66,7 | %100,0 | 222 sn |
| One-Class SVM | %50,0 | %100,0 | %66,7 | %30,0 | %96,7 | %33,3 | %100,0 | 222 sn |

**Ablasyon** (üç kaynağın da ölçüldüğü 13 aralık):

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %33,3 | %100,0 | 222 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 222 sn |
| Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 222 sn |
| Metrik+Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 222 sn |
| Metrik+Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 222 sn |
| Log+Trace | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 222 sn |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %66,7 | %100,0 | 222 sn |

**Eşik taraması** (R = recall, YA = yanlış alarm; aynı ortak pencereler; varsayılan eşik 1):

| Yöntem | eşik 0.5 | eşik 1 | eşik 1.5 | eşik 2 | eşik 3 |
|---|---|---|---|---|---|
| Metrik | R %100,0 · YA %100,0 | R %100,0 · YA %0,0 | R %33,3 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| Log | R %100,0 · YA %50,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %66,7 · YA %0,0 | R %66,7 · YA %0,0 |
| Trace | R %100,0 · YA %100,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| Birleşik (M+L+T) | R %100,0 · YA %100,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %33,3 · YA %0,0 |
| One-Class SVM | R %100,0 · YA %70,0 | R %100,0 · YA %30,0 | R %66,7 · YA %10,0 | R %66,7 · YA %0,0 | R %0,0 · YA %0,0 |

**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):

| Yöntem | yanlış alarm | kaçırılan | yayılım (etkilenen önde) | ilişkisiz sapma önde | kök neden eşitliği | aday yok |
|---|---|---|---|---|---|---|
| Metrik | 0 | 0 | 0 | 2 (checkout, flagd) | 0 | 0 |
| Log | 0 | 0 | 0 | 0 | 0 | 0 |
| Trace | 0 | 0 | 0 | 0 | 0 | 0 |
| Birleşik (M+L+T) | 0 | 0 | 0 | 1 (flagd) | 0 | 0 |
| One-Class SVM | 4 (accounting, cart, quote, shipping) | 0 | 0 | 2 (flagd, frontend) | 0 | 0 |

Grafikler: `grafikler/06-payment-25-*.svg`

## Ödeme · yavaşlatma (500 ms ağ gecikmesi)

3 deney · ortak etiketli servis aralığı 36 (9 arızalı, 27 normal) · kök neden aralığı 9

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %14,3 | %22,2 | %17,4 | %44,4 | %28,4 | %0,0 | %11,1 | 228 sn |
| Log | %0,0 | %0,0 | %0,0 | %3,7 | %45,3 | %0,0 | %0,0 | — |
| Trace | %60,0 | %100,0 | %75,0 | %22,2 | %100,0 | %100,0 | %100,0 | 227 sn |
| Birleşik (M+L+T) | %56,2 | %100,0 | %72,0 | %25,9 | %90,1 | %55,6 | %100,0 | 227 sn |
| One-Class SVM | %56,2 | %100,0 | %72,0 | %25,9 | %94,4 | %88,9 | %100,0 | 227 sn |

**Ablasyon** (üç kaynağın da ölçüldüğü 36 aralık):

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %14,3 | %22,2 | %17,4 | %44,4 | %28,4 | %0,0 | %11,1 | 228 sn |
| Log | %0,0 | %0,0 | %0,0 | %3,7 | %45,3 | %0,0 | %0,0 | — |
| Trace | %60,0 | %100,0 | %75,0 | %22,2 | %100,0 | %100,0 | %100,0 | 227 sn |
| Metrik+Log | %14,3 | %11,1 | %12,5 | %22,2 | %32,7 | %11,1 | %11,1 | 228 sn |
| Metrik+Trace | %52,9 | %100,0 | %69,2 | %29,6 | %89,7 | %66,7 | %100,0 | 227 sn |
| Log+Trace | %64,3 | %100,0 | %78,3 | %18,5 | %100,0 | %100,0 | %100,0 | 227 sn |
| Birleşik (M+L+T) | %56,2 | %100,0 | %72,0 | %25,9 | %90,1 | %55,6 | %100,0 | 227 sn |

**Eşik taraması** (R = recall, YA = yanlış alarm; aynı ortak pencereler; varsayılan eşik 1):

| Yöntem | eşik 0.5 | eşik 1 | eşik 1.5 | eşik 2 | eşik 3 |
|---|---|---|---|---|---|
| Metrik | R %88,9 · YA %100,0 | R %22,2 · YA %44,4 | R %11,1 · YA %22,2 | R %11,1 · YA %18,5 | R %11,1 · YA %11,1 |
| Log | R %88,9 · YA %85,2 | R %0,0 · YA %3,7 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| Trace | R %100,0 · YA %85,2 | R %100,0 · YA %22,2 | R %100,0 · YA %11,1 | R %100,0 · YA %0,0 | R %66,7 · YA %0,0 |
| Birleşik (M+L+T) | R %100,0 · YA %100,0 | R %100,0 · YA %25,9 | R %77,8 · YA %14,8 | R %11,1 · YA %3,7 | R %0,0 · YA %0,0 |
| One-Class SVM | R %100,0 · YA %40,7 | R %100,0 · YA %25,9 | R %100,0 · YA %14,8 | R %100,0 · YA %11,1 | R %33,3 · YA %3,7 |

**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):

| Yöntem | yanlış alarm | kaçırılan | yayılım (etkilenen önde) | ilişkisiz sapma önde | kök neden eşitliği | aday yok |
|---|---|---|---|---|---|---|
| Metrik | 17 (accounting, cart, checkout, currency) | 7 | 0 | 7 (cart, flagd, frontend-proxy, recommendation) | 0 | 2 |
| Log | 1 (currency) | 9 | 0 | 3 (ad) | 0 | 6 |
| Trace | 6 (currency, email, frontend, frontend-proxy) | 0 | 0 | 0 | 0 | 0 |
| Birleşik (M+L+T) | 9 (accounting, cart, currency, frontend) | 0 | 0 | 4 (cart, flagd) | 0 | 0 |
| One-Class SVM | 14 (accounting, cart, checkout, currency) | 0 | 0 | 1 (checkout) | 0 | 0 |

Grafikler: `grafikler/07-payment-latency-*.svg`

## Ödeme · unreachable

3 deney · ortak etiketli servis aralığı 38 (9 arızalı, 29 normal) · kök neden aralığı 9

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %69,2 | %100,0 | %81,8 | %13,8 | %100,0 | %0,0 | %33,3 | 233 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 233 sn |
| Trace | %60,0 | %100,0 | %75,0 | %20,7 | %98,3 | %0,0 | %0,0 | 233 sn |
| Birleşik (M+L+T) | %90,0 | %100,0 | %94,7 | %3,4 | %100,0 | %0,0 | %33,3 | 233 sn |
| One-Class SVM | %52,9 | %100,0 | %69,2 | %27,6 | %94,8 | %0,0 | %0,0 | 233 sn |

**Ablasyon** (üç kaynağın da ölçüldüğü 38 aralık):

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %69,2 | %100,0 | %81,8 | %13,8 | %100,0 | %0,0 | %33,3 | 233 sn |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %100,0 | %100,0 | 233 sn |
| Trace | %60,0 | %100,0 | %75,0 | %20,7 | %98,3 | %0,0 | %0,0 | 233 sn |
| Metrik+Log | %100,0 | %100,0 | %100,0 | %0,0 | %100,0 | %0,0 | %33,3 | 233 sn |
| Metrik+Trace | %64,3 | %100,0 | %78,3 | %17,2 | %100,0 | %0,0 | %100,0 | 233 sn |
| Log+Trace | %90,0 | %100,0 | %94,7 | %3,4 | %100,0 | %0,0 | %100,0 | 233 sn |
| Birleşik (M+L+T) | %90,0 | %100,0 | %94,7 | %3,4 | %100,0 | %0,0 | %33,3 | 233 sn |

**Eşik taraması** (R = recall, YA = yanlış alarm; aynı ortak pencereler; varsayılan eşik 1):

| Yöntem | eşik 0.5 | eşik 1 | eşik 1.5 | eşik 2 | eşik 3 |
|---|---|---|---|---|---|
| Metrik | R %100,0 · YA %100,0 | R %100,0 · YA %13,8 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| Log | R %100,0 · YA %79,3 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| Trace | R %100,0 · YA %93,1 | R %100,0 · YA %20,7 | R %100,0 · YA %3,4 | R %100,0 · YA %3,4 | R %100,0 · YA %3,4 |
| Birleşik (M+L+T) | R %100,0 · YA %100,0 | R %100,0 · YA %3,4 | R %100,0 · YA %3,4 | R %100,0 · YA %0,0 | R %100,0 · YA %0,0 |
| One-Class SVM | R %100,0 · YA %48,3 | R %100,0 · YA %27,6 | R %100,0 · YA %20,7 | R %100,0 · YA %13,8 | R %100,0 · YA %13,8 |

**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):

| Yöntem | yanlış alarm | kaçırılan | yayılım (etkilenen önde) | ilişkisiz sapma önde | kök neden eşitliği | aday yok |
|---|---|---|---|---|---|---|
| Metrik | 7 (accounting, currency, email, flagd) | 0 | 0 | 1 (flagd) | 8 | 0 |
| Log | 1 (ad) | 0 | 0 | 0 | 0 | 0 |
| Trace | 6 (cart, frontend, frontend-proxy, product-catalog) | 0 | 0 | 9 (checkout) | 0 | 0 |
| Birleşik (M+L+T) | 2 (cart, flagd) | 0 | 0 | 1 (flagd) | 8 | 0 |
| One-Class SVM | 12 (accounting, ad, cart, checkout) | 0 | 0 | 7 (checkout, flagd) | 2 | 0 |

Grafikler: `grafikler/08-payment-unreachable-*.svg`

## Kargo · 5 sn gecikme (ABD dışı)

3 deney · ortak etiketli servis aralığı 36 (9 arızalı, 27 normal) · kök neden aralığı 9

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %26,1 | %66,7 | %37,5 | %63,0 | %66,7 | %33,3 | %55,6 | 282 sn |
| Log | — | %0,0 | %0,0 | %0,0 | %37,7 | %0,0 | %0,0 | — |
| Trace | %14,3 | %22,2 | %17,4 | %44,4 | %42,0 | %0,0 | %11,1 | 228 sn |
| Birleşik (M+L+T) | %33,3 | %66,7 | %44,4 | %44,4 | %59,7 | %22,2 | %44,4 | 282 sn |
| One-Class SVM | %38,1 | %88,9 | %53,3 | %48,1 | %76,5 | %66,7 | %77,8 | 223 sn |

**Ablasyon** (üç kaynağın da ölçüldüğü 36 aralık):

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %26,1 | %66,7 | %37,5 | %63,0 | %66,7 | %33,3 | %55,6 | 282 sn |
| Log | — | %0,0 | %0,0 | %0,0 | %37,7 | %0,0 | %0,0 | — |
| Trace | %14,3 | %22,2 | %17,4 | %44,4 | %42,0 | %0,0 | %11,1 | 228 sn |
| Metrik+Log | %42,9 | %66,7 | %52,2 | %29,6 | %66,7 | %44,4 | %66,7 | 282 sn |
| Metrik+Trace | %28,6 | %66,7 | %40,0 | %55,6 | %62,6 | %22,2 | %55,6 | 282 sn |
| Log+Trace | %0,0 | %0,0 | %0,0 | %33,3 | %39,1 | %0,0 | %0,0 | — |
| Birleşik (M+L+T) | %33,3 | %66,7 | %44,4 | %44,4 | %59,7 | %22,2 | %44,4 | 282 sn |

**Eşik taraması** (R = recall, YA = yanlış alarm; aynı ortak pencereler; varsayılan eşik 1):

| Yöntem | eşik 0.5 | eşik 1 | eşik 1.5 | eşik 2 | eşik 3 |
|---|---|---|---|---|---|
| Metrik | R %77,8 · YA %100,0 | R %66,7 · YA %63,0 | R %66,7 · YA %25,9 | R %66,7 · YA %22,2 | R %66,7 · YA %14,8 |
| Log | R %77,8 · YA %77,8 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 | R %0,0 · YA %0,0 |
| Trace | R %100,0 · YA %85,2 | R %22,2 · YA %44,4 | R %0,0 · YA %33,3 | R %0,0 · YA %22,2 | R %0,0 · YA %18,5 |
| Birleşik (M+L+T) | R %88,9 · YA %100,0 | R %66,7 · YA %44,4 | R %66,7 · YA %22,2 | R %0,0 · YA %14,8 | R %0,0 · YA %0,0 |
| One-Class SVM | R %88,9 · YA %51,9 | R %88,9 · YA %48,1 | R %88,9 · YA %37,0 | R %66,7 · YA %25,9 | R %44,4 · YA %18,5 |

**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):

| Yöntem | yanlış alarm | kaçırılan | yayılım (etkilenen önde) | ilişkisiz sapma önde | kök neden eşitliği | aday yok |
|---|---|---|---|---|---|---|
| Metrik | 23 (accounting, ad, cart, checkout) | 3 | 0 | 6 (cart, checkout, frontend-proxy, recommendation) | 0 | 0 |
| Log | 0 | 9 | 0 | 0 | 0 | 9 |
| Trace | 12 (cart, checkout, frontend, frontend-proxy) | 7 | 0 | 6 (cart, checkout, flagd, product-catalog) | 0 | 3 |
| Birleşik (M+L+T) | 15 (cart, checkout, email, flagd) | 3 | 0 | 6 (cart, flagd, frontend-proxy, product-catalog) | 0 | 1 |
| One-Class SVM | 18 (ad, cart, checkout, email) | 1 | 0 | 2 (checkout) | 0 | 1 |

Grafikler: `grafikler/09-shipping-5sec-*.svg`

## Tüm deneyler birlikte

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %44,6 | %71,9 | %55,0 | %19,3 | %77,9 | %21,1 | %42,1 | 230 sn |
| Log | %93,8 | %52,6 | %67,4 | %0,8 | %74,2 | %47,4 | %47,4 | 229 sn |
| Trace | %47,5 | %66,7 | %55,5 | %15,9 | %81,1 | %47,4 | %49,1 | 228 sn |
| Birleşik (M+L+T) | %60,3 | %82,5 | %69,6 | %11,7 | %84,9 | %43,9 | %64,9 | 229 sn |
| One-Class SVM | %50,5 | %87,7 | %64,1 | %18,6 | %91,5 | %56,1 | %63,2 | 228 sn |

**Ablasyon:**

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %44,6 | %71,9 | %55,0 | %19,3 | %77,9 | %21,1 | %42,1 | 230 sn |
| Log | %93,8 | %52,6 | %67,4 | %0,8 | %74,2 | %47,4 | %47,4 | 229 sn |
| Trace | %47,5 | %66,7 | %55,5 | %15,9 | %81,1 | %47,4 | %49,1 | 228 sn |
| Metrik+Log | %66,1 | %68,4 | %67,2 | %7,6 | %79,4 | %33,3 | %43,9 | 228 sn |
| Metrik+Trace | %50,0 | %80,7 | %61,7 | %17,4 | %85,5 | %49,1 | %77,2 | 228 sn |
| Log+Trace | %61,9 | %68,4 | %65,0 | %9,1 | %81,9 | %52,6 | %68,4 | 227 sn |
| Birleşik (M+L+T) | %60,3 | %82,5 | %69,6 | %11,7 | %84,9 | %43,9 | %64,9 | 229 sn |

Analiz süresi (sunucuda, deney başına): medyan 1380 ms, en fazla 3696 ms (22 deney).

## Yerel laboratuvar (order → payment, 10 sn pencere)

### order / down · 3/3 tamamlanan tekrar

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %100,0 | %100,0 | %100,0 | %0,0 | — | %100,0 | — | — |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | — | %100,0 | — | — |
| Trace | %85,7 | %100,0 | %92,3 | %8,3 | — | %100,0 | — | — |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | — | %100,0 | — | — |
| One-Class SVM | %85,7 | %100,0 | %92,3 | %8,3 | — | %100,0 | — | — |

### order / slow · 3/3 tamamlanan tekrar

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %75,0 | %100,0 | %85,7 | %16,7 | — | %100,0 | — | — |
| Log | — | %0,0 | %0,0 | %0,0 | — | %0,0 | — | — |
| Trace | %85,7 | %100,0 | %92,3 | %8,3 | — | %100,0 | — | — |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | — | %100,0 | — | — |
| One-Class SVM | %75,0 | %100,0 | %85,7 | %16,7 | — | %100,0 | — | — |

### payment / down · 3/3 tamamlanan tekrar

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %100,0 | %100,0 | %100,0 | %0,0 | — | %0,0 | — | — |
| Log | %100,0 | %100,0 | %100,0 | %0,0 | — | %0,0 | — | — |
| Trace | %92,3 | %100,0 | %96,0 | %16,7 | — | %100,0 | — | — |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | — | %100,0 | — | — |
| One-Class SVM | %85,7 | %100,0 | %92,3 | %33,3 | — | %100,0 | — | — |

### payment / slow · 3/3 tamamlanan tekrar

| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |
|---|---|---|---|---|---|---|---|---|
| Metrik | %100,0 | %100,0 | %100,0 | %0,0 | — | %100,0 | — | — |
| Log | — | %0,0 | %0,0 | %0,0 | — | %0,0 | — | — |
| Trace | %100,0 | %100,0 | %100,0 | %0,0 | — | %100,0 | — | — |
| Birleşik (M+L+T) | %100,0 | %100,0 | %100,0 | %0,0 | — | %100,0 | — | — |
| One-Class SVM | %92,3 | %100,0 | %96,0 | %16,7 | — | %100,0 | — | — |
