// One place that knows every page: which of the 5 sections it belongs to, what it is called,
// what the section is for, and what the sensible next step is.
export const sections = [
  { path: "", step: 1, label: "Genel Bakış", short: "Genel", icon: "layers",
    name: "Siteyi tanı", hint: "Sistem nedir? Kim kimi çağırıyor?", help: "Örnek bir alışveriş sitesi. Bilerek bozuyoruz, RootLens bulsun.",
    next: { path: "servis", text: "Bir servisin gerçek verisine bak" } },
  { path: "servis", step: 2, label: "Servisler", short: "Servisler", icon: "route",
    name: "Veriye bak", hint: "Olay kaydı, ölçüm ve istek yolculuğu", help: "Sağlam ve bozuk hâli yan yana.",
    next: { path: "deney", text: "Test hatası ver" } },
  { path: "deney", step: 3, label: "Deney Laboratuvarı", short: "Deney", icon: "flask",
    name: "Test hatası ver", hint: "Kontrollü hata ver", help: "Bir parça seç, test hatası ver.",
    next: { path: "analiz", text: "Sonucu incele" },
    subs: [{ path: "deney/gecmis", label: "Geçmiş deneyler" }, { path: "deney/kuyruk", label: "Kuyruk" }] },
  { path: "analiz", step: 4, label: "Yapay Zekâ Analizi", short: "Analiz", icon: "target",
    name: "Kökü bul", hint: "Arıza nerede başladı?", help: "Hata nereden başladı?",
    next: { path: "basari", text: "Başarı sayılarına bak" } },
  { path: "basari", step: 5, label: "Başarı Karşılaştırması", short: "Başarı", icon: "bars",
    name: "Sonucu ölç", hint: "Ne kadar doğru buldu?", help: "RootLens ne kadar doğru buldu?",
    next: { path: "deney", text: "Yeni deney" } },
];

const legacy = {
  sonuc: ["analiz", "Deney sonucu"],
  karsilastirma: ["basari", "Modelleri karşılaştır"],
  servisler: ["servis", "Servis listesi"],
  loglar: ["servis", "Tüm loglar"],
};
const subLabels = { ayrinti: "Tüm ayrıntılar", kayitlar: "Ham kayıtlar" };

export function sectionOf(page) {
  if (legacy[page]) return sections.find((s) => s.path === legacy[page][0]);
  return sections.find((s) => s.path === page) || sections[0];
}

/** Breadcrumb trail for the current route: [{label, path?}], last item has no path. */
export function crumbsFor(parts, serviceTitle) {
  const page = parts[0] || "";
  const section = sectionOf(page);
  const trail = [{ label: section.label, path: section.path }];
  if (legacy[page]) {
    const sub = page === "sonuc" ? (parts[2] ? subLabels[parts[2]] : null) : page === "karsilastirma" && parts[1] ? subLabels[parts[1]] : null;
    trail.push({ label: legacy[page][1], path: sub ? (page === "sonuc" ? `sonuc/${parts[1]}` : "karsilastirma") : undefined });
    if (sub) trail.push({ label: sub });
  } else if (page === "analiz" && parts[1]) {
    trail.push({ label: "Deney " + parts[1].slice(0, 6) });
  } else if (page === "deney" && parts[1] === "yeni") {
    trail.push({ label: "Yeni deney", path: undefined });
  } else if (page === "servis" && serviceTitle) {
    trail.push({ label: serviceTitle });
  }
  trail[trail.length - 1] = { label: trail[trail.length - 1].label }; // the current page is not a link
  return trail;
}

export const isMainPage = (page) => sections.some((s) => s.path === page);
