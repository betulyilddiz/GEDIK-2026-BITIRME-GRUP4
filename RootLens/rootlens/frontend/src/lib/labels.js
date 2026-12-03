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
      "25%": "4 ödemeden 1'i reddedilir", "50%": "Ödemelerin yarısı reddedilir", "100%": "Hiçbir ödeme yapılamaz",
      latency: "Ödeme çok yavaşlar (elle)", unreachable: "Ödeme servisi çöker",
    },
    short: { "25%": "4'te 1 reddedilir", "50%": "Yarısı reddedilir", "100%": "Hiçbiri geçmez", latency: "Çok yavaşlar", unreachable: "Servis çöker" },
    default: "100%",
    note: "Ödeme çağrıları başarısız olur veya yavaşlar; sipariş akışına etkisi izlenir. Yavaşlatma ODEME-YAVASLAT.cmd ile elle uygulanır.",
  },
  normal: {
    variants: { none: "Arıza uygulanmaz" },
    short: { none: "Arıza yok" },
    default: "none",
    note: "Arıza açmadan aynı ölçüm yapılır. Tüm servisler normal kabul edilir; modellerin boşuna alarm verip vermediği ölçülür.",
  },
  cart: {
    variants: { "25%": "Sepet boşaltma 4'te 1 başarısız", "50%": "Sepet boşaltmanın yarısı başarısız", "100%": "Sepet hiç boşaltılamaz" },
    short: { "25%": "4'te 1 başarısız", "50%": "Yarısı başarısız", "100%": "Hiç boşaltılamaz" },
    default: "100%",
    note: "Yalnız sepeti boşaltma işlemi etkilenir; görüntüleme ve ürün ekleme etkilenmez.",
  },
  ad: {
    variants: { on: "Reklam arada hata verir (~%10)", highcpu: "Reklam servisi aşırı yüklenir (CPU)" },
    short: { on: "Arada hata verir", highcpu: "Aşırı yüklenir" },
    default: "on",
    note: "Rastlantısal hata: çağrı başına ~%10 olasılık, her dakikada garanti yok. Yüksek CPU: reklam servisi yavaşlar (kaynak darboğazı).",
  },
  shipping: {
    variants: { "5sec": "Kargo 5 saniye gecikir", "10sec": "Kargo 10 saniye gecikir" },
    short: { "5sec": "5 sn gecikir", "10sec": "10 sn gecikir" },
    default: "5sec",
    note: "Yalnız ABD dışı gönderimler yavaşlar. Bu trafik yoksa etki gözlenmez.",
  },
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

/** Five methods (as the advisor asked), each trained separately on each data type: metric, log, trace and all three.
 *  A model key is "<method>_<source>" (e.g. "xgb_log"). Evaluated leave-one-experiment-out by
 *  rootlens/tools/model_karsilastirma.py. */
export const methodKeys = ["svm", "rf", "xgb", "lstm", "ens"];
export const methodTitles = { svm: "SVM", rf: "Random Forest", xgb: "XGBoost", lstm: "LSTM", ens: "Ensemble" };
export const sourceKeys = ["metric", "log", "trace", "all"];
export const sourceTitles = { metric: "Metrik", log: "Log", trace: "Trace", all: "Üçü birlikte" };
export const modelKey = (method, source = "all") => `${method}_${source}`;
export const modelMethod = (key) => String(key).split("_")[0];
export const modelSource = (key) => String(key).split("_")[1];
/** Every model: method by method, each on metric, log, trace and all three. */
export const aiMethods = methodKeys.flatMap((m) => sourceKeys.map((s) => modelKey(m, s)));
/** One per method: the method on all three data types. */
export const mainModels = methodKeys.map((m) => modelKey(m));
export const defaultModel = "xgb_all";
export const modelGroup = Object.fromEntries(aiMethods.map((key) => [key, methodTitles[modelMethod(key)]]));
export const modelGroupTitles = Object.fromEntries(Object.values(methodTitles).map((t) => [t, t]));
export const sourceColors = { metric: "var(--series-1)", log: "var(--series-2)", trace: "var(--series-3)", all: "var(--series-4)" };
export const modelColors = Object.fromEntries(aiMethods.map((key) => [key, sourceColors[modelSource(key)]]));
export const methods = {
  ...Object.fromEntries(aiMethods.map((key) => [key, `${methodTitles[modelMethod(key)]} · ${sourceTitles[modelSource(key)]}`])),
  Fused: "Birleşik (M+L+T)",
  Prometheus: "Metrik", OpenSearch: "Log", Jaeger: "Trace",
  "Prometheus+OpenSearch": "Metrik+Log", "Prometheus+Jaeger": "Metrik+Trace", "OpenSearch+Jaeger": "Log+Trace",
};
export const methodName = (key) => methods[key] || key;

export const dataSources = [
  { key: "Prometheus", plain: "Metrikler", tech: "Metrik", tool: "Prometheus", icon: "gauge", text: "İstek hızı, hata oranı, süre" },
  { key: "OpenSearch", plain: "Loglar", tech: "Log", tool: "OpenSearch", icon: "doc", text: "Servislerin yazdığı mesajlar" },
  { key: "Jaeger", plain: "Trace", tech: "Trace", tool: "Jaeger", icon: "route", text: "Kim kimi, ne kadar sürede çağırdı" },
];
export const sourceByKey = Object.fromEntries(dataSources.map((s) => [s.key, s]));

/** Columns of the "which data caught the fault" matrix. */
export const matrixColumns = [
  { key: "Metrik", plain: "Metrikler", tech: "Yalnız metrik" },
  { key: "Log", plain: "Loglar", tech: "Yalnız log" },
  { key: "Trace", plain: "Trace", tech: "Yalnız trace" },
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
  return `${services[item.service] || serviceName(item.service)}${text && item.service !== "normal" ? " · " + text : ""}${load === "high" ? " · yüksek yük" : ""}`;
}

export function conditionTitle(condition, short = false) {
  const [service, variant, load] = condition.split(" / ");
  const text = variantLabel(service, variant, short);
  return `${services[service] || service}${service !== "normal" && text ? " · " + text : ""}${load === "high" ? " · yüksek yük" : ""}`;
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
