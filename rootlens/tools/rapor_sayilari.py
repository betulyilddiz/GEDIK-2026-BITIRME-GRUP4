"""Writes the numbers of the report straight from the running analyzer, so no figure is typed by hand.

Run (RootLens open on :8002):  python rootlens/tools/rapor_sayilari.py [output.md]
Everything printed comes from /study/runs, /study/sources, /study/report and /study/runs/{id}/fault-stats.
"""
import json
import sys
import urllib.request
from collections import Counter, defaultdict
from statistics import median

API = "http://localhost:8002"
sys.stdout.reconfigure(encoding="utf-8")


def get(path):
    with urllib.request.urlopen(API + path, timeout=60) as response:
        return json.load(response)


def pct(value):
    return "—" if value is None else f"%{value * 100:.1f}".replace(".", ",")


def ratio(a, b):
    return None if not b else a / b


runs_raw = get("/study/runs")
runs = runs_raw if isinstance(runs_raw, list) else runs_raw["runs"]
sources = get("/study/sources")
report = get("/study/report")

FAULT_NAMES = {
    ("payment", "25%"): "%25 ödeme hatası", ("payment", "50%"): "%50 ödeme hatası", ("payment", "100%"): "%100 ödeme hatası",
    ("payment", "latency"): "Ödeme gecikmesi (500 ms, elle)", ("payment", "unreachable"): "Ödeme servisi erişilemez",
    ("cart", "25%"): "%25 sepet boşaltma hatası", ("cart", "50%"): "%50 sepet boşaltma hatası", ("cart", "100%"): "%100 sepet boşaltma hatası",
    ("ad", "on"): "Reklam hatası (~%10)", ("ad", "highcpu"): "Reklam yüksek CPU", ("shipping", "5sec"): "Kargo gecikmesi (5 sn)",
    ("shipping", "10sec"): "Kargo gecikmesi (10 sn)", ("normal", "none"): "Arıza yok (kontrol)",
}
out = []
w = out.append

excluded = {item["id"]: item["reason"] for item in sources.get("excluded_runs", [])}
counted = sources["by_run"]  # experiments that enter the pooled numbers
every = counted + sources.get("excluded_runs", [])
w("## Deneyler (gerçek, tamamlanmış)\n")
w(f"Toplam tamamlanan deney: **{len(every)}** · havuz hesabına giren: **{len(counted)}** · hata görülmediği için dışarıda bırakılan: **{len(excluded)}**\n")
by = Counter((r["service"], r["fault_variant"]) for r in every)
w("| Senaryo | Tekrar | Hesaba giren |")
w("|---|---:|---:|")
for key, count in sorted(by.items(), key=lambda kv: (kv[0][0], str(kv[0][1]))):
    used = sum(1 for r in counted if (r["service"], r["fault_variant"]) == key)
    w(f"| {FAULT_NAMES.get(key, '/'.join(map(str, key)))} | {count} | {used} |")
w("")
done = [{"id": r["id"], "service": r["service"], "fault_variant": r["fault_variant"]} for r in every]
if excluded:
    w("Dışarıda bırakılan deneyler (önceden belirlenen kural: ayarlanan oran ≥ %25, en az 20 istek ve hiç hata yok):\n")
    for run in sources["excluded_runs"]:
        w(f"- {FAULT_NAMES.get((run['service'], run['fault_variant']), run['service'])} · {run['started_at'][:16].replace('T', ' ')} UTC — {run['reason']}")
    w("")

w("## Model × veri karşılaştırması (hesaba giren tüm deneyler)\n")
w("| Model | Veri | TP | FP | FN | TN | Precision | Recall | F1 | Boşuna alarm | Accuracy |")
w("|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
for model, columns in sources["rows"].items():
    for column, c in columns.items():
        w(f"| {model} | {column if column != 'Hepsi' else 'Üçü birlikte'} | {c['tp']} | {c['fp']} | {c['fn']} | {c['tn']} | {pct(c['precision'])} | {pct(c['recall'])} | {pct(c['f1'])} | {pct(c['false_alarm_rate'])} | {pct(c['accuracy'])} |")
w("")

comparison = report["comparisons"]["all"]["including_one_class_svm"]
w("## Kök neden bulma (ortak pencereler)\n")
w(f"Arıza dakikası: {comparison['labeled_root_windows']} · tüm modellerde ortak: {comparison['common_root_windows']}\n")
w("| Yöntem | Top-1 | Top-3 | Ortanca tespit süresi (sn) |")
w("|---|---:|---:|---:|")
for name, m in comparison["methods"].items():
    w(f"| {name} | {pct(m.get('top1'))} | {pct(m.get('top3'))} | {'—' if m.get('median_detection_seconds') is None else round(m['median_detection_seconds'])} |")
w("")

w("## Arıza türüne göre (Autoencoder)\n")
w("| Arıza | Top-1 | Top-3 | Ortanca tespit süresi (sn) |")
w("|---|---:|---:|---:|")
for cond, cohorts in sorted(report["conditions"].items()):
    if cond.startswith("normal /"):
        continue
    m = cohorts["including_one_class_svm"]["methods"].get("Autoencoder", {})
    service, variant, load = cond.split(" / ")
    label = FAULT_NAMES.get((service, variant), cond) + (" · yüksek yük" if load == "high" else "")
    w(f"| {label} | {pct(m.get('top1'))} | {pct(m.get('top3'))} | {'—' if m.get('median_detection_seconds') is None else round(m['median_detection_seconds'])} |")
w("")

# per-run verification of the detection time formula
delays = defaultdict(list)
for run in done:
    if run["service"] == "normal":
        continue
    detail = get("/study/runs/" + run["id"])
    seconds = (detail.get("detection_seconds") or {}).get("Autoencoder")
    if seconds is not None:
        delays[(run["service"], run["fault_variant"])].append(seconds)
all_delays = [s for values in delays.values() for s in values]
if all_delays:
    w(f"Autoencoder tespit süresi: ortanca **{round(median(all_delays))} sn**, en kısa {round(min(all_delays))} sn, en uzun {round(max(all_delays))} sn ({len(all_delays)} deneyde alarm üretildi, {sum(1 for r in done if r['service'] != 'normal')} arıza deneyinden).\n")

text = "\n".join(out)
if len(sys.argv) > 1:
    with open(sys.argv[1], "w", encoding="utf-8") as handle:
        handle.write(text)
print(text)
