"""Independent check of the success numbers.

Recomputes, from the raw per-minute scores and labels of every counted experiment, the confusion counts and the measures
(precision, recall, F1, false-alarm rate, accuracy) and the root-cause Top-1 / Top-3, then compares them with what the
dashboard shows (/study/sources and /study/report). It does not import any analyzer code on purpose.

Section 4 does the same for the per-data-type models from the minute scores the dashboard serves.

Run (RootLens open on :8002):  python rootlens/tools/hesap_dogrulama.py
Exit code 0 = every number matches.
"""
import json
import sys
import urllib.request

API = "http://localhost:8002"
sys.stdout.reconfigure(encoding="utf-8")
MODELS = ["Autoencoder", "OneClassSVM", "LocalOutlierFactor", "KNN"]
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

# 3) root cause Top-1 / Top-3 as documented: only minutes every method could assess ("common"), and an exact tie counts
#    against the method (position = number of services with a score at least as high, using the tie strength as second key)
report = get("/study/report")
pooled = report["comparisons"]["all"]["including_one_class_svm"]
every_method = list(pooled["methods"])


def position(ranking, truth):
    for item in ranking:
        if item["service"] == truth:
            key = (item["rank_score"], item["tie_strength"])
            return sum((other["rank_score"], other["tie_strength"]) >= key for other in ranking)
    return None


for model in MODELS:
    first = third = total = 0
    for result in runs.values():
        for bucket in result["time_buckets"]:
            truth = bucket.get("expected_root")
            if not truth or not all((bucket.get("assessed") or {}).get(m) for m in every_method):
                continue
            where = position((bucket.get("rankings") or {}).get(model) or [], truth)
            total += 1
            first += where is not None and where <= 1
            third += where is not None and where <= 3
    shown = pooled["methods"][model]
    print(f"{model:20s} Top-1 {first}/{total} = {first / max(1, total):.4f} (ekranda {shown['top1']:.4f}) · Top-3 {third}/{total} = {third / max(1, total):.4f} (ekranda {shown['top3']:.4f})")
    check(f"{model} / ortak arıza dakikası sayısı", total, pooled["common_root_windows"])
    check(f"{model} / Top-1", first / max(1, total), shown["top1"])
    check(f"{model} / Top-3", third / max(1, total), shown["top3"])

# 4) the five methods on each data type (SVM, RF, XGBoost, LSTM, Ensemble x metric/log/trace/all): recount every model's
#    TP/FP/FN/TN and Top-1 from the minute scores the dashboard shows for each experiment, and compare with the study file
studied = get("/study/source-models")
if studied.get("available"):
    for model in studied["models"]:
        tp = fp = fn = tn = first = minutes = 0
        for run_id in studied["per_run"]:
            result = runs.get(run_id) or get("/study/runs/" + run_id)["result"]
            for window in result["windows"]:
                score = window["scores"].get(model)
                if window["expected"] not in ("normal", "anomaly") or score is None or any(window["scores"].get(m) is None for m in MODELS):
                    continue
                alarm, truth = score > 1, window["expected"] == "anomaly"
                tp += alarm and truth
                fn += (not alarm) and truth
                fp += alarm and not truth
                tn += (not alarm) and not truth
            for bucket in result["time_buckets"]:
                truth = bucket.get("expected_root")
                ranking = (bucket.get("rankings") or {}).get(model) or []
                if not truth or not ranking or not all((bucket.get("assessed") or {}).get(m) for m in MODELS):
                    continue
                score = next((c["rank_score"] for c in ranking if c["service"] == truth), None)
                minutes += 1
                first += score is not None and sum(c["rank_score"] >= score for c in ranking) == 1
        shown = studied["pooled"][model]
        for key, mine in (("tp", tp), ("fp", fp), ("fn", fn), ("tn", tn), ("root_minutes", minutes)):
            check(f"{model} / {key}", mine, shown[key])
        check(f"{model} / Top-1", first / minutes if minutes else None, shown["top1"])
        print(f"{model:20s} TP={tp} FP={fp} FN={fn} TN={tn}  Top-1 {first}/{minutes}")

print()
if bad:
    print("FARKLAR:")
    for line in bad:
        print(" -", line)
    sys.exit(1)
print("Tüm sayılar bağımsız hesapla birebir tuttu.")
