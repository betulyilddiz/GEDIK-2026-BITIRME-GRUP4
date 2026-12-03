"""Export measured RootLens results for the presentation and thesis (standard library only).

Reads only real data from the running analyzer (and, optionally, the lab repeat file) and writes:
  rapor.json, karsilastirma.csv   pooled report exactly as the API computes it
  arsiv/*.json.gz                 per-experiment archives (raw log bodies / span attributes excluded)
  grafikler/*.svg                 bar charts drawn from the report numbers
  OZET.md                         tables with run counts and window counts
Nothing is estimated or filled in: a metric the API returns as null is written as "—".

Usage: python rootlens/tools/export_results.py deneyler [--lab lab_repeats.json]
"""
import argparse
import gzip
import json
import urllib.request
from collections import defaultdict
from pathlib import Path

API = "http://127.0.0.1:8002"
NAMES = {"Prometheus": "Metrik", "OpenSearch": "Log", "Jaeger": "Trace", "Fused": "Birleşik (M+L+T)",
         "OneClassSVM": "One-Class SVM", "Prometheus+OpenSearch": "Metrik+Log",
         "Prometheus+Jaeger": "Metrik+Trace", "OpenSearch+Jaeger": "Log+Trace"}
SCENARIO = {"payment": "Ödeme", "cart": "Sepet", "shipping": "Kargo", "ad": "Reklam", "normal": "Normal çalışma"}
VARIANT = {"100%": "%100 hata", "latency": "yavaşlatma (500 ms ağ gecikmesi)", "5sec": "5 sn gecikme (ABD dışı)",
           "none": "arıza yok", "on": "~%10 rastgele hata"}


def get(path):
    with urllib.request.urlopen(API + path, timeout=120) as response:
        return response.read()


def pct(value):
    return "—" if value is None else f"%{value * 100:.1f}".replace(".", ",")


def seconds(value):
    return "—" if value is None else f"{value:.0f} sn"


def title(condition):
    service, variant, _ = (condition.split(" / ") + ["", ""])[:3]
    return f"{SCENARIO.get(service, service)} · {VARIANT.get(variant, variant)}"


def bar_chart(path, heading, rows, metric, *, lower_is_better=False):
    """rows: list of (label, value or None). Horizontal bars, value labels, no invented data."""
    width, row_h, left = 720, 30, 190
    height = 60 + row_h * len(rows)
    color = "#d07a2b" if lower_is_better else "#2f6db5"
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" font-family="Segoe UI, Arial" font-size="13">',
             f'<rect width="{width}" height="{height}" fill="#ffffff"/>',
             f'<text x="16" y="26" font-size="15" font-weight="600" fill="#1d2733">{heading}</text>',
             f'<text x="{width - 16}" y="26" text-anchor="end" fill="#5b6b7b">{metric}{" (düşük iyi)" if lower_is_better else " (yüksek iyi)"}</text>']
    span = width - left - 90
    for i, (label, value) in enumerate(rows):
        y = 44 + i * row_h
        parts.append(f'<text x="{left - 10}" y="{y + 15}" text-anchor="end" fill="#1d2733">{label}</text>')
        parts.append(f'<rect x="{left}" y="{y + 3}" width="{span}" height="16" fill="#eef2f6" rx="3"/>')
        if value is not None:
            parts.append(f'<rect x="{left}" y="{y + 3}" width="{max(2, span * value):.1f}" height="16" fill="{color}" rx="3"/>')
        parts.append(f'<text x="{left + span + 8}" y="{y + 15}" fill="#1d2733">{pct(value)}</text>')
    parts.append("</svg>")
    path.write_text("\n".join(parts), encoding="utf-8")


def roc_points(pairs):
    """pairs: (score, is_anomaly). ROC points sweeping the alarm threshold over every observed score."""
    positives = sum(label for _, label in pairs)
    negatives = len(pairs) - positives
    if not positives or not negatives:
        return []
    points = [(0.0, 0.0)]
    for threshold in sorted({score for score, _ in pairs}, reverse=True):
        tp = sum(1 for score, label in pairs if label and score >= threshold)
        fp = sum(1 for score, label in pairs if not label and score >= threshold)
        points.append((fp / negatives, tp / positives))
    return points + [(1.0, 1.0)]


def roc_chart(path, heading, curves):
    size, pad = 360, 46
    palette = ["#2f6db5", "#d07a2b", "#7a5bd1", "#2b9a72", "#c0392b"]
    plot = size - 2 * pad
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size + 200} {size}" font-family="Segoe UI, Arial" font-size="12">',
             f'<rect width="{size + 200}" height="{size}" fill="#ffffff"/>',
             f'<text x="12" y="22" font-size="14" font-weight="600" fill="#1d2733">{heading}</text>',
             f'<rect x="{pad}" y="{pad}" width="{plot}" height="{plot}" fill="none" stroke="#c7d0da"/>',
             f'<line x1="{pad}" y1="{pad + plot}" x2="{pad + plot}" y2="{pad}" stroke="#c7d0da" stroke-dasharray="4 4"/>',
             f'<text x="{pad + plot / 2}" y="{size - 10}" text-anchor="middle" fill="#5b6b7b">Yanlış alarm oranı</text>',
             f'<text x="14" y="{pad + plot / 2}" fill="#5b6b7b" transform="rotate(-90 14 {pad + plot / 2})" text-anchor="middle">Recall</text>']
    for i, (label, points, auc) in enumerate(curves):
        coords = " ".join(f"{pad + x * plot:.1f},{pad + (1 - y) * plot:.1f}" for x, y in points)
        parts.append(f'<polyline points="{coords}" fill="none" stroke="{palette[i % 5]}" stroke-width="2.2"/>')
        parts.append(f'<rect x="{size}" y="{pad + i * 22}" width="12" height="12" fill="{palette[i % 5]}"/>')
        parts.append(f'<text x="{size + 18}" y="{pad + 10 + i * 22}" fill="#1d2733">{label} · AUROC {pct(auc)}</text>')
    parts.append("</svg>")
    path.write_text("\n".join(parts), encoding="utf-8")


def scored_pairs(run_ids, methods):
    """Labelled windows every method scored (the API's common-window rule)."""
    pairs = {method: [] for method in methods}
    for run_id in run_ids:
        result = json.loads(get(f"/study/runs/{run_id}"))["result"]
        for window in result["windows"]:
            if window["expected"] not in ("normal", "anomaly") or any(window["scores"].get(m) is None for m in methods):
                continue
            for method in methods:
                pairs[method].append((window["scores"][method], window["expected"] == "anomaly"))
    return pairs


def sweep_table(pairs, thresholds=(0.5, 1.0, 1.5, 2.0, 3.0)):
    lines = ["| Yöntem | " + " | ".join(f"eşik {t:g}" for t in thresholds) + " |", "|" + "---|" * (len(thresholds) + 1)]
    for method, items in pairs.items():
        positives = [s for s, label in items if label]
        negatives = [s for s, label in items if not label]
        cells = []
        for threshold in thresholds:
            recall = sum(s > threshold for s in positives) / len(positives) if positives else None
            far = sum(s > threshold for s in negatives) / len(negatives) if negatives else None
            cells.append(f"R {pct(recall)} · YA {pct(far)}")
        lines.append(f"| {NAMES.get(method, method)} | " + " | ".join(cells) + " |")
    return "\n".join(lines)


def table(methods, keys):
    head ="| Yöntem | Precision | Recall | F1 | Yanlış alarm | AUROC | Top-1 | Top-3 | Medyan tespit |"
    lines = [head, "|" + "---|" * 9]
    for key in keys:
        v = methods.get(key)
        if not v:
            continue
        lines.append(f"| {NAMES.get(key, key)} | {pct(v['precision'])} | {pct(v['recall'])} | {pct(v['f1'])} | "
                     f"{pct(v['false_alarm_rate'])} | {pct(v.get('auroc'))} | {pct(v['top1'])} | {pct(v['top3'])} | "
                     f"{seconds(v.get('median_detection_seconds'))} |")
    return "\n".join(lines)


def error_taxonomy(run_ids, methods):
    """Classify every error of each method from the stored windows and rankings (counts, no sampling).

    false alarm: a service alarmed in a window labelled normal (no fault active)
    missed:      the target's fault window was not alarmed
    wrong root:  propagation = an affected caller of the target ranked first (symptom above cause)
                 tie         = target exactly tied with the first candidate
                 unrelated   = another anomalous service ranked first
                 no candidate= nothing crossed the threshold
    """
    kinds = ("yanlış alarm", "kaçırılan", "yayılım (etkilenen önde)", "ilişkisiz sapma önde", "kök neden eşitliği", "aday yok")
    counts = {m: defaultdict(int) for m in methods}
    names = {m: defaultdict(set) for m in methods}
    for run_id in run_ids:
        result = json.loads(get(f"/study/runs/{run_id}"))["result"]
        for window in result["windows"]:
            for method in methods:
                score = window["scores"].get(method)
                if score is None or window["expected"] not in ("normal", "anomaly"):
                    continue
                if window["expected"] == "normal" and score > 1:
                    counts[method]["yanlış alarm"] += 1
                    names[method]["yanlış alarm"].add(window["service"])
                elif window["expected"] == "anomaly" and score <= 1:
                    counts[method]["kaçırılan"] += 1
        for bucket in result["time_buckets"]:
            root = bucket.get("expected_root")
            if not root:
                continue
            for method in methods:
                ranked = bucket["rankings"].get(method, [])
                if not ranked:
                    counts[method]["aday yok"] += 1
                    continue
                first = ranked[0]
                target = next((item for item in ranked if item["service"] == root), None)
                key = lambda item: (item["rank_score"], item["tie_strength"])
                tied = target is not None and sum(key(item) == key(target) for item in ranked) > 1
                if first["service"] == root and not tied:
                    continue
                if tied and key(target) == key(first):
                    counts[method]["kök neden eşitliği"] += 1
                elif first["service"] in (target or {}).get("caller_services", []) or first.get("role") == "affected":
                    counts[method]["yayılım (etkilenen önde)"] += 1
                    names[method]["yayılım (etkilenen önde)"].add(first["service"])
                else:
                    counts[method]["ilişkisiz sapma önde"] += 1
                    names[method]["ilişkisiz sapma önde"].add(first["service"])
    lines = ["| Yöntem | " + " | ".join(kinds) + " |", "|" + "---|" * (len(kinds) + 1)]
    for method in methods:
        cells = [f"{counts[method][kind]}" + (f" ({', '.join(sorted(names[method][kind])[:4])})" if names[method][kind] else "")
                 for kind in kinds]
        lines.append(f"| {NAMES.get(method, method)} | " + " | ".join(cells) + " |")
    return "\n".join(lines)


def lab_summary(path):
    records = json.loads(Path(path).read_text(encoding="utf-8"))
    pooled = defaultdict(lambda: defaultdict(lambda: {"tp": 0, "fp": 0, "fn": 0, "tn": 0, "top1_hits": 0.0, "roots": 0}))
    runs = defaultdict(lambda: [0, 0])
    for record in records:
        key = f"{record['service']} / {record['scenario']}"
        runs[key][1] += 1
        if "analysis" not in record:
            continue
        runs[key][0] += 1
        evaluation = record["analysis"]["evaluation"]
        for method, v in evaluation["methods"].items():
            cell = pooled[key][method]
            for field in ("tp", "fp", "fn", "tn"):
                cell[field] += v[field]
            if v["top1"] is not None:
                cell["top1_hits"] += v["top1"] * evaluation["common_root_windows"]
                cell["roots"] += evaluation["common_root_windows"]
    summary = {}
    for key, methods in pooled.items():
        summary[key] = {"completed_runs": runs[key][0], "attempted_runs": runs[key][1], "methods": {}}
        for method, c in methods.items():
            ratio = lambda a, b: a / b if b else None
            summary[key]["methods"][method] = {
                **{k: c[k] for k in ("tp", "fp", "fn", "tn")},
                "precision": ratio(c["tp"], c["tp"] + c["fp"]), "recall": ratio(c["tp"], c["tp"] + c["fn"]),
                "f1": ratio(2 * c["tp"], 2 * c["tp"] + c["fp"] + c["fn"]),
                "false_alarm_rate": ratio(c["fp"], c["fp"] + c["tn"]),
                "top1": ratio(c["top1_hits"], c["roots"]), "top3": None, "auroc": None, "median_detection_seconds": None}
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--lab", type=Path)
    args = parser.parse_args()
    out = args.out
    (out / "arsiv").mkdir(parents=True, exist_ok=True)
    (out / "grafikler").mkdir(exist_ok=True)
    report = json.loads(get("/study/report"))
    (out / "rapor.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    (out / "karsilastirma.csv").write_bytes(get("/study/report?format=csv"))
    for run in report["runs"]:
        cfg = run.get("configuration") or {}
        name = f"{run['service']}-{cfg.get('fault_variant', '')}-{run['id'][:8]}".replace("%", "")
        with gzip.open(out / "arsiv" / f"{name}.json.gz", "wb") as handle:
            handle.write(get(f"/study/runs/{run['id']}/export"))

    md = ["# RootLens — ölçülmüş deney sonuçları", "",
          f"Kaynak: çalışan analyzer'ın `/study/report` çıktısı. Veri toplama politikası `{report['collection_policy']}`, "
          f"etiket protokolü `{report['label_protocol']}`. Rapora alınan deney: {len(report['runs'])}; "
          f"dışlanan: {len(report.get('excluded_runs', []))} (neden `rapor.json` içinde).", "",
          "Tespit süresi = arıza onayından hedef serviste ilk alarmın oluştuğu ana kadar; 2 dk geçiş, dakika hizalaması, "
          "60 sn pencere ve 20 sn veri beklemesi dahildir.", ""]
    main_keys = ("Prometheus", "OpenSearch", "Jaeger", "Fused", "OneClassSVM")
    ablation_keys = ("Prometheus", "OpenSearch", "Jaeger", "Prometheus+OpenSearch", "Prometheus+Jaeger", "OpenSearch+Jaeger", "Fused")
    for index, (condition, cohorts) in enumerate(sorted(report["conditions"].items())):
        main_group, ablation = cohorts["including_one_class_svm"], cohorts["ablation_all_sources"]
        md += [f"## {title(condition)}", "",
               f"{main_group['runs']} deney · ortak etiketli servis aralığı {main_group['common_windows']} "
               f"({main_group['common_fault_windows']} arızalı, {main_group['common_control_windows']} normal) · "
               f"kök neden aralığı {main_group['common_root_windows']}", "", table(main_group["methods"], main_keys), "",
               f"**Ablasyon** (üç kaynağın da ölçüldüğü {ablation['common_windows']} aralık):", "",
               table(ablation["methods"], ablation_keys), ""]
        slug = f"{index + 1:02d}-" + condition.split(" / ")[0] + "-" + condition.split(" / ")[1].replace("%", "")
        rows = lambda pick, keys, group: [(NAMES[k], pick(group["methods"][k])) for k in keys if k in group["methods"]]
        bar_chart(out / "grafikler" / f"{slug}-f1.svg", f"{title(condition)} · F1", rows(lambda v: v["f1"], main_keys, main_group), "F1")
        bar_chart(out / "grafikler" / f"{slug}-yanlis-alarm.svg", f"{title(condition)} · yanlış alarm", rows(lambda v: v["false_alarm_rate"], main_keys, main_group), "Yanlış alarm oranı", lower_is_better=True)
        bar_chart(out / "grafikler" / f"{slug}-top1.svg", f"{title(condition)} · kök neden Top-1", rows(lambda v: v["top1"], main_keys, main_group), "Top-1")
        bar_chart(out / "grafikler" / f"{slug}-ablasyon-f1.svg", f"{title(condition)} · ablasyon F1", rows(lambda v: v["f1"], ablation_keys, ablation), "F1")
        pairs = scored_pairs(main_group["run_ids"], main_keys)
        if any(label for items in pairs.values() for _, label in items) and any(not label for items in pairs.values() for _, label in items):
            curves = [(NAMES[m], roc_points(pairs[m]), main_group["methods"].get(m, {}).get("auroc")) for m in main_keys if pairs[m]]
            roc_chart(out / "grafikler" / f"{slug}-roc.svg", f"{title(condition)} · ROC", curves)
            md += ["**Eşik taraması** (R = recall, YA = yanlış alarm; aynı ortak pencereler; varsayılan eşik 1):", "",
                   sweep_table(pairs), ""]
        md += ["**Hata taksonomisi** (yöntemin puan verdiği tüm etiketli servis-pencereleri ve kök neden aralıkları; parantezde ilgili servisler):", "",
               error_taxonomy(main_group["run_ids"], main_keys), ""]
        md.append(f"Grafikler: `grafikler/{slug}-*.svg`\n")
    overall = report["comparisons"]["all"]
    md += ["## Tüm deneyler birlikte", "", table(overall["including_one_class_svm"]["methods"], main_keys), "",
           "**Ablasyon:**", "", table(overall["ablation_all_sources"]["methods"], ablation_keys), ""]
    bar_chart(out / "grafikler" / "00-tum-f1.svg", "Tüm deneyler · F1", [(NAMES[k], overall["including_one_class_svm"]["methods"][k]["f1"]) for k in main_keys if k in overall["including_one_class_svm"]["methods"]], "F1")
    bar_chart(out / "grafikler" / "00-tum-yanlis-alarm.svg", "Tüm deneyler · yanlış alarm", [(NAMES[k], overall["including_one_class_svm"]["methods"][k]["false_alarm_rate"]) for k in main_keys if k in overall["including_one_class_svm"]["methods"]], "Yanlış alarm oranı", lower_is_better=True)
    bar_chart(out / "grafikler" / "00-tum-ablasyon-f1.svg", "Tüm deneyler · ablasyon F1", [(NAMES[k], overall["ablation_all_sources"]["methods"][k]["f1"]) for k in ablation_keys if k in overall["ablation_all_sources"]["methods"]], "F1")
    timings = [run["analysis_ms"] for run in report["runs"] if run.get("analysis_ms") is not None]
    if timings:
        timings.sort()
        md += [f"Analiz süresi (sunucuda, deney başına): medyan {timings[len(timings) // 2]:.0f} ms, en fazla {timings[-1]:.0f} ms ({len(timings)} deney).", ""]
    if args.lab:
        lab = lab_summary(args.lab)
        (out / "lab_ozet.json").write_text(json.dumps(lab, ensure_ascii=False, indent=2), encoding="utf-8")
        md += ["## Yerel laboratuvar (order → payment, 10 sn pencere)", ""]
        for key, item in sorted(lab.items()):
            md += [f"### {key} · {item['completed_runs']}/{item['attempted_runs']} tamamlanan tekrar", "",
                   table(item["methods"], main_keys), ""]
    (out / "OZET.md").write_text("\n".join(md), encoding="utf-8")
    print("yazıldı:", out)


if __name__ == "__main__":
    main()
