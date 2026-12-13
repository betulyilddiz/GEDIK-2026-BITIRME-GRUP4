"""Ek temel yöntemler: aynı etiketli veriden öğrenen basit rakipler (makalenin 'adil karşılaştırma' bölümü için).

  lr    : Lojistik regresyon, 'Üçü birlikte' özellikleri üzerinde (SVM/RF/XGBoost ile aynı eğitim verisi ve eşik seçimi).
  zmax  : 'En büyük sapma kuralı': pencerenin 12 sinyalindeki en büyük |z| değeri puandır; alarm eşiği YALNIZCA
          eğitim deneylerinden (iç 4 katlı çapraz doğrulama, en iyi F1) seçilir. Eşik kuralıyla aynı fikir, ama eşik
          sabit değil, etiketli deneylerden öğrenilir. Kök neden sırası da aynı puandır.
  svm   : yeniden üretim denetimi; sonuç model_sonuclari_genis.json'daki svm_all ile birebir aynı çıkmalıdır.

Protokol model_karsilastirma.py ile aynıdır (bir deneyi dışarıda bırakma, aynı pencereler, aynı etiketler).
Eşikler ve hiperparametreler test sonuçlarına bakılarak ayarlanmaz.

    rootlens/tools/.venv-modeller/Scripts/python rootlens/tools/ek_temel_yontemler.py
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
_orig_make, _orig_fit_predict = mk.make, mk.fit_predict


def make(kind, pos, neg):
    if kind == "lr":
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import StandardScaler
        return make_pipeline(StandardScaler(), LogisticRegression(C=1.0, class_weight="balanced", max_iter=3000, random_state=mk.SEED))
    return _orig_make(kind, pos, neg)


def fit_predict(kind, cols, train, test_windows, symptoms):
    if kind == "zmax":
        z = [i for i, c in enumerate(cols) if c.endswith("|z")]
        x = mk.matrix(test_windows, cols)[:, z]
        return 1 - np.exp(-np.nanmax(np.abs(x), axis=1) / 5.0)  # tek yönlü artan dönüşüm; sıralamayı değiştirmez
    return _orig_fit_predict(kind, cols, train, test_windows, symptoms)


mk.make, mk.fit_predict = make, fit_predict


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
    vectors = mk.embed_all(text_runs, "bert-base-uncased", str(CALISMA))
    mk.text_features(text_runs, vectors, "bert")
    for run in runs:
        if not run["has_log_text"]:
            for w in run["references"] + run["observed"]:
                w["_f"].update({c: float("nan") for c in mk.text_columns("bert")})
    cols = mk.columns("Metrik") + mk.columns("Trace") + mk.columns("LogStruct") + mk.text_columns("bert")
    for run in runs:
        for w in run["references"] + run["observed"]:
            mk.RUN_OF[id(w)] = run

    kinds = ("svm", "lr", "zmax")
    preds = {r["id"]: {} for r in runs}
    ranks = {r["id"]: {} for r in runs}
    thresholds = {k: {} for k in kinds}
    for i, test in enumerate(runs):
        train = [r for r in runs if r["id"] != test["id"]]
        keep = [w for w in test["observed"] if mk.available(w, "x_all")]
        for kind in kinds:
            name = f"{kind}_all"
            t = mk.inner_threshold(kind, cols, train, name)
            alarm = mk.to_half(mk.fit_predict(kind, cols, train, keep, symptoms=False), t)
            rank = mk.fit_predict(kind, cols, train, keep, symptoms=True)
            thresholds[kind][test["id"]] = round(float(t), 4)
            preds[test["id"]][name] = {id(w): float(p) for w, p in zip(keep, alarm)}
            ranks[test["id"]][name] = {id(w): float(p) for w, p in zip(keep, rank)}
        print(f"[{i + 1}/{len(runs)}] {test['service']} {test['variant']} ({time.time() - started:.0f} sn)", flush=True)

    out = {"pooled": {}, "per_run": {}, "thresholds": thresholds}
    for kind in kinds:
        name = f"{kind}_all"
        res, per_run = mk.evaluate(runs, preds, ranks, name)
        out["pooled"][name] = res
        for rid, v in per_run.items():
            out["per_run"].setdefault(rid, {})[name] = v
    json.dump(out, open(CALISMA / "ek_temel_sonuclari.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    ref = json.load(open(CALISMA / "model_sonuclari_genis.json", encoding="utf-8"))["pooled"]["svm_all"]
    mine = out["pooled"]["svm_all"]
    same = all(mine[k] == ref[k] for k in ("tp", "fp", "fn", "tn"))
    print("\nYeniden üretim denetimi (svm_all, ana çalışmayla aynı mı):", "EVET" if same else f"HAYIR {mine} / {ref}")
    f = lambda v: "  —  " if v is None else f"{v * 100:5.1f}"
    print("Model      TP   FP   FN   TN   F1    Duyar. Kesin. YAO   Top1  Top3")
    for name, r in out["pooled"].items():
        print(f"{name:9} {r['tp']:4} {r['fp']:4} {r['fn']:4} {r['tn']:4} {f(r['f1'])} {f(r['recall'])} {f(r['precision'])} {f(r['false_alarm_rate'])} {f(r['top1'])} {f(r['top3'])}")
    print("yazıldı:", CALISMA / "ek_temel_sonuclari.json")


if __name__ == "__main__":
    main()
