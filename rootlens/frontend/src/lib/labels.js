// Plain Turkish names for everything the API reports. Technical names stay available for the detail pages.

export const services = {
  payment: "Ödeme", cart: "Sepet", ad: "Reklam", shipping: "Kargo", normal: "Normal çalışma",
};

/** Fixed categorical slot per experiment service (validated on the dark surface). */
export const serviceColors = {
  payment: "var(--series-1)", cart: "var(--series-2)", shipping: "var(--series-3)",
  ad: "var(--series-4)", normal: "var(--series-5)",
};

export const serviceIcons = { payment: "card", cart: "cart", ad: "megaphone", shipping: "truck", normal: "heart" };

export const presets = {
  payment: {
    variants: {
      "25%": "%25 ödeme hatası", "50%": "%50 ödeme hatası", "100%": "%100 ödeme hatası",
      latency: "Ödeme gecikmesi (500 ms, elle)", unreachable: "Ödeme servisi erişilemez",
    },
    short: { "25%": "%25 ödeme hatası", "50%": "%50 ödeme hatası", "100%": "%100 ödeme hatası", latency: "Ödeme gecikmesi", unreachable: "Ödeme erişilemez" },
    default: "25%",
    note: "Ödeme çağrıları başarısız olur veya yavaşlar; sipariş akışına etkisi izlenir. Yavaşlatma ODEME-YAVASLAT.cmd ile elle uygulanır.",
  },
  normal: {
    variants: { none: "Arıza uygulanmaz" },
    short: { none: "Arıza yok" },
    default: "none",
    note: "Arıza açmadan aynı ölçüm yapılır. Tüm servisler normal kabul edilir; modellerin boşuna alarm verip vermediği ölçülür.",
  },
  cart: {
    variants: { "25%": "%25 sepet boşaltma hatası", "50%": "%50 sepet boşaltma hatası", "100%": "%100 sepet boşaltma hatası" },
    short: { "25%": "%25 sepet hatası", "50%": "%50 sepet hatası", "100%": "%100 sepet hatası" },
    default: "100%",
    note: "Yalnız sepeti boşaltma işlemi etkilenir; görüntüleme ve ürün ekleme etkilenmez.",
  },
  ad: {
    variants: { on: "Reklam hatası (yaklaşık %10)", highcpu: "Reklam yüksek CPU yükü" },
    short: { on: "Reklam hatası (~%10)", highcpu: "Reklam yüksek CPU" },
    default: "on",
    note: "Rastlantısal hata: çağrı başına ~%10 olasılık, her dakikada garanti yok. Yüksek CPU: reklam servisi yavaşlar (kaynak darboğazı).",
  },
  shipping: {
    variants: { "5sec": "Kargo gecikmesi (5 sn)", "10sec": "Kargo gecikmesi (10 sn)" },
    short: { "5sec": "Kargo gecikmesi 5 sn", "10sec": "Kargo gecikmesi 10 sn" },
    default: "5sec",
    note: "Yalnız ABD dışı gönderimler yavaşlar. Bu trafik yoksa etki gözlenmez.",
  },
};

/** Per service: fault types and, inside each, the intensities the shop offers. [variant key, short label] */
export const faultTypes = {
  payment: [
    { key: "error", label: "Hata döndürme", icon: "x-circle", variants: [["25%", "%25"], ["50%", "%50"], ["100%", "%100"]] },
    { key: "slow", label: "Yavaşlatma", icon: "clock", variants: [["latency", "Ağ gecikmesi (elle)"]] },
    { key: "crash", label: "Çökme", icon: "power", variants: [["unreachable", "Servis erişilemez"]] },
  ],
  cart: [
    { key: "error", label: "Hata döndürme", icon: "x-circle", variants: [["25%", "%25"], ["50%", "%50"], ["100%", "%100"]] },
  ],
  ad: [
    { key: "error", label: "Hata döndürme", icon: "x-circle", variants: [["on", "yaklaşık %10"]] },
    { key: "cpu", label: "Kaynak yükü", icon: "cpu", variants: [["highcpu", "Yüksek CPU"]] },
  ],
  shipping: [
    { key: "slow", label: "Yavaşlatma", icon: "clock", variants: [["5sec", "5 saniye"], ["10sec", "10 saniye"]] },
  ],
  normal: [],
};

export const variantIcons = { "25%": "quarter", "50%": "half", "100%": "x-circle", latency: "clock", unreachable: "power", on: "spark", highcpu: "cpu", "5sec": "clock", "10sec": "clock", none: "heart" };

const shopNames = {
  payment: "Ödeme", cart: "Sepet", checkout: "Siparişi tamamlama", currency: "Döviz", email: "E-posta",
  shipping: "Kargo", "product-catalog": "Ürün kataloğu", recommendation: "Öneri", ad: "Reklam",
  frontend: "Mağaza arayüzü", "frontend-proxy": "Mağaza girişi", "image-provider": "Ürün görselleri",
  quote: "Fiyat teklifi", accounting: "Muhasebe", "fraud-detection": "Dolandırıcılık tespiti",
  kafka: "Sipariş kuyruğu", flagd: "Özellik bayrakları", "flagd-ui": "Bayrak paneli",
  "telemetry-docs": "Telemetri belgeleri", "load-generator": "Yük üreteci", "frontend-web": "Kullanıcı tarayıcısı",
  order: "Sipariş", valkey: "Önbellek", "valkey-cart": "Sepet önbelleği", postgresql: "Veritabanı",
};
/** Services that are part of the measurement set-up rather than the shop. */
export const outsideAnalysis = new Set(["load-generator", "frontend-web"]);
/** Observability tools report about themselves; they are not shop services. */
export const observabilityTools = new Set(["jaeger", "otelcol-contrib", "otel-collector", "prometheus", "grafana", "opensearch"]);

export const serviceName = (name) => shopNames[name] || name;
export const serviceTitle = (name) => (shopNames[name] ? `${shopNames[name]} (${name})` : name);

/** Only these three are AI models; the other method keys are data sources or combinations. */
/** Used by the Analysis and Success pages: highest overall success (F1) and fewest false alarms over all experiments. */
export const PRIMARY_MODEL = "Autoencoder";
export const aiMethods = ["OneClassSVM", "LocalOutlierFactor", "Autoencoder"];
export const modelColors = { OneClassSVM: "var(--series-1)", LocalOutlierFactor: "var(--series-2)", Autoencoder: "var(--series-3)" };
export const methods = {
  OneClassSVM: "One-Class SVM", LocalOutlierFactor: "LOF", Autoencoder: "Autoencoder", Fused: "Birleşik (M+L+T)",
  Prometheus: "Metrik", OpenSearch: "Log", Jaeger: "Trace",
  "Prometheus+OpenSearch": "Metrik+Log", "Prometheus+Jaeger": "Metrik+Trace", "OpenSearch+Jaeger": "Log+Trace",
};
export const methodName = (key) => methods[key] || key;

export const dataSources = [
  { key: "Prometheus", plain: "Sayılar", tech: "Metrik", tool: "Prometheus", icon: "gauge", text: "İstek hızı, hata oranı, süre" },
  { key: "OpenSearch", plain: "Kayıtlar", tech: "Log", tool: "OpenSearch", icon: "doc", text: "Servislerin yazdığı mesajlar" },
  { key: "Jaeger", plain: "Çağrı izleri", tech: "Trace", tool: "Jaeger", icon: "route", text: "Kim kimi, ne kadar sürede çağırdı" },
];
export const sourceByKey = Object.fromEntries(dataSources.map((s) => [s.key, s]));

/** Columns of the "which data caught the fault" matrix. */
export const matrixColumns = [
  { key: "Metrik", plain: "Sayılar", tech: "Yalnız metrik" },
  { key: "Log", plain: "Kayıtlar", tech: "Yalnız log" },
  { key: "Trace", plain: "Çağrı izleri", tech: "Yalnız trace" },
  { key: "Hepsi", plain: "Üçü birlikte", tech: "Üçü birlikte" },
];

export const roles = {
  root_candidate: { label: "Arızanın kaynağı", tone: "bad" },
  affected: { label: "Etkilenen", tone: "serious" },
  anomalous: { label: "Tuhaflık var", tone: "mid" },
};

export const phases = {
  baseline: "Normal davranış öğreniliyor",
  ready: "Normal ölçüm tamamlandı",
  fault: "Arıza izleniyor",
  complete: "Deney tamamlandı",
  cancelled: "Deney durduruldu",
};

export const stages = {
  reference: { label: "Normali öğrenme", tone: "reference" },
  control: { label: "Kontrol", tone: "control" },
  fault: { label: "Arıza", tone: "fault" },
};

/** Scenarios of the local order/payment laboratory (lab build). */
export const labScenarios = { down: "Servis hatası (HTTP 503)", slow: "Yanıt gecikmesi (3 sn)" };

export function variantLabel(service, variant, short = false) {
  const preset = presets[service];
  return (short ? preset?.short?.[variant] : preset?.variants?.[variant]) || labScenarios[variant] || variant || "";
}

export function runLabel(item, short = false) {
  const variant = item.fault_variant ?? item.configuration?.fault_variant;
  const load = item.load_profile ?? item.configuration?.load_profile;
  const text = variantLabel(item.service, variant, short);
  // The fault names already contain the service ("%100 ödeme hatası"), so the service is not repeated.
  return `${text && item.service !== "normal" ? text : services[item.service] || serviceName(item.service)}${load === "high" ? " · yüksek yük" : ""}`;
}

export function conditionTitle(condition, short = false) {
  const [service, variant, load] = condition.split(" / ");
  const text = variantLabel(service, variant, short);
  return `${service !== "normal" && text ? text : services[service] || service}${load === "high" ? " · yüksek yük" : ""}`;
}

/** Display order of the scenario rows in comparisons. */
export const conditionOrder = [
  "payment / 100% / normal", "payment / 25% / normal", "payment / 100% / high", "payment / latency / normal",
  "payment / unreachable / normal", "cart / 100% / normal", "shipping / 5sec / normal", "ad / highcpu / normal",
  "normal / none / normal",
];
export const conditionRank = (condition) => {
  const index = conditionOrder.indexOf(condition);
  return index < 0 ? 99 : index;
};
