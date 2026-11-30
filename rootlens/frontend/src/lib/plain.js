// Plain-language helpers: what each service does, and what the technical log lines mean.

/** Services in the order a newcomer should meet them. `main` ones are shown first. */
export const serviceCards = [
  { key: "payment", name: "Ödeme", what: "Müşterinin kartından parayı çeker", icon: "card", main: true },
  { key: "cart", name: "Sepet", what: "Müşterinin sepetindeki ürünleri tutar", icon: "cart", main: true },
  { key: "checkout", name: "Sipariş tamamlama", what: "Sipariş verilirken diğer servisleri sırayla çağırır", icon: "route", main: true },
  { key: "shipping", name: "Kargo", what: "Kargo ücretini ve gönderimi hesaplar", icon: "truck", main: true },
  { key: "ad", name: "Reklam", what: "Sayfada gösterilecek reklamı seçer", icon: "megaphone", main: true },
  { key: "currency", name: "Döviz", what: "Fiyatları para birimine çevirir", icon: "gauge", main: true },
  { key: "email", name: "E-posta", what: "Sipariş onay e-postasını gönderir", icon: "doc", main: true },
  { key: "product-catalog", name: "Ürün kataloğu", what: "Ürünlerin bilgisini sunar", icon: "box", main: true },
  { key: "recommendation", name: "Öneri", what: "“Bunu da beğenebilirsin” önerilerini üretir", icon: "sparkle" },
  { key: "frontend", name: "Mağaza sayfası", what: "Müşterinin gördüğü web sayfası", icon: "store" },
  { key: "frontend-proxy", name: "Mağaza girişi", what: "Gelen istekleri doğru servise yönlendirir", icon: "flow" },
  { key: "accounting", name: "Muhasebe", what: "Siparişleri muhasebeye kaydeder", icon: "doc" },
  { key: "fraud-detection", name: "Dolandırıcılık kontrolü", what: "Şüpheli siparişleri kontrol eder", icon: "search" },
  { key: "kafka", name: "Sipariş kuyruğu", what: "Servisler arasında mesaj taşır", icon: "layers" },
  { key: "quote", name: "Fiyat teklifi", what: "Kargo fiyat teklifini hesaplar", icon: "gauge" },
  { key: "image-provider", name: "Ürün görselleri", what: "Ürün fotoğraflarını sunar", icon: "box" },
  { key: "flagd", name: "Arıza anahtarı", what: "Test hatalarını açıp kapatan servis", icon: "bolt" },
  { key: "flagd-ui", name: "Arıza anahtarı paneli", what: "Arıza anahtarının ayar sayfası", icon: "gear" },
  { key: "load-generator", name: "Sahte müşteri üretici", what: "Siteye sürekli sahte alışveriş yaptırır", icon: "users" },
  { key: "telemetry-docs", name: "Belge sunucusu", what: "Ölçüm belgelerini sunar", icon: "doc" },
];
export const serviceCard = (key) => serviceCards.find((card) => card.key === key);

const messages = {
  "Charge request received.": "Ödeme isteği alındı",
  "Transaction complete.": "Ödeme tamamlandı",
  "User accessing index page": "Müşteri ana sayfayı açtı",
  "API request completed": "İstek tamamlandı",
  "Product Found": "Ürün bulundu",
  "Logs": "Kayıtlar toplandı",
  "Traces": "Çağrı izleri toplandı",
  "Metrics": "Ölçümler toplandı",
};

/** { text, original }: Turkish explanation when we know the message, otherwise the original text only. */
export function explainLog(body) {
  const known = messages[(body || "").trim()];
  return known ? { text: known, original: body } : { text: body || "", original: "" };
}

export const friendlyLevel = { info: "Normal", warn: "Uyarı", error: "Hata" };

export const callName = (name) => (!name || name === "span_duration_ms" ? "İç işlem" : name === "Charge" ? "Ödeme çekme" : name);
