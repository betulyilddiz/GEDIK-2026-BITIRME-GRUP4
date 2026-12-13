"""Ek istatistik: makro/mikro metrikler, karisiklik matrisleri, eslestirilmis testler (Holm duzeltmeli),
senaryo bazli tablo. Yalnizca MEVCUT sonuc dosyalarindan okur; hicbir model yeniden egitilmez.

Girdi : .modeller_calisma/model_sonuclari_genis.json, ek_temel_sonuclari.json, ek_hibrit_ens_dogru.json
Cikti : .modeller_calisma/ek_istatistik_sonuclari.json  (+ ekrana ozet)
Calistirma: .venv-modeller/Scripts/python.exe -I ek_istatistik.py
"""
import json
import math
import os
import random

import numpy as np
from scipy import stats

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".modeller_calisma")


def load(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as f:
        return json.load(f)


def f1_of(c):
    d = 2 * c["tp"] + c["fp"] + c["fn"]
    return 2 * c["tp"] / d if d else 0.0


def prf(tp, fp, fn):
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / (tp + fn) if tp + fn else 0.0
    return p, r, (2 * p * r / (p + r) if p + r else 0.0)


def macro_micro(c):
    """Iki sinif (ariza / normal): pencere duzeyinde makro-F1; mikro = pozitif sinif F1 (ikili problemde
    mikro-ortalama dogruluga esittir). Dengesiz veride makro-F1 normal sinifi da hesaba katar."""
    tp, fp, fn, tn = c["tp"], c["fp"], c["fn"], c["tn"]
    _, _, f_pos = prf(tp, fp, fn)
    _, _, f_neg = prf(tn, fn, fp)
    n = tp + fp + fn + tn
    spec = tn / (tn + fp) if tn + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    return {"f1_ariza": f_pos, "f1_normal": f_neg, "makro_f1": (f_pos + f_neg) / 2,
            "mikro_f1_dogruluk": (tp + tn) / n, "dengeli_dogruluk": (rec + spec) / 2,
            "ozgullük": spec, "n": n}


def mcc(c):
    tp, fp, fn, tn = (float(c[k]) for k in ("tp", "fp", "fn", "tn"))
    d = math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
    return (tp * tn - fp * fn) / d if d else 0.0


def holm(pvals):
    order = sorted(range(len(pvals)), key=lambda i: pvals[i])
    adj = [None] * len(pvals)
    running = 0.0
    m = len(pvals)
    for rank, i in enumerate(order):
        running = max(running, (m - rank) * pvals[i])
        adj[i] = min(1.0, running)
    return adj


def wilcoxon(a, b):
    a, b = np.array(a, float), np.array(b, float)
    d = a - b
    if not np.any(d):
        return 1.0
    try:
        return float(stats.wilcoxon(a, b, zero_method="wilcox", alternative="two-sided").pvalue)
    except ValueError:
        return 1.0


def boot_ci(diff, n=10000, seed=0):
    rng = np.random.default_rng(seed)
    diff = np.array(diff, float)
    means = [rng.choice(diff, len(diff), replace=True).mean() for _ in range(n)]
    return float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5))


def main():
    g = load("model_sonuclari_genis.json")
    temel = load("ek_temel_sonuclari.json")
    hyb = load("ek_hibrit_ens_dogru.json")
    out = {"not": "Deney duzeyinde eslestirilmis testler (n = gecerli deney sayisi). Wilcoxon isaretli sira testi, "
                  "Holm duzeltmesi; hepsi ens_all referansina karsi."}
    runs = list(g["per_run"])

    # 1) Havuzlanmis karisiklik matrisleri + makro/mikro
    pooled = {k: g["pooled"][k] for k in ("svm_all", "rf_all", "xgb_all", "lstm_all", "lgbm_all", "cat_all", "ens_all", "ens6_all")}
    pooled["lr_all"] = temel["pooled"]["lr_all"]
    pooled["zmax_all"] = temel["pooled"]["zmax_all"]
    tab = {}
    for k, c in pooled.items():
        row = {m: c[m] for m in ("tp", "fp", "fn", "tn")}
        row.update(macro_micro(c))
        row["mcc"] = mcc(c)
        row["f1_pozitif"] = f1_of(c)
        tab[k] = row
    # hibrit ensemble (alarm): deney bazli sayimlardan toplanir
    hc = {m: sum(hyb["counts"][r][m] for r in hyb["counts"]) for m in ("tp", "fp", "fn", "tn")}
    row = dict(hc)
    row.update(macro_micro(hc))
    row["mcc"] = mcc(hc)
    row["f1_pozitif"] = f1_of(hc)
    tab["hibrit_ens"] = row
    out["havuzlanmis"] = tab

    # 2) Deney bazli makro (deneyler arasi ortalama +- std, ortanca)
    def per_run_f1(method, src):
        return [f1_of(src[r][method]) for r in runs]
    per = {}
    for k in ("svm_all", "rf_all", "xgb_all", "lstm_all", "lgbm_all", "cat_all", "ens_all", "ens6_all"):
        per[k] = [f1_of(g["per_run"][r][k]) for r in runs]
    per["lr_all"] = [f1_of(temel["per_run"][r]["lr_all"]) for r in runs]
    per["zmax_all"] = [f1_of(temel["per_run"][r]["zmax_all"]) for r in runs]
    per["hibrit_ens"] = [f1_of(hyb["counts"][r]) for r in runs]
    out["deney_bazli_f1"] = {k: {"ortalama": float(np.mean(v)), "std": float(np.std(v, ddof=1)),
                                 "ortanca": float(np.median(v))} for k, v in per.items()}

    # 3) Eslestirilmis testler (ens_all'a karsi), F1 ve Top-1 icin
    top1 = {k: [g["per_run"][r][k]["top1_hits"] / max(1, g["per_run"][r][k]["root_minutes"]) for r in runs]
            for k in ("svm_all", "rf_all", "xgb_all", "lstm_all", "lgbm_all", "cat_all", "ens_all", "ens6_all")}
    tests = []
    others = [k for k in per if k != "ens_all"]
    for metric, data in (("F1 (deney bazli)", per), ("Top-1 (deney bazli)", top1)):
        names = [k for k in others if k in data]
        ps = [wilcoxon(data["ens_all"], data[k]) for k in names]
        adj = holm(ps)
        for k, p, a in zip(names, ps, adj):
            diff = np.array(data["ens_all"]) - np.array(data[k])
            lo, hi = boot_ci(diff)
            tests.append({"olcut": metric, "karsi": k, "ort_fark": float(diff.mean()), "ci95": [lo, hi],
                          "p": p, "p_holm": a, "n": len(runs),
                          "ens_daha_iyi": int((diff > 0).sum()), "ens_daha_kotu": int((diff < 0).sum())})
    out["eslestirilmis_testler"] = tests

    # 4) Senaryo (servis / yogunluk) bazli: ens_all havuzlanmis metrikleri
    sc = {}
    for cond, v in g["conditions"].items():
        c = v["methods"]["ens_all"]
        sc[cond] = {"deney": v["runs"], "pencere": c["windows"], "tp": c["tp"], "fp": c["fp"], "fn": c["fn"],
                    "tn": c["tn"], "f1": c["f1"], "recall": c["recall"], "top1": c.get("top1"), "top3": c.get("top3")}
    out["senaryo_ens_all"] = sc

    # 5) Zaman / kaynak (mevcut olcumler)
    out["sure"] = {"toplam_saniye": g["seconds"], "deney": g["runs"],
                   "deney_basi_saniye": g["seconds"] / g["runs"]}

    with open(os.path.join(HERE, "ek_istatistik_sonuclari.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)

    print("== Makro/mikro (havuzlanmis) ==")
    for k, r in tab.items():
        print(f"{k:11s} F1+ {r['f1_pozitif']*100:5.1f}  makroF1 {r['makro_f1']*100:5.1f}  "
              f"dengeli-dog {r['dengeli_dogruluk']*100:5.1f}  MCC {r['mcc']:.3f}  "
              f"TP/FP/FN/TN {r['tp']}/{r['fp']}/{r['fn']}/{r['tn']}")
    print("== Eslestirilmis testler (ens_all vs) ==")
    for t in tests:
        print(f"{t['olcut']:20s} {t['karsi']:11s} fark {t['ort_fark']*100:+6.1f} CI[{t['ci95'][0]*100:+.1f};{t['ci95'][1]*100:+.1f}] "
              f"p={t['p']:.4f} holm={t['p_holm']:.4f} (+{t['ens_daha_iyi']}/-{t['ens_daha_kotu']})")


if __name__ == "__main__":
    main()
