"""Per-source model study: metric, log and trace models plus hybrid / ensemble.

Input : model_veri.json written by model_veri_aktar.py (the analyzer's own windows and labels).
Output: model_sonuclari.json (pooled + per-run results) for the dashboard and the report.

Evaluation protocol (no leakage): leave-one-experiment-out. Every experiment is scored by
models trained only on the OTHER experiments; its own windows are never seen in training.
Normalisation uses only the experiment's own normal (reference) period, as a live system would.
Detection is measured on exactly the same labelled windows as the existing models
(root service in fault minutes = anomaly, every service in the control minute = normal);
root cause = rank of the faulty service among the services of a fault minute (ties count against).

    rootlens/tools/.venv-modeller/Scripts/python rootlens/tools/model_karsilastirma.py model_veri.json model_sonuclari.json
"""
import json
import math
import re
import sys
import time
from collections import defaultdict
from pathlib import Path
from statistics import median

import numpy as np

SEED = 0
SEQ = 4  # LSTM: the current minute and the three before it

SIGNALS = {  # name -> (source, floor) ; same names and floors as analysis.signals()
    "İstek hızı": ("Prometheus", 0.1), "Hata hızı": ("Prometheus", 0.05),
    "Başarılı ödeme hızı": ("Prometheus", 0.001), "HTTP yanıt süresi": ("Prometheus", 2.0),
    "HTTP hata oranı": ("Prometheus", 0.05), "Erişilemeyen hedef oranı": ("Prometheus", 0.1),
    "Kayıtlı log sayısı": ("OpenSearch", 1.0), "Hatalı log oranı": ("OpenSearch", 0.05),
    "Uyarı veya hata logu oranı": ("OpenSearch", 0.05),
    "Gelen istek süresi (medyan)": ("Jaeger", 1.0), "Çağıranın gördüğü süre (medyan)": ("Jaeger", 1.0),
    "Hatalı span oranı": ("Jaeger", 0.05),
}
BY_SOURCE = {src: [n for n, (s, _) in SIGNALS.items() if s == src] for src in ("Prometheus", "OpenSearch", "Jaeger")}
EXISTING = ["OneClassSVM", "LocalOutlierFactor", "Autoencoder", "KNN", "IsolationForest"]

MODELS = {  # key -> (title, source group, description)
    "metric_svm": ("SVM", "Metrik", "Destek vektör makinesi (RBF çekirdek), metrik sapmaları"),
    "metric_rf": ("Random Forest", "Metrik", "300 karar ağacı, metrik sapmaları"),
    "metric_xgb": ("XGBoost", "Metrik", "Gradyan artırmalı ağaçlar, metrik sapmaları"),
    "metric_lstm": ("LSTM", "Metrik", "Son 4 dakikanın metrik dizisi, LSTM sinir ağı"),
    "log_bert": ("BERT", "Log", "bert-base-uncased ile log metinlerinin anlam vektörü; normalde görülmeyen mesajlar"),
    "log_roberta": ("RoBERTa", "Log", "roberta-base ile log metinlerinin anlam vektörü; normalde görülmeyen mesajlar"),
    "trace_graph": ("Çağrı grafiği + XGBoost", "Trace", "Trace süre/hata sapmaları ve çağrı grafiği (çağıran/çağrılan servisler)"),
    "hybrid": ("Hibrit", "Üçü birlikte", "Metrik + log + trace özellikleri tek XGBoost modelinde"),
    "ensemble": ("Ensemble", "Üçü birlikte", "Metrik XGBoost, trace ve BERT olasılıklarının ortalaması (oylama)"),
}


# ---------------------------------------------------------------- features

def deviation_features(runs):
    """Per window: z-like deviation of every signal from the same service's normal period in the same run."""
    for run in runs:
        ref = defaultdict(list)
        for w in run["references"]:
            for name, (_, value) in w["signals"].items():
                if name in SIGNALS and value is not None:
                    ref[w["service"], name].append(value)
        stats = {}
        for key, values in ref.items():
            center = median(values)
            mad = median(abs(v - center) for v in values)
            stats[key] = (center, max(1.4826 * mad, abs(center) * 0.1, SIGNALS[key[1]][1]))
        run["_stats"] = stats
        for w in run["references"] + run["observed"]:
            f = {}
            for name in SIGNALS:
                value = w["signals"].get(name, [None, None])[1]
                center, scale = stats.get((w["service"], name), (None, None))
                present = value is not None
                expected = center is not None
                f[name + "|z"] = max(-20.0, min(20.0, (value - center) / scale)) if present and expected else 0.0
                f[name + "|gone"] = float(expected and not present)
            for source in ("Prometheus", "OpenSearch", "Jaeger"):
                f["absent|" + source] = float(source in w.get("absent", []))
            w["_f"] = f


def graph_features(runs):
    """For each fault/control minute: how abnormal are the callers and callees of a service (trace evidence)."""
    for run in runs:
        level = {}
        for w in run["observed"]:
            z = [abs(w["_f"][n + "|z"]) for n in BY_SOURCE["Jaeger"]] + [w["_f"]["absent|Jaeger"] * 20]
            level[w["service"], w["window_start"]] = max(z)
        edges = {b["window_start"]: b["edges"] for b in run["buckets"]}
        for w in run["observed"]:
            callers, callees = [], []
            for e in edges.get(w["window_start"], []):
                if e["callee"] == w["service"]:
                    callers.append(level.get((e["caller"], w["window_start"]), 0.0))
                if e["caller"] == w["service"]:
                    callees.append(level.get((e["callee"], w["window_start"]), 0.0))
            own = level[w["service"], w["window_start"]]
            w["_f"].update({"graph|callers": float(len(callers)), "graph|callees": float(len(callees)),
                            "graph|caller_max": max(callers, default=0.0), "graph|callee_max": max(callees, default=0.0),
                            "graph|own_minus_callee": own - max(callees, default=0.0)})
        for w in run["references"]:
            w["_f"].update({k: 0.0 for k in ("graph|callers", "graph|callees", "graph|caller_max", "graph|callee_max", "graph|own_minus_callee")})


def columns(group):
    if group == "Metrik":
        return [n + s for n in BY_SOURCE["Prometheus"] for s in ("|z", "|gone")] + ["absent|Prometheus"]
    if group == "Trace":
        return [n + s for n in BY_SOURCE["Jaeger"] for s in ("|z", "|gone")] + ["absent|Jaeger"] + \
               ["graph|callers", "graph|callees", "graph|caller_max", "graph|callee_max", "graph|own_minus_callee"]
    if group == "LogStruct":
        return [n + s for n in BY_SOURCE["OpenSearch"] for s in ("|z", "|gone")] + ["absent|OpenSearch"]
    raise KeyError(group)


# ---------------------------------------------------------------- log text (BERT / RoBERTa)

_TS = re.compile(r"^\[[^\]]*\]\s*")
_LIST = re.compile(r"\[[^\]]{0,400}\]")
_UUID = re.compile(r"\b[0-9a-f]{4,}(-[0-9a-f]{2,})+\b|\b[0-9a-f]{8,}\b", re.I)
_ID = re.compile(r"\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,}\b")
_STATUS = re.compile(r'(HTTP/[\d.]+" )([1-5]\d\d)\b')
_NUM = re.compile(r"(?<![A-Za-z<_])\d+(\.\d+)?")
_IP = re.compile(r"\b\d+\.\d+\.\d+\.\d+(:\d+)?\b")
_EMAIL = re.compile(r"\S+@\S+")


def pattern(text):
    """Log template: variable parts (time, ids, numbers, addresses) masked; HTTP status codes kept."""
    t = _TS.sub("", text.strip())
    t = _EMAIL.sub("<email>", t)
    t = _IP.sub("<ip>", t)
    t = _LIST.sub("[<list>]", t)
    t = _UUID.sub("<id>", t)
    t = _ID.sub("<id>", t)
    t = _STATUS.sub(r"\1status_\2", t)
    t = _NUM.sub("<n>", t)
    return t[:200]


def embed_all(runs, model_name, cache):
    """Mean-pooled sentence vectors of every distinct (normalised) log message; cached on disk."""
    path = Path(cache) / (model_name.replace("/", "_") + ".npz")
    messages = sorted({pattern(body) for run in runs for w in run["references"] + run["observed"] for _, body in w["logs"]})
    known = {}
    if path.exists():
        data = np.load(path, allow_pickle=True)
        known = dict(zip(data["keys"].tolist(), data["vecs"]))
    todo = [m for m in messages if m not in known]
    if todo:
        import torch
        from transformers import AutoModel, AutoTokenizer
        torch.manual_seed(SEED)
        tok = AutoTokenizer.from_pretrained(model_name)
        net = AutoModel.from_pretrained(model_name).eval()
        with torch.no_grad():
            for i in range(0, len(todo), 32):
                batch = todo[i:i + 32]
                enc = tok(batch, padding=True, truncation=True, max_length=64, return_tensors="pt")
                out = net(**enc).last_hidden_state
                mask = enc["attention_mask"].unsqueeze(-1).float()
                vecs = (out * mask).sum(1) / mask.sum(1)
                vecs = torch.nn.functional.normalize(vecs, dim=1).numpy()
                known.update(zip(batch, vecs))
                print(f"  {model_name}: {min(i + 32, len(todo))}/{len(todo)} mesaj", flush=True)
        np.savez(path, keys=np.array(list(known.keys()), dtype=object), vecs=np.stack(list(known.values())))
    return known


def text_features(runs, vectors, tag):
    """Window vs. the service's normal-period messages: how new are this minute's messages?"""
    for run in runs:
        ref_vecs = defaultdict(list)
        for w in run["references"]:
            for _, body in w["logs"]:
                ref_vecs[w["service"]].append(vectors[pattern(body)])
        ref_mats = {s: np.unique(np.stack(v), axis=0) for s, v in ref_vecs.items()}
        ref_mean = {s: m.mean(0) for s, m in ref_mats.items()}
        for w in run["references"] + run["observed"]:
            keys = [f"{tag}|novel_share", f"{tag}|novelty_mean", f"{tag}|novelty_max", f"{tag}|centroid_dist", f"{tag}|count_log", f"{tag}|no_text"]
            if not w["logs"]:
                w["_f"].update(dict(zip(keys, [0.0, 0.0, 0.0, 0.0, 0.0, 1.0])))
                continue
            vecs = np.stack([vectors[pattern(body)] for _, body in w["logs"]])
            mat = ref_mats.get(w["service"])
            if mat is None:
                sims = np.zeros(len(vecs))
                dist = 1.0
            else:
                sims = (vecs @ mat.T).max(1)
                mean = vecs.mean(0)
                dist = 1 - float(mean @ ref_mean[w["service"]] / (np.linalg.norm(mean) * np.linalg.norm(ref_mean[w["service"]]) + 1e-9))
            novelty = 1 - sims
            w["_f"].update(dict(zip(keys, [float((sims < 0.95).mean()), float(novelty.mean()), float(novelty.max()), dist,
                                            math.log1p(len(vecs)), 0.0])))


def text_columns(tag):
    return [f"{tag}|novel_share", f"{tag}|novelty_mean", f"{tag}|novelty_max", f"{tag}|centroid_dist", f"{tag}|count_log", f"{tag}|no_text"]


# ---------------------------------------------------------------- classifiers

def make(kind, pos, neg):
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    from sklearn.svm import SVC
    from xgboost import XGBClassifier
    if kind == "svm":
        return make_pipeline(StandardScaler(), SVC(C=1.0, kernel="rbf", class_weight="balanced", random_state=SEED))
    if kind == "rf":
        return RandomForestClassifier(n_estimators=300, min_samples_leaf=2, class_weight="balanced_subsample", random_state=SEED, n_jobs=-1)
    if kind == "xgb":
        return XGBClassifier(n_estimators=300, max_depth=4, learning_rate=0.05, subsample=0.8, colsample_bytree=0.8,
                             scale_pos_weight=max(1.0, neg / max(pos, 1)), random_state=SEED, n_jobs=4, eval_metric="logloss")
    raise KeyError(kind)


def training_rows(runs):
    """Positive: faulty service in its fault minutes. Negative: every service in normal minutes
    (reference + control) and the other services in fault minutes (symptoms, not the cause)."""
    rows = []
    for run in runs:
        for w in run["references"]:
            rows.append((w, 0))
        for w in run["observed"]:
            if w["expected"] == "anomaly":
                rows.append((w, 1))
            elif w["expected"] == "normal" or w["stage"] == "fault":
                rows.append((w, 0))
    return rows


def matrix(windows, cols):
    return np.array([[w["_f"].get(c, 0.0) for c in cols] for w in windows], dtype=float)


def sequences(run_windows, cols):
    """For each window: its features and those of the same service's previous SEQ-1 minutes (zeros before)."""
    by_service = defaultdict(list)
    for w in run_windows:
        by_service[w["service"]].append(w)
    seq = {}
    for service, items in by_service.items():
        items.sort(key=lambda w: w["window_start"])
        vecs = [[w["_f"].get(c, 0.0) for c in cols] for w in items]
        for i, w in enumerate(items):
            block = vecs[max(0, i - SEQ + 1): i + 1]
            block = [[0.0] * len(cols)] * (SEQ - len(block)) + block
            seq[id(w)] = block
    return seq


def lstm_fit_predict(train_runs, test_run, cols):
    import torch
    torch.manual_seed(SEED)
    np.random.seed(SEED)
    xs, ys = [], []
    for run in train_runs:
        seq = sequences(run["references"] + run["observed"], cols)
        for w, y in training_rows([run]):
            xs.append(seq[id(w)])
            ys.append(y)
    x = torch.tensor(np.clip(np.array(xs, dtype=np.float32), -20, 20) / 5)
    y = torch.tensor(ys, dtype=torch.float32)

    class Net(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.lstm = torch.nn.LSTM(len(cols), 32, batch_first=True)
            self.out = torch.nn.Linear(32, 1)

        def forward(self, data):
            return self.out(self.lstm(data)[0][:, -1]).squeeze(-1)

    net = Net()
    pos = float(y.sum())
    loss_fn = torch.nn.BCEWithLogitsLoss(pos_weight=torch.tensor(max(1.0, (len(y) - pos) / max(pos, 1))))
    opt = torch.optim.Adam(net.parameters(), lr=0.01)
    gen = torch.Generator().manual_seed(SEED)
    for _ in range(25):
        order = torch.randperm(len(y), generator=gen)
        for i in range(0, len(y), 256):
            idx = order[i:i + 256]
            opt.zero_grad()
            loss_fn(net(x[idx]), y[idx]).backward()
            opt.step()
    seq = sequences(test_run["references"] + test_run["observed"], cols)
    test = torch.tensor(np.clip(np.array([seq[id(w)] for w in test_run["observed"]], dtype=np.float32), -20, 20) / 5)
    with torch.no_grad():
        return torch.sigmoid(net(test)).numpy()


# ---------------------------------------------------------------- evaluation

def available(w, model):
    """A per-source model scores a window only if the service has that kind of data in the run."""
    f = w["_f"]
    if model.startswith("metric"):
        return any(n + "|z" in f and (w["signals"].get(n) or f[n + "|gone"]) for n in BY_SOURCE["Prometheus"]) or f["absent|Prometheus"]
    if model.startswith("trace"):
        return any(w["signals"].get(n) or f[n + "|gone"] for n in BY_SOURCE["Jaeger"]) or f["absent|Jaeger"]
    if model.startswith("log"):
        return w["_has_ref_text"] or bool(w["logs"])
    return True


def summarise(pairs):
    tp = sum(a and p > 0.5 for a, p in pairs)
    fn = sum(a and p <= 0.5 for a, p in pairs)
    fp = sum((not a) and p > 0.5 for a, p in pairs)
    tn = sum((not a) and p <= 0.5 for a, p in pairs)
    r = lambda x, y: x / y if y else None
    return {"windows": len(pairs), "tp": tp, "fp": fp, "fn": fn, "tn": tn, "precision": r(tp, tp + fp),
            "recall": r(tp, tp + fn), "f1": r(2 * tp, 2 * tp + fp + fn), "false_alarm_rate": r(fp, fp + tn),
            "accuracy": r(tp + tn, tp + tn + fp + fn)}


def rank_position(scores, root):
    if root not in scores:
        return None
    return sum(v >= scores[root] for v in scores.values())


def evaluate(runs, preds, model, run_filter=None):
    pairs, positions, per_run = [], [], {}
    for run in runs:
        if run_filter and not run_filter(run):
            continue
        p = preds[run["id"]].get(model, {})
        if not p:
            continue  # the model was not run on this experiment (e.g. a log model without stored log text)
        rp, rpos, minutes = [], [], []
        for w in run["observed"]:
            if w["expected"] in ("normal", "anomaly") and w["_common"] and id(w) in p:
                rp.append((w["expected"] == "anomaly", p[id(w)]))
        for b in run["buckets"]:
            if not b["expected_root"] or not all(b["assessed"].get(m) for m in EXISTING):
                continue
            scores = {w["service"]: p[id(w)] for w in run["observed"] if w["window_start"] == b["window_start"] and id(w) in p}
            pos = rank_position(scores, b["expected_root"])
            rpos.append(pos)
            top = sorted(scores.items(), key=lambda item: -item[1])[:3]
            minutes.append({"window_start": b["window_start"], "root": b["expected_root"], "position": pos,
                            "top": [[service, round(value, 4)] for service, value in top]})
        pairs += rp
        positions += rpos
        per_run[run["id"]] = {**summarise(rp), "top1": (sum(x == 1 for x in rpos) / len(rpos)) if rpos else None,
                               "root_minutes": len(rpos), "top1_hits": sum(x == 1 for x in rpos), "top3_hits": sum(x is not None and x <= 3 for x in rpos),
                               "minutes": minutes}
    result = summarise(pairs)
    result["root_minutes"] = len(positions)
    result["top1"] = sum(x == 1 for x in positions if x) / len(positions) if positions else None
    result["top3"] = sum(x is not None and x <= 3 for x in positions) / len(positions) if positions else None
    return result, per_run


def main(src, out, cache):
    started = time.time()
    runs = json.load(open(src, encoding="utf-8"))["runs"]
    deviation_features(runs)
    graph_features(runs)
    for run in runs:
        services_with_text = {w["service"] for w in run["references"] if w["logs"]}
        for w in run["references"] + run["observed"]:
            w["_has_ref_text"] = w["service"] in services_with_text
            # Same windows as the existing models' report: every existing model scored it.
            w["_common"] = all(w["scores"].get(m) is not None for m in EXISTING) if "scores" in w else False
    text_runs = [r for r in runs if r["has_log_text"]]
    print(f"{len(runs)} deney, {len(text_runs)} tanesinde log metni", flush=True)
    for name, tag in (("bert-base-uncased", "bert"), ("roberta-base", "roberta")):
        vectors = embed_all(text_runs, name, cache)
        text_features(text_runs, vectors, tag)
    for run in runs:
        if not run["has_log_text"]:
            for w in run["references"] + run["observed"]:
                for tag in ("bert", "roberta"):
                    w["_f"].update({c: float("nan") for c in text_columns(tag)})

    metric_cols, trace_cols = columns("Metrik"), columns("Trace")
    log_struct = columns("LogStruct")
    plans = {
        "metric_svm": ("svm", metric_cols, runs), "metric_rf": ("rf", metric_cols, runs), "metric_xgb": ("xgb", metric_cols, runs),
        "trace_graph": ("xgb", trace_cols, runs),
        "log_bert": ("xgb", text_columns("bert") + log_struct, text_runs),
        "log_roberta": ("xgb", text_columns("roberta") + log_struct, text_runs),
        "hybrid": ("xgb", metric_cols + trace_cols + log_struct + text_columns("bert"), runs),
    }
    preds = {run["id"]: {} for run in runs}
    for i, test in enumerate(runs):
        others = [r for r in runs if r["id"] != test["id"]]
        for model, (kind, cols, pool) in plans.items():
            if test not in pool:
                continue
            train = [r for r in others if r in pool]
            rows = training_rows(train)
            x = matrix([w for w, _ in rows], cols)
            y = np.array([label for _, label in rows])
            if kind == "svm":
                x = np.nan_to_num(x)
            clf = make(kind, int(y.sum()), int(len(y) - y.sum())).fit(x, y)
            tx = matrix(test["observed"], cols)
            if kind == "svm":
                # The SVM's own boundary (decision value > 0 = anomaly), mapped to 0..1 so 0.5 is that boundary.
                prob = 1 / (1 + np.exp(-clf.decision_function(np.nan_to_num(tx))))
            else:
                prob = clf.predict_proba(tx)[:, 1]
            preds[test["id"]][model] = {id(w): float(p) for w, p in zip(test["observed"], prob) if available(w, model) or model == "hybrid"}
        prob = lstm_fit_predict(others, test, metric_cols)
        preds[test["id"]]["metric_lstm"] = {id(w): float(p) for w, p in zip(test["observed"], prob) if available(w, "metric_lstm")}
        ens = {}
        for w in test["observed"]:
            parts = [preds[test["id"]].get(m, {}).get(id(w)) for m in ("metric_xgb", "trace_graph", "log_bert")]
            parts = [p for p in parts if p is not None]
            if parts:
                ens[id(w)] = sum(parts) / len(parts)
        preds[test["id"]]["ensemble"] = ens
        for m in EXISTING:
            preds[test["id"]][m] = {id(w): (w["scores"][m] / 2 if w["scores"].get(m) is not None else None)
                                    for w in test["observed"] if w["scores"].get(m) is not None}
        print(f"[{i + 1}/{len(runs)}] {test['service']} {test['variant']} tamam ({time.time() - started:.0f} sn)", flush=True)

    every = list(MODELS) + EXISTING
    pooled, subset, per_run = {}, {}, defaultdict(dict)
    for model in every:
        pooled[model], runs_result = evaluate(runs, preds, model)
        subset[model], _ = evaluate(runs, preds, model, run_filter=lambda r: r["has_log_text"])
        for run_id, value in runs_result.items():
            per_run[run_id][model] = value
    # Existing models: detection counts are checked against the dashboard; their official root-cause
    # numbers come from the dashboard ranking (which adds the call-graph bonus), so they are not repeated here.
    for m in EXISTING:
        for key in ("top1", "top3"):
            pooled[m][key] = subset[m][key] = None
    # Sanity: the existing models must reproduce the dashboard exactly (same windows, same labels).
    check = {m: {k: pooled[m][k] for k in ("tp", "fp", "fn", "tn")} for m in EXISTING}
    by_condition = defaultdict(lambda: defaultdict(list))
    for run in runs:
        by_condition[f"{run['service']} / {run['variant']}"]["runs"].append(run["id"])
    conditions = {}
    for cond, info in by_condition.items():
        ids = set(info["runs"])
        conditions[cond] = {"runs": len(ids), "methods": {m: evaluate(runs, preds, m, run_filter=lambda r, ids=ids: r["id"] in ids)[0] for m in every}}
    result = {
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "protocol": "Bir deneyi dışarıda bırakma: her deney, o deneyi hiç görmemiş modellerle test edildi.",
        "runs": len(runs), "text_runs": len(text_runs),
        "models": {k: {"title": t, "group": g, "description": d} for k, (t, g, d) in MODELS.items()},
        "pooled": pooled, "text_subset": subset, "per_run": per_run, "conditions": conditions,
        "existing_check": check, "seconds": round(time.time() - started),
    }
    json.dump(result, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("\nModel                     TP   FP   FN   TN   F1     Recall Prec   YA     Top1   Top3")
    for m in every:
        r = pooled[m]
        f = lambda v: "  —  " if v is None else f"{v * 100:5.1f}"
        title = MODELS.get(m, (m,))[0]
        print(f"{title:24} {r['tp']:4} {r['fp']:4} {r['fn']:4} {r['tn']:4} {f(r['f1'])}  {f(r['recall'])}  {f(r['precision'])}  {f(r['false_alarm_rate'])}  {f(r['top1'])}  {f(r['top3'])}")
    print("yazıldı:", out)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else str(Path(sys.argv[2]).parent))
