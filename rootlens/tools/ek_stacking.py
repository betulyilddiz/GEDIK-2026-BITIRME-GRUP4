"""Hibrit yöntem: Stacking (öğrenen topluluk). Dört temel modelin (SVM, RF, XGBoost, LSTM) puanlarını ortalamak yerine
bir üst model (lojistik regresyon) hangi modele ne kadar güveneceğini ÖĞRENİR.

Sızıntısız (iç içe) protokol, her sınama deneyi için:
  1) Eğitim deneyleri 4 gruba bölünür (deneye göre). Her grubun puanı, diğer 3 grupla eğitilen temel modellerle üretilir
     (dışarıda kalan puanlar, OOF).
  2) Üst model bu OOF puanları üzerinde eğitilir. Alarm eşiği, üst modelin grup-dışı tahminlerinde en iyi F1'i veren
     değerdir (yalnızca eğitim deneylerinden).
  3) Temel modeller tüm eğitim deneyleriyle yeniden eğitilir, sınama deneyi puanlanır, üst model + eşik uygulanır.
Sınama deneyi hiçbir aşamada görülmez. Hiçbir parametre sonuca bakılarak ayarlanmaz.

    rootlens/tools/.venv-modeller/Scripts/python rootlens/tools/ek_stacking.py
"""
import json
import sys
import time
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import model_karsilastirma as mk  # noqa: E402

CALISMA = HERE / ".modeller_calisma"
KINDS = ("svm", "rf", "xgb", "lstm")


def best_threshold(scores, labels):
    best, best_t = -1.0, 0.5
    for t in np.unique(np.round(scores, 4)):
        alarm = scores >= t
        tp = int((alarm & labels).sum()); fp = int((alarm & ~labels).sum()); fn = int((~alarm & labels).sum())
        f1 = 2 * tp / max(1, 2 * tp + fp + fn)
        if f1 > best + 1e-12 or (abs(f1 - best) <= 1e-12 and abs(t - 0.5) < abs(best_t - 0.5)):
            best, best_t = f1, float(t)
    return min(max(best_t, 1e-4), 1 - 1e-4)


def meta_model():
    from sklearn.linear_model import LogisticRegression
    return LogisticRegression(C=1.0, class_weight="balanced", max_iter=2000, random_state=mk.SEED)


def main():
    started = time.time()
    runs = json.load(open(CALISMA / "model_veri.json", encoding="utf-8"))["runs"]
    mk.deviation_features(runs)
    mk.graph_features(runs)
    for run in runs:
        services_with_text = {w["service"] for w in run["references"] if w["logs"]}
        for w in run["references"] + run["observed"]:
            w["_has_ref_text"] = w["service"] in services_with_text
            w["_common"] = all(w["scores"].get(m) is not None for m in mk.EXISTING) if "scores" in w else False
    text_runs = [r for r in runs if r["has_log_text"]]
    mk.text_features(text_runs, mk.embed_all(text_runs, "bert-base-uncased", str(CALISMA)), "bert")
    for run in runs:
        if not run["has_log_text"]:
            for w in run["references"] + run["observed"]:
                w["_f"].update({c: float("nan") for c in mk.text_columns("bert")})
    cols = mk.columns("Metrik") + mk.columns("Trace") + mk.columns("LogStruct") + mk.text_columns("bert")
    for run in runs:
        for w in run["references"] + run["observed"]:
            mk.RUN_OF[id(w)] = run

    preds = {r["id"]: {} for r in runs}
    ranks = {r["id"]: {} for r in runs}
    thresholds = {}
    weights = {}
    for i, test in enumerate(runs):
        train = sorted([r for r in runs if r["id"] != test["id"]], key=lambda r: r["id"])
        # 1) iç grup-dışı (OOF) temel puanlar
        oof, labels, groups = [], [], []
        for k in range(4):
            held = [r for j, r in enumerate(train) if j % 4 == k]
            rest = [r for j, r in enumerate(train) if j % 4 != k]
            windows = [w for r in held for w in mk.eval_windows(r, "stack_all")]
            if not windows:
                continue
            cols_k = np.column_stack([mk.fit_predict(kind, cols, rest, windows, symptoms=False) for kind in KINDS])
            oof.append(cols_k)
            labels += [w["expected"] == "anomaly" for w in windows]
            groups += [k] * len(windows)
        oof, labels, groups = np.vstack(oof), np.array(labels), np.array(groups)
        # 2) üst model eşiği: grup-dışı üst model tahminleriyle
        meta_oof = np.zeros(len(labels))
        for k in np.unique(groups):
            m = meta_model().fit(oof[groups != k], labels[groups != k])
            meta_oof[groups == k] = m.predict_proba(oof[groups == k])[:, 1]
        t = best_threshold(meta_oof, labels)
        final_meta = meta_model().fit(oof, labels)
        # 3) temel modeller tüm eğitimle, sınama deneyi
        keep = mk.eval_windows(test, "stack_all")
        base = np.column_stack([mk.fit_predict(kind, cols, train, keep, symptoms=False) for kind in KINDS])
        p = final_meta.predict_proba(base)[:, 1]
        alarm = mk.to_half(p, t)
        preds[test["id"]]["stack_all"] = {id(w): float(a) for w, a in zip(keep, alarm)}
        ranks[test["id"]]["stack_all"] = {id(w): float(a) for w, a in zip(keep, alarm)}
        thresholds[test["id"]] = round(float(t), 4)
        weights[test["id"]] = [round(float(c), 3) for c in final_meta.coef_[0]]
        print(f"[{i + 1}/{len(runs)}] {test['service']} {test['variant']} ({time.time() - started:.0f} sn)", flush=True)

    res, per_run = mk.evaluate(runs, preds, ranks, "stack_all")
    json.dump({"pooled": res, "per_run": per_run, "thresholds": thresholds, "meta_weights": weights, "order": list(KINDS)},
              open(CALISMA / "ek_stacking_sonuclari.json", "w", encoding="utf-8"), ensure_ascii=False)
    f = lambda v: f"{v * 100:.1f}"
    print(f"\nStacking: F1 {f(res['f1'])}  Duyarlılık {f(res['recall'])}  Kesinlik {f(res['precision'])}  YAO {f(res['false_alarm_rate'])}  "
          f"TP {res['tp']} FP {res['fp']} FN {res['fn']} TN {res['tn']}")
    print("Üst model ağırlıkları (SVM, RF, XGB, LSTM) ortalaması:", np.mean(list(weights.values()), axis=0).round(2).tolist())
    print("yazıldı")


if __name__ == "__main__":
    main()
