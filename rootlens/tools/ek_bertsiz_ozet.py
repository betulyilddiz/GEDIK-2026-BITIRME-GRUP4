"""BERT'siz ablasyonun ozeti: bertsiz.json (BERT metin ozellikleri cikarilmis, 32 ozellik) ile
model_sonuclari_genis.json (38 ozellik) karsilastirmasi. Deney bazli eslestirilmis bootstrap (10.000, tohum 0).
Cikti: .modeller_calisma/ek_bertsiz_ozet.json"""
import json, os
import numpy as np
from scipy import stats

H = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".modeller_calisma")
L = lambda n: json.load(open(os.path.join(H, n), encoding="utf-8"))
b, g = L("bertsiz.json"), L("model_sonuclari_genis.json")
f1 = lambda c: (2 * c["tp"] / (2 * c["tp"] + c["fp"] + c["fn"])) if (2 * c["tp"] + c["fp"] + c["fn"]) else 0.0
t1 = lambda c: c["top1_hits"] / max(1, c["root_minutes"])
rng = np.random.default_rng(0)
ci = lambda x: [float(v) for v in np.percentile([rng.choice(x, len(x)).mean() for _ in range(10000)], [2.5, 97.5])]
out = {"rows": []}
for key, ad, subset in [("ens_all", "Ensemble, üç kaynak birlikte", False), ("ens_log", "Ensemble, yalnız log", True),
                        ("rf_all", "Random Forest, üç kaynak", False), ("xgb_all", "XGBoost, üç kaynak", False),
                        ("svm_all", "SVM, üç kaynak", False), ("lstm_all", "LSTM, üç kaynak", False)]:
    runs = [r for r in g["per_run"] if g["per_run"][r].get(key, {}).get("windows") and b["per_run"][r].get(key, {}).get("windows")]
    pg, pb = g["pooled"][key], b["pooled"][key]
    if subset:
        pg, pb = g["text_subset"][key], b["text_subset"][key]
    df = np.array([f1(g["per_run"][r][key]) - f1(b["per_run"][r][key]) for r in runs])
    d1 = np.array([t1(g["per_run"][r][key]) - t1(b["per_run"][r][key]) for r in runs])
    p = float(stats.wilcoxon(df).pvalue) if np.any(df) else 1.0
    out["rows"].append({"ad": ad, "n": len(runs), "f1_bert": pg["f1"], "f1_bertsiz": pb["f1"], "top1_bert": pg["top1"], "top1_bertsiz": pb["top1"],
                        "d_f1": float(df.mean()), "d_f1_ci": ci(df), "d_top1": float(d1.mean()), "d_top1_ci": ci(d1), "p_f1": p})
json.dump(out, open(os.path.join(H, "ek_bertsiz_ozet.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
for r in out["rows"]:
    print(r["ad"], r["n"], "F1 %.1f/%.1f" % (r["f1_bert"] * 100, r["f1_bertsiz"] * 100), "Top1 %.1f/%.1f" % (r["top1_bert"] * 100, r["top1_bertsiz"] * 100),
          "dF1 %.1f %s" % (r["d_f1"] * 100, [round(x * 100, 1) for x in r["d_f1_ci"]]), "dTop1 %.1f %s" % (r["d_top1"] * 100, [round(x * 100, 1) for x in r["d_top1_ci"]]))
