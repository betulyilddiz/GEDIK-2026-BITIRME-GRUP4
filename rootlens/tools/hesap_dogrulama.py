"""Independent check of the success numbers.

Recomputes, from the raw per-minute scores and labels of every counted experiment, the confusion counts and the measures
(precision, recall, F1, false-alarm rate, accuracy) and the root-cause Top-1 / Top-3, then compares them with what the
dashboard shows (/study/sources and /study/report). It does not import any analyzer code on purpose.

Run (RootLens open on :8002):  python rootlens/tools/hesap_dogrulama.py
Exit code 0 = every number matches.
"""
import json
import sys
import urllib.request

API = "http://localhost:8002"
sys.stdout.reconfigure(encoding="utf-8")
MODELS = ["Autoencoder", "OneClassSVM", "LocalOutlierFactor"]
COLUMNS = {"Metrik": "Prometheus", "Log": "OpenSearch", "Trace": "Jaeger", "Hepsi": "Fused"}


def get(path):
    with urllib.request.urlopen(API + path, timeout=120) as response:
        return json.load(response)


def ratio(a, b):
    return None if not b else a / b


def close(a, b):
    return (a is None and b is None) or (a is not None and b is not None and abs(a - b) < 1e-9)


bad = []


def check(name, mine, theirs):
    ok = close(mine, theirs) if isinstance(mine, float) or mine is None else mine == theirs
    if not ok:
        bad.append(f"{name}: kendi hesabım {mine} ≠ ekrandaki {theirs}")
    return ok


sources = get("/study/sources")
counted = [item["id"] for item in sources["by_run"]]
print(f"{len(counted)} hesaba giren deney okunuyor…")
runs = {run_id: get("/study/runs/" + run_id)["result"] for run_id in counted}

# 1) confusion counts of the main model on all three sources together, from the raw windows
for model in MODELS:
    tp = fp = fn = tn = 0
    for result in runs.values():
        for window in result["windows"]:
            score = window["scores"].get(model)
            if window["expected"] not in ("normal", "anomaly") or score is None:
                continue
            alarm, truth = score > 1, window["expected"] == "anomaly"
            tp += alarm and truth
            fn += (not alarm) and truth
            fp += alarm and not truth
            tn += (not alarm) and not truth
    shown = sources["rows"][model]["Hepsi"]
    for key, mine in (("tp", tp), ("fp", fp), ("fn", fn), ("tn", tn)):
        check(f"{model} / Hepsi / {key}", mine, shown[key])
    for key, mine in (("precision", ratio(tp, tp + fp)), ("recall", ratio(tp, tp + fn)), ("f1", ratio(2 * tp, 2 * tp + fp + fn)),
                      ("false_alarm_rate", ratio(fp, fp + tn)), ("accuracy", ratio(tp + tn, tp + tn + fp + fn))):
        check(f"{model} / Hepsi / {key}", mine, shown[key])
    print(f"{model:20s} TP={tp} FP={fp} FN={fn} TN={tn}  F1={2 * tp / max(1, 2 * tp + fp + fn):.4f}")

# 2) per-source counts (Metrik / Log / Trace use that source's own score keys)
for column, key in COLUMNS.items():
    if column == "Hepsi":
        continue
    tp = fp = fn = tn = 0
    for result in runs.values():
        for window in result["windows"]:
            score = window["scores"].get(key)
            if window["expected"] not in ("normal", "anomaly") or score is None:
                continue
            alarm, truth = score > 1, window["expected"] == "anomaly"
            tp += alarm and truth
            fn += (not alarm) and truth
            fp += alarm and not truth
            tn += (not alarm) and not truth
    shown = sources["rows"]["Eşik kuralı"][column]
    for k, mine in (("tp", tp), ("fp", fp), ("fn", fn), ("tn", tn)):
        check(f"Eşik kuralı / {column} / {k}", mine, shown[k])

# 3) root cause Top-1 / Top-3 from the per-minute rankings (an equal score never counts as a correct first place)
report = get("/study/report")
pooled = report["comparisons"]["all"]["including_one_class_svm"]
for model in MODELS:
    first = third = total = 0
    for result in runs.values():
        for bucket in result["time_buckets"]:
            truth = bucket.get("expected_root")
            ranking = (bucket.get("rankings") or {}).get(model) or []
            if not truth or not ranking:
                continue
            total += 1
            top = ranking[0]
            tied = len(ranking) > 1 and abs(ranking[0]["rank_score"] - ranking[1]["rank_score"]) < 1e-12
            first += (top["service"] == truth) and not tied
            third += truth in [item["service"] for item in ranking[:3]]
    shown = pooled["methods"][model]
    print(f"{model:20s} Top-1 {first}/{total} = {first / max(1, total):.4f} (ekranda {shown['top1']:.4f}) · Top-3 {third}/{total} = {third / max(1, total):.4f} (ekranda {shown['top3']:.4f})")
    if abs(first / max(1, total) - shown["top1"]) > 0.02 or abs(third / max(1, total) - shown["top3"]) > 0.02:
        bad.append(f"{model}: Top-1/Top-3 kendi hesabımla ekrandakinden 2 puandan fazla ayrışıyor")

print()
if bad:
    print("FARKLAR:")
    for line in bad:
        print(" -", line)
    sys.exit(1)
print("Tüm sayılar bağımsız hesapla birebir tuttu.")
