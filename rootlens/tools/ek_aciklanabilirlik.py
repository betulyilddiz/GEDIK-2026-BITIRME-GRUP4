"""SHAP ve LIME ile XGBoost alarm modelinin açıklanması ('Üçü birlikte' özellikleri, deney dışarıda bırakma).

SHAP : her sınama deneyi için, o deneyi görmemiş XGBoost'un tahminleri açıklanır; 632 etiketli pencerenin hepsi
       'dışarıda bırakılmış' tahminle açıklanmış olur (eğitim verisi üzerinde açıklama yapılmaz).
LIME : iki pencere yerel olarak açıklanır (modelin log-olasılık çıktısı üzerinde; olasılık 1'e doyduğundan); seçim kuralı sabit ve sonuca bakılmadan konmuştur:
       (1) örnek deney (payment / %100 hata, en büyük senaryo grubunun ilk deneyi) hedef servisinin ilk arıza dakikası,
       (2) kaçırılan bir deney (cart / %50, dosyadaki ilk deney) hedef servisinin ilk arıza dakikası.
Hiçbir parametre sonuçlara bakılarak ayarlanmaz. Çıktı: .modeller_calisma/aciklanabilirlik.json

    rootlens/tools/.venv-modeller/Scripts/python rootlens/tools/ek_aciklanabilirlik.py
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
EXAMPLE_PREFIX = "55fa3864"


def pick_lime_targets(runs):
    ex = next(r for r in runs if r["id"].startswith(EXAMPLE_PREFIX))
    miss = next(r for r in runs if r["service"] == "cart" and str(r["variant"]).startswith("50"))
    return {"ornek": ex["id"], "kacirilan": miss["id"]}


def main():
    import shap
    import xgboost as xgb
    from lime.lime_tabular import LimeTabularExplainer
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
    metric_cols, trace_cols = mk.columns("Metrik"), mk.columns("Trace")
    log_cols = mk.columns("LogStruct") + mk.text_columns("bert")
    cols = metric_cols + trace_cols + log_cols
    source_of = {c: "metrik" for c in metric_cols} | {c: "trace" for c in trace_cols} | {c: "log" for c in log_cols}
    targets = pick_lime_targets(runs)

    shap_rows, feat_rows, labels, run_ids, windows = [], [], [], [], []
    lime_out = {}
    for i, test in enumerate(runs):
        train = [r for r in runs if r["id"] != test["id"]]
        rows = mk.training_rows(train, symptoms=False)
        x = mk.matrix([w for w, _ in rows], cols)
        y = np.array([lab for _, lab in rows])
        clf = mk.make("xgb", int(y.sum()), int(len(y) - y.sum())).fit(x, y)
        keep = mk.eval_windows(test, "xgb_all")
        if not keep:
            continue
        tx = mk.matrix(keep, cols)
        sv = shap.TreeExplainer(clf).shap_values(tx)
        shap_rows.append(sv)
        feat_rows.append(tx)
        labels += [w["expected"] == "anomaly" for w in keep]
        run_ids += [test["id"]] * len(keep)
        windows += [[w["service"], w["window_start"]] for w in keep]
        for tag, rid in targets.items():
            if test["id"] != rid:
                continue
            fault = sorted((w for w in test["observed"] if w["service"] == test["service"] and w["stage"] == "fault"),
                           key=lambda w: w["window_start"])
            w = fault[0]
            filled = mk.fill(x, cols)
            inst = mk.fill(mk.matrix([w], cols), cols)[0]
            explainer = LimeTabularExplainer(filled, feature_names=cols, mode="regression",
                                             discretize_continuous=False, random_state=0)
            margin = lambda X: clf.get_booster().predict(xgb.DMatrix(np.asarray(X, dtype=float)), output_margin=True)  # log-olasılık: doymaz
            exp = explainer.explain_instance(inst, margin, num_features=8, num_samples=5000)
            lime_out[tag] = {"run": test["id"], "service": w["service"], "minute": w["window_start"], "scenario": f"{test['service']} / {test['variant']}",
                             "p_alarm": float(clf.predict_proba(mk.matrix([w], cols))[0, 1]), "margin": float(margin(mk.matrix([w], cols))[0]),
                             "weights": [[name, float(wt)] for name, wt in exp.as_list()],
                             "values": {c: float(v) for c, v in zip(cols, inst)}}
        print(f"[{i + 1}/{len(runs)}] ({time.time() - started:.0f} sn)", flush=True)

    sv = np.vstack(shap_rows)
    fx = np.vstack(feat_rows)
    lab = np.array(labels)
    out = {"cols": cols, "source": [source_of[c] for c in cols], "n_windows": int(len(lab)), "n_fault": int(lab.sum()),
           "mean_abs": np.abs(sv).mean(0).tolist(),
           "mean_abs_fault": np.abs(sv[lab]).mean(0).tolist(),
           "mean_signed_fault": sv[lab].mean(0).tolist(),
           "shap": sv.round(5).tolist(), "values": np.nan_to_num(fx, nan=0.0).round(4).tolist(), "label": lab.tolist(),
           "run": run_ids, "windows": windows, "lime": lime_out}
    json.dump(out, open(CALISMA / "aciklanabilirlik.json", "w", encoding="utf-8"), ensure_ascii=False)
    order = np.argsort(-np.abs(sv).mean(0))[:10]
    print("\nEn önemli 10 özellik (ortalama |SHAP|, deney dışarıda bırakma):")
    for j in order:
        print(f"  {cols[j]:45} {np.abs(sv).mean(0)[j]:.3f}  ({source_of[cols[j]]})")
    for s in ("metrik", "log", "trace"):
        print(f"kaynak payı {s}: {sum(np.abs(sv).mean(0)[k] for k, c in enumerate(cols) if source_of[c] == s) / np.abs(sv).mean(0).sum() * 100:.1f}%")
    print("LIME:", {k: (v["scenario"], round(v["p_alarm"], 3)) for k, v in lime_out.items()})


if __name__ == "__main__":
    main()
