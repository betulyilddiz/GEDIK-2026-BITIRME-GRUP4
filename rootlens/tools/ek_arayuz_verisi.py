"""Hibrit ve çağrı grafiği çıkarma deneylerinin sonuçlarını arayüzün okuyacağı frontend/src/data/ekDeneyler.js dosyasına yazar.
Kaynak: .modeller_calisma/ek_hibrit_ozet.json (makale için hazırlanan özet; ek_hibrit.py, ek_hibrit_yeniden.py, ek_stacking.py ve ek_grafsiz.py
çıktılarından ve aynı deney dışarıda bırakma protokolünden). Hiçbir sayı elle yazılmaz.

    python rootlens/tools/ek_arayuz_verisi.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
d = json.load(open(HERE / ".modeller_calisma" / "ek_hibrit_ozet.json", encoding="utf-8"))
h, st, ab, b = d["hybrid"], d["stacking"], d["ablation"], d["boot"]
row = lambda x: {k: x[k] for k in ("tp", "fp", "fn", "tn", "recall", "precision", "f1")} | {"far": x.get("far", x.get("false_alarm_rate"))}
out = {
    "runs": d["runs"],
    "hybrid": [
        {"key": "rf", "label": "Random Forest", **row(h["rf_base"])},
        {"key": "rf_hib", "label": "Random Forest + denetimsiz puan", **row(h["rf"])},
        {"key": "xgb", "label": "XGBoost", **row(h["xgb_base"])},
        {"key": "xgb_hib", "label": "XGBoost + denetimsiz puan", **row(h["xgb"])},
        {"key": "ens", "label": "Ensemble", **row(h["ens_base"])},
        {"key": "stack", "label": "Ensemble (öğrenen ağırlık, stacking)", **row(st)},
        {"key": "ens_hib", "label": "Hibrit Ensemble", **row(h["ens"])},
    ],
    "hybridVsEnsemble": {"f1": b["hyb_vs_ens_f1"], "recall": b["hyb_vs_ens_recall"], "hybridF1Ci": b["hyb_f1"]},
    "graph": {
        "f1": {"with": ab["ens"]["with"]["f1"], "without": ab["ens"]["ng"]["f1"], "diff": b["graph_f1"]},
        "top1": {"with": ab["ens"]["with"]["top1"], "without": ab["ens"]["ng"]["top1"], "diff": b["graph_top1"]},
        "top3": {"with": ab["ens"]["with"]["top3"], "without": ab["ens"]["ng"]["top3"], "diff": b["graph_top3"]},
    },
}

# ---- Hibrit Ensemble: panelin diğer sayfaları için (genel, senaryo bazlı, ilk fark etme süresi). Her sayı kayıtlı sonuçtan hesaplanır.
import statistics
from arayuz_verisi import INGESTION_GRACE, WINDOW, detection_seconds, summary  # noqa: E402,F401

CAL = HERE / ".modeller_calisma"
G = json.load(open(CAL / "model_sonuclari_genis.json", encoding="utf-8"))["per_run"]   # makalenin kullandığı kayıt (model_sonuclari.json bozuk)
H = json.load(open(CAL / "ek_hibrit_sonuclari.json", encoding="utf-8"))
HC = json.load(open(CAL / "ek_hibrit_ens_dogru.json", encoding="utf-8"))["counts"]
REPORT = json.load(open(CAL / "rapor_kosular.json", encoding="utf-8"))
RUNS = {r["id"]: r for r in REPORT["runs"]}


def hybrid_part(rid):
    """Bir deneyin hibrit Ensemble kaydı: sayımlar + pencere puanları (SVM, LSTM, hibrit RF, hibrit XGBoost alarm puanlarının ortalaması)."""
    table = lambda rows: {(s, m): a for s, m, a, _ in rows}
    sv, ls = table(G[rid]["svm_all"]["scores"]), table(G[rid]["lstm_all"]["scores"])
    rf, xg = table(H["rf_hib"]["per_run"][rid]["scores"]), table(H["xgb_hib"]["per_run"][rid]["scores"])
    scores = [[s, m, (sv[(s, m)] + ls[(s, m)] + rf[(s, m)] + xg[(s, m)]) / 4, None] for (s, m) in rf if (s, m) in sv and (s, m) in ls and (s, m) in xg]
    return {**HC[rid], "scores": scores, "minutes": G[rid]["ens_all"]["minutes"]}


def block(ids):
    parts = {i: hybrid_part(i) for i in ids if i in HC}
    if not parts:
        return None
    out = summary([{**p, "top1_hits": 0, "top3_hits": 0, "root_minutes": 0} for p in parts.values()])
    delays = [d for i, p in parts.items() for d in [detection_seconds(RUNS[i], p)] if d is not None]
    out.update({"top1": None, "top3": None, "root_minutes": None, "detection_eligible_runs": len(parts),
                "detected_runs": sum(p["tp"] > 0 for p in parts.values()),
                "median_detection_seconds": statistics.median(delays) if delays else None})
    return out


overall = block(list(HC))
conditions = {key: block([i for i in run_ids if i in HC]) for key, run_ids in REPORT["conditions"].items()}
out["overall"] = overall
out["conditions"] = {k: v for k, v in conditions.items() if v}
out["sourceCell"] = {k: overall[k] for k in ("tp", "fp", "fn", "tn")}
HK = json.load(open(CAL / "ek_hibrit_kaynak_sonuclari.json", encoding="utf-8"))   # yalnız metrik / log / trace hibriti (ek_hibrit_kaynak.py)
out["sourceCells"] = {"Hepsi": out["sourceCell"], **{label: {k: HK[src]["ens_hib"]["pooled"][k] for k in ("tp", "fp", "fn", "tn")}
                                                   for src, label in (("metric", "Metrik"), ("log", "Log"), ("trace", "Trace"))}}
print("hibrit genel:", {k: (round(v, 3) if isinstance(v, float) else v) for k, v in overall.items()})

head = ("// Ek deneyler (makale): hibrit yaklaşım ve çağrı grafiği özelliklerinin çıkarılması. Üretici: rootlens/tools/ek_arayuz_verisi.py\n"
        "// Aynı protokol: deney dışarıda bırakma, alarm eşiği yalnız eğitim deneylerinden. Hibrit için kök neden sıralaması ölçülmedi.\n")
(HERE.parent / "frontend" / "src" / "data" / "ekDeneyler.js").write_text(head + "export const ekDeneyler = " + json.dumps(out, ensure_ascii=False, indent=2) + ";\n", encoding="utf-8")
print("yazıldı", len(out["hybrid"]), "satır")
