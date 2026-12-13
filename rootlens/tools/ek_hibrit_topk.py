"""[KOK NEDEN SIRALAMASI EKI] Hibrit yöntem için gerçek sıralayıcı (symptoms=True) eğitir; alarm sonuçlarını yeniden üretir.
Hibrit yöntem: denetimsiz skor + denetimli model.
Dört denetimsiz yöntemin (OneClassSVM, LOF, Autoencoder, KNN) pencere puanları, Random Forest ve XGBoost'a EK ÖZELLİK olarak
verilir. Bu puanlar etiket kullanmadan, her deneyin kendi referans döneminden öğrenilmiştir. Referans (normal) pencerelerde puan
yoktur, eksik değer olarak bırakılır (XGBoost kendi öğrenir, RF için 0 'normal' demektir).
Protokol ana karşılaştırmayla aynıdır: bir deneyi dışarıda bırak, eşik yalnız eğitim deneylerinden (iç 4 katlı) seçilir.
Hibrit Ensemble = SVM, RF(hibrit), XGBoost(hibrit), LSTM'in ortalaması (SVM ve LSTM ana çalışmadaki kayıtlı puanlardır).
Hiçbir parametre sonuca bakılarak ayarlanmaz; tek koşu.

    rootlens/tools/.venv-modeller/Scripts/python rootlens/tools/ek_hibrit.py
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
UNSUP = mk.EXISTING
UCOLS = [f"unsup|{m}" for m in UNSUP]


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
        for w in run["references"]:
            w["_f"].update({c: float("nan") for c in UCOLS})
        for w in run["observed"]:
            sc = w.get("scores") or {}
            for m, c in zip(UNSUP, UCOLS):
                v = sc.get(m)
                w["_f"][c] = float(v) if v is not None else float("nan")
    base = mk.columns("Metrik") + mk.columns("Trace") + mk.columns("LogStruct") + mk.text_columns("bert")
    cols = base + UCOLS
    for run in runs:
        for w in run["references"] + run["observed"]:
            mk.RUN_OF[id(w)] = run

    stored = json.load(open(CALISMA / "model_sonuclari_genis.json", encoding="utf-8"))["per_run"]
    stored_rank = {rid: {k: {(s, t): q for s, t, p, q in v["scores"]} for k, v in d.items() if k in ("svm_all", "lstm_all")}
                   for rid, d in stored.items()}
    stored_alarm = {rid: {k: {(s, t): p for s, t, p, _ in v["scores"]} for k, v in d.items() if k in ("svm_all", "lstm_all")}
                    for rid, d in stored.items()}

    kinds = ("rf", "xgb")
    preds = {r["id"]: {} for r in runs}
    ranks = {r["id"]: {} for r in runs}
    for i, test in enumerate(runs):
        train = [r for r in runs if r["id"] != test["id"]]
        keep = mk.eval_windows(test, "hib_all")
        for kind in kinds:
            t = mk.inner_threshold(kind, cols, train, "hib_all")
            alarm = mk.to_half(mk.fit_predict(kind, cols, train, keep, symptoms=False), t)
            preds[test["id"]][f"{kind}_hib"] = {id(w): float(a) for w, a in zip(keep, alarm)}
            # Sıralayıcı, ana çalışmadaki gibi deneydeki TÜM gözlenen pencereleri skorlar (etiketsiz, etkilenen servisler dahil);
            # yalnız etiketli pencereler olsaydı arıza dakikasında tek aday hedef servis kalır ve Top-1 kendiliğinden %100 olurdu.
            keep_rank = [w for w in test["observed"] if mk.available(w, "hib_all")]
            rk = mk.fit_predict(kind, cols, train, keep_rank, symptoms=True)
            ranks[test["id"]][f"{kind}_hib"] = {id(w): float(a) for w, a in zip(keep_rank, rk)}
        ens, ens_rank = {}, {}
        for w in keep_rank:
            key = (w["service"], w["window_start"])
            rparts = [ranks[test["id"]]["rf_hib"][id(w)], ranks[test["id"]]["xgb_hib"][id(w)]]
            for k in ("svm_all", "lstm_all"):
                if key in stored_rank[test["id"]][k]:
                    rparts.append(stored_rank[test["id"]][k][key])
            ens_rank[id(w)] = sum(rparts) / len(rparts)
        for w in keep:
            key = (w["service"], w["window_start"])
            parts = [preds[test["id"]]["rf_hib"][id(w)], preds[test["id"]]["xgb_hib"][id(w)]]
            for k in ("svm_all", "lstm_all"):
                parts.append(stored_alarm[test["id"]][k][key])
            ens[id(w)] = sum(parts) / 4
        preds[test["id"]]["ens_hib"] = ens
        ranks[test["id"]]["ens_hib"] = ens_rank
        print(f"[{i + 1}/{len(runs)}] {test['service']} {test['variant']} ({time.time() - started:.0f} sn)", flush=True)

    out = {}
    f = lambda v: "—" if v is None else f"{v * 100:.1f}"
    for m in ("rf_hib", "xgb_hib", "ens_hib"):
        res, per_run = mk.evaluate(runs, preds, ranks, m)
        out[m] = {"pooled": res, "per_run": per_run}
        print(f"{m:8} F1 {f(res['f1'])}  Duyarlılık {f(res['recall'])}  Kesinlik {f(res['precision'])}  YAO {f(res['false_alarm_rate'])}  "
              f"Top1 {f(res['top1'])}  Top3 {f(res['top3'])}  TP {res['tp']} FP {res['fp']} FN {res['fn']} TN {res['tn']}")
    json.dump(out, open(CALISMA / "ek_hibrit_topk_sonuclari.json", "w", encoding="utf-8"), ensure_ascii=False)
    print("yazıldı")


if __name__ == "__main__":
    main()
