"""Model study, grouped by data type as the advisor asked: every data type gets the methods that suit it.

  Metrik (numeric)      : SVM, Random Forest, XGBoost, LSTM
  Log (text)            : BERT and RoBERTa language models, each followed by SVM, Random Forest, XGBoost, LSTM, Ensemble
  Trace (call paths)    : SVM, Random Forest, XGBoost, LSTM on trace deviations + call-graph features
  Üçü birlikte          : the same methods on every feature together
Ensemble = mean of the SVM, Random Forest, XGBoost and LSTM scores on the same data. Every model is reported.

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
RUN_OF = {}  # id(window) -> its run (LSTM needs the previous minutes of the same run)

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
# The analyzer's own models. Isolation Forest was removed from the analyzer (it no longer scores windows); the
# common windows are the same 632 minutes without it (111 fault, 521 normal), so it is not required here.
EXISTING = ["OneClassSVM", "LocalOutlierFactor", "Autoencoder", "KNN"]

# Five methods, each trained separately on each data type (as the advisor asked): metric, log, trace and all three.
METHODS = {  # key -> (title, description)
    "svm": ("SVM", "Destek vektör makinesi (RBF çekirdek)"),
    "rf": ("Random Forest", "300 karar ağacı"),
    "xgb": ("XGBoost", "Gradyan artırmalı ağaçlar"),
    "lstm": ("LSTM", "Son 4 dakikanın dizisi, LSTM sinir ağı"),
    "lgbm": ("LightGBM", "Yaprak yönlü gradyan artırmalı ağaçlar (LightGBM)"),
    "cat": ("CatBoost", "Sıralı gradyan artırmalı ağaçlar (CatBoost)"),
    "ens": ("Ensemble", "SVM, Random Forest, XGBoost ve LSTM alarm puanlarının ortalaması"),
    "ens6": ("Ensemble (6 yöntem)", "SVM, Random Forest, XGBoost, LSTM, LightGBM ve CatBoost alarm puanlarının ortalaması"),
}
SOURCES = {  # key -> (title, what the method sees)
    "metric": ("Metrik", "metrik sapmaları (Prometheus)"),
    "log": ("Log · BERT", "log mesajlarının BERT anlam vektörüyle yenilik ölçüleri ve log sayıları (OpenSearch)"),
    "logr": ("Log · RoBERTa", "log mesajlarının RoBERTa anlam vektörüyle yenilik ölçüleri ve log sayıları (OpenSearch)"),
    "trace": ("Trace", "trace süre/hata sapmaları ve çağrı grafiği (Jaeger)"),
    "all": ("Üçü birlikte", "metrik + log + trace özelliklerinin hepsi"),
}
TRAINED = ("svm", "rf", "xgb", "lstm", "lgbm", "cat")
ENSEMBLES = {"ens": ("svm", "rf", "xgb", "lstm"), "ens6": TRAINED}
MODELS = {f"{m}_{s}": (f"{METHODS[m][0]} · {SOURCES[s][0]}", m, s, f"{METHODS[m][1]}; {SOURCES[s][1]}")
          for m in METHODS for s in SOURCES}

# What the report shows: data type -> its models (the five methods; log through BERT and through RoBERTa).
GROUPS = [
    {"key": "metric", "title": "Metrik", "models": [[f"{m}_metric", METHODS[m][0]] for m in METHODS]},
    {"key": "log", "title": "Log", "models": [[f"{m}_{s}", f"{enc} + {METHODS[m][0]}"] for s, enc in (("log", "BERT"), ("logr", "RoBERTa")) for m in METHODS]},
    {"key": "trace", "title": "Trace", "models": [[f"{m}_trace", METHODS[m][0]] for m in METHODS]},
    {"key": "all", "title": "Üçü birlikte", "models": [[f"{m}_all", METHODS[m][0]] for m in METHODS]},
]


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
    if kind == "lgbm":
        from lightgbm import LGBMClassifier
        return LGBMClassifier(n_estimators=300, num_leaves=15, learning_rate=0.05, subsample=0.8, subsample_freq=1,
                              colsample_bytree=0.8, min_child_samples=10, class_weight="balanced", random_state=SEED,
                              n_jobs=4, verbose=-1)
    if kind == "cat":
        from catboost import CatBoostClassifier
        return CatBoostClassifier(iterations=300, depth=4, learning_rate=0.05, auto_class_weights="Balanced",
                                  random_seed=SEED, thread_count=4, verbose=False, allow_writing_files=False)
    if kind == "xgb":
        return XGBClassifier(n_estimators=300, max_depth=4, learning_rate=0.05, subsample=0.8, colsample_bytree=0.8,
                             scale_pos_weight=max(1.0, neg / max(pos, 1)), random_state=SEED, n_jobs=4, eval_metric="logloss")
    raise KeyError(kind)


def training_rows(runs, symptoms=True):
    """Positive: faulty service in its fault minutes. Negative: every service in normal minutes
    (reference + control). With symptoms=True (root-cause ranker) the other services in fault minutes are
    negatives too (affected, not the cause); the alarm model leaves them out because their label is unknown."""
    rows = []
    for run in runs:
        for w in run["references"]:
            rows.append((w, 0))
        for w in run["observed"]:
            if w["expected"] == "anomaly":
                rows.append((w, 1))
            elif w["expected"] == "normal" or (symptoms and w["stage"] == "fault"):
                rows.append((w, 0))
    return rows


def eval_windows(run, model):
    """The windows a run is judged on: labelled normal/anomaly, scored by every model of the report, data present."""
    return [w for w in run["observed"] if w["expected"] in ("normal", "anomaly") and w["_common"] and available(w, model)]


def fit_predict(kind, cols, train, test_windows, symptoms):
    """Train on the given runs, return the 0..1 score of each test window."""
    if kind == "lstm":
        return lstm_fit_predict(train, test_windows, cols, symptoms)
    rows = training_rows(train, symptoms)
    x = matrix([w for w, _ in rows], cols)
    y = np.array([label for _, label in rows])
    tx = matrix(test_windows, cols)
    if kind not in ("xgb", "lgbm", "cat"):  # these three learn a branch for missing values themselves
        x, tx = fill(x, cols), fill(tx, cols)
    clf = make(kind, int(y.sum()), int(len(y) - y.sum())).fit(x, y)
    if kind == "svm":
        # The SVM's own boundary (decision value > 0), mapped to 0..1 so 0.5 is that boundary.
        return 1 / (1 + np.exp(-clf.decision_function(tx)))
    return clf.predict_proba(tx)[:, 1]


def inner_threshold(kind, cols, train, model, folds=4):
    """Alarm threshold chosen ONLY from the training experiments: they are split into groups by experiment,
    each group is scored by a model trained on the others, and the threshold with the best F1 on those
    out-of-group scores is used for the held-out experiment."""
    ordered = sorted(train, key=lambda r: r["id"])
    scores, labels = [], []
    for k in range(folds):
        held = [r for i, r in enumerate(ordered) if i % folds == k]
        rest = [r for i, r in enumerate(ordered) if i % folds != k]
        windows = [w for r in held for w in eval_windows(r, model)]
        if not windows:
            continue
        scores += list(fit_predict(kind, cols, rest, windows, symptoms=False))
        labels += [w["expected"] == "anomaly" for w in windows]
    scores, labels = np.array(scores), np.array(labels)
    best, best_t = -1.0, 0.5
    for t in np.unique(np.round(scores, 4)):
        alarm = scores >= t
        tp = int((alarm & labels).sum()); fp = int((alarm & ~labels).sum()); fn = int((~alarm & labels).sum())
        f1 = 2 * tp / max(1, 2 * tp + fp + fn)
        if f1 > best + 1e-12 or (abs(f1 - best) <= 1e-12 and abs(t - 0.5) < abs(best_t - 0.5)):
            best, best_t = f1, float(t)
    return min(max(best_t, 1e-4), 1 - 1e-4)


def to_half(p, t):
    """Rescale a score so that the chosen threshold t sits at 0.5 (alarm = value > 0.5, order unchanged)."""
    p = np.asarray(p, dtype=float)
    return np.where(p < t, 0.5 * p / t, 0.5 + 0.5 * (p - t) / (1 - t) + 1e-9)


def matrix(windows, cols):
    return np.array([[w["_f"].get(c, 0.0) for c in cols] for w in windows], dtype=float)


def fill(x, cols):
    """Learners without missing-value support: an experiment without stored log text = 'no text' (1), its
    text measures 0. XGBoost keeps NaN and learns the missing branch itself."""
    x = np.asarray(x, dtype=float)
    value = np.array([1.0 if c.endswith("|no_text") else 0.0 for c in cols])
    return np.where(np.isnan(x), value, x)


def sequences(run_windows, cols):
    """For each window: its features and those of the same service's previous SEQ-1 minutes (zeros before).
    The call-graph columns are kept only for the current minute. They exist only for control/fault minutes
    (the normal-period minutes have no call-graph buckets, so they are 0), so in the earlier minutes they would
    tell the LSTM how far into the experiment schedule a window is, not how abnormal it is: that leaked the
    label (trace F1 100%). Every earlier minute therefore gets 0 there, normal or not."""
    graph = [c.startswith("graph|") for c in cols]
    by_service = defaultdict(list)
    for w in run_windows:
        by_service[w["service"]].append(w)
    seq = {}
    for service, items in by_service.items():
        items.sort(key=lambda w: w["window_start"])
        vecs = [[w["_f"].get(c, 0.0) for c in cols] for w in items]
        past = [[0.0 if g else v for v, g in zip(vec, graph)] for vec in vecs]
        for i, w in enumerate(items):
            block = past[max(0, i - SEQ + 1): i] + [vecs[i]]
            block = [[0.0] * len(cols)] * (SEQ - len(block)) + block
            seq[id(w)] = block
    return seq


def lstm_fit_predict(train_runs, test_windows, cols, symptoms=True):
    import torch
    torch.manual_seed(SEED)
    np.random.seed(SEED)
    xs, ys = [], []
    for run in train_runs:
        seq = sequences(run["references"] + run["observed"], cols)
        for w, y in training_rows([run], symptoms):
            xs.append(seq[id(w)])
            ys.append(y)
    x = torch.tensor((np.clip(fill(np.array(xs), cols), -20, 20) / 5).astype(np.float32))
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
    seq = {}
    wanted = {id(w) for w in test_windows}
    for run in {id(RUN_OF[id(w)]): RUN_OF[id(w)] for w in test_windows}.values():
        seq.update({k: v for k, v in sequences(run["references"] + run["observed"], cols).items() if k in wanted})
    test = torch.tensor((np.clip(fill(np.array([seq[id(w)] for w in test_windows]), cols), -20, 20) / 5).astype(np.float32))
    with torch.no_grad():
        return torch.sigmoid(net(test)).numpy()


# ---------------------------------------------------------------- evaluation

def available(w, model):
    """A per-source model scores a window only if the service has that kind of data in the run."""
    f = w["_f"]
    source = model.rsplit("_", 1)[-1]
    if source == "metric":
        return any(n + "|z" in f and (w["signals"].get(n) or f[n + "|gone"]) for n in BY_SOURCE["Prometheus"]) or f["absent|Prometheus"]
    if source == "trace":
        return any(w["signals"].get(n) or f[n + "|gone"] for n in BY_SOURCE["Jaeger"]) or f["absent|Jaeger"]
    if source in ("log", "logr"):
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


def sig(value, digits=6):
    return float(f"{value:.{digits}g}")


def rank_position(scores, root):
    if root not in scores:
        return None
    return sum(v >= scores[root] for v in scores.values())


def evaluate(runs, preds, ranks, model, run_filter=None):
    pairs, positions, per_run = [], [], {}
    for run in runs:
        if run_filter and not run_filter(run):
            continue
        p = preds[run["id"]].get(model, {})
        q = ranks[run["id"]].get(model, p)
        if not p:
            continue  # the model was not run on this experiment (e.g. a log model without stored log text)
        rp, rpos, minutes = [], [], []
        for w in run["observed"]:
            if w["expected"] in ("normal", "anomaly") and w["_common"] and id(w) in p:
                rp.append((w["expected"] == "anomaly", p[id(w)]))
        for b in run["buckets"]:
            if not b["expected_root"] or not all(b["assessed"].get(m) for m in EXISTING):
                continue
            scores = {w["service"]: q[id(w)] for w in run["observed"] if w["window_start"] == b["window_start"] and id(w) in q}
            pos = rank_position(scores, b["expected_root"])
            rpos.append(pos)
            top = sorted(scores.items(), key=lambda item: -item[1])[:3]
            minutes.append({"window_start": b["window_start"], "root": b["expected_root"], "position": pos,
                            "top": [[service, sig(value)] for service, value in top]})
        pairs += rp
        positions += rpos
        per_run[run["id"]] = {**summarise(rp), "top1": (sum(x == 1 for x in rpos) / len(rpos)) if rpos else None,
                               "root_minutes": len(rpos), "top1_hits": sum(x == 1 for x in rpos), "top3_hits": sum(x is not None and x <= 3 for x in rpos),
                               "minutes": minutes,
                               # every minute of every service: [service, minute, alarm score (alarm if > 0.5), root-cause score]
                               # alarm 12 significant digits (a score just above the threshold must stay above 0.5);
                               # root-cause 6 (scores are often tiny: 0.0032 vs 0.0032 would tie at 4 decimals)
                               "scores": [[w["service"], w["window_start"], sig(p[id(w)], 12), sig(q.get(id(w), p[id(w)]))]
                                          for w in run["observed"] if id(w) in p and p[id(w)] is not None]}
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
    data = {  # source -> (feature columns, experiments it can run on)
        "metric": (metric_cols, runs),
        "log": (text_columns("bert") + log_struct, text_runs),
        "logr": (text_columns("roberta") + log_struct, text_runs),
        "trace": (trace_cols, runs),
        "all": (metric_cols + trace_cols + log_struct + text_columns("bert"), runs),
    }
    plans = {f"{m}_{src}": (m, cols, pool) for src, (cols, pool) in data.items() for m in TRAINED}
    preds = {run["id"]: {} for run in runs}   # alarm score, rescaled so the alarm threshold is 0.5
    ranks = {run["id"]: {} for run in runs}   # root-cause ranker score (Top-1 / Top-3)
    thresholds = defaultdict(dict)
    for run in runs:
        for w in run["references"] + run["observed"]:
            RUN_OF[id(w)] = run
    for i, test in enumerate(runs):
        others = [r for r in runs if r["id"] != test["id"]]
        for model, (kind, cols, pool) in plans.items():
            if test not in pool:
                continue
            train = [r for r in others if r in pool]
            keep = [w for w in test["observed"] if available(w, model)]
            t = inner_threshold(kind, cols, train, model)
            alarm = to_half(fit_predict(kind, cols, train, keep, symptoms=False), t)
            rank = fit_predict(kind, cols, train, keep, symptoms=True)
            thresholds[model][test["id"]] = round(t, 4)
            preds[test["id"]][model] = {id(w): float(p) for w, p in zip(keep, alarm)}
            ranks[test["id"]][model] = {id(w): float(p) for w, p in zip(keep, rank)}
        for src in SOURCES:
          for ens_key, ens_members in ENSEMBLES.items():  # mean of the members' scores on the same data
            members = [f"{m}_{src}" for m in ens_members]
            ens, ens_rank = {}, {}
            for w in test["observed"]:
                parts = [preds[test["id"]][m][id(w)] for m in members if id(w) in preds[test["id"]].get(m, {})]
                if parts:
                    ens[id(w)] = sum(parts) / len(parts)
                    ens_rank[id(w)] = sum(ranks[test["id"]][m][id(w)] for m in members if id(w) in ranks[test["id"]].get(m, {})) / len(parts)
            if ens:
                preds[test["id"]][f"{ens_key}_{src}"], ranks[test["id"]][f"{ens_key}_{src}"] = ens, ens_rank
        for m in EXISTING:
            preds[test["id"]][m] = {id(w): (w["scores"][m] / 2 if w["scores"].get(m) is not None else None)
                                    for w in test["observed"] if w["scores"].get(m) is not None}
        print(f"[{i + 1}/{len(runs)}] {test['service']} {test['variant']} tamam ({time.time() - started:.0f} sn)", flush=True)

    every = list(MODELS) + EXISTING
    pooled, subset, per_run = {}, {}, defaultdict(dict)
    for model in every:
        pooled[model], runs_result = evaluate(runs, preds, ranks, model)
        subset[model], _ = evaluate(runs, preds, ranks, model, run_filter=lambda r: r["has_log_text"])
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
        conditions[cond] = {"runs": len(ids), "methods": {m: evaluate(runs, preds, ranks, m, run_filter=lambda r, ids=ids: r["id"] in ids)[0] for m in every}}
    result = {
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "protocol": "Bir deneyi dışarıda bırakma: her deney, o deneyi hiç görmemiş modellerle test edildi.",
        "runs": len(runs), "text_runs": len(text_runs),
        "methods": {k: {"title": t, "description": d} for k, (t, d) in METHODS.items()},
        "sources": {k: {"title": t, "description": d} for k, (t, d) in SOURCES.items()},
        "models": {k: {"title": t, "method": m, "source": src, "description": d} for k, (t, m, src, d) in MODELS.items()},
        "groups": GROUPS,
        "pooled": pooled, "text_subset": subset, "per_run": per_run, "conditions": conditions,
        "existing_check": check, "thresholds": thresholds, "seconds": round(time.time() - started),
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
