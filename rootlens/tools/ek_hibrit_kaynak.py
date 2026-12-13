"""Hibrit yöntem, kaynak bazında: yalnız metrik, yalnız log, yalnız trace.
ek_hibrit.py ile aynı protokol ve aynı ayarlar; tek fark, denetimsiz puanların (OneClassSVM, LOF, Autoencoder, KNN) her kaynak için
yalnızca o kaynağın sinyalleriyle yeniden üretilmesidir (analyzer/novelty.py, sources={kaynak}, min_sources=1; analysis.model_matrix ile aynı yol).
Puanlar yine yalnız deneyin kendi normal döneminden öğrenilir, etiket kullanılmaz.
Hibrit Ensemble = SVM, RF(hibrit), XGBoost(hibrit), LSTM ortalaması (SVM/LSTM: model_sonuclari_genis.json'daki kaynak modelleri).
Parametre ayarı yok, tek koşu.

    rootlens/tools/.venv-modeller/Scripts/python rootlens/tools/ek_hibrit_kaynak.py
"""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "services" / "analyzer"))
import model_karsilastirma as mk  # noqa: E402
import novelty  # noqa: E402

CALISMA = HERE / ".modeller_calisma"
UNSUP = mk.EXISTING
SRC = {"metric": "Prometheus", "log": "OpenSearch", "trace": "Jaeger"}


def signals(w):
    return {n: (v[0], float(v[1]), mk.SIGNALS[n][1]) for n, v in w["signals"].items() if n in mk.SIGNALS}


def add_unsup(run, source, tag):
    cols = [f"unsup{tag}|{m}" for m in UNSUP]
    for w in run["references"]:
        w["_f"].update({c: float("nan") for c in cols})
    fitted = {m: novelty.fit_models(run["references"], signals, kind=m, sources={SRC[source]}, min_sources=1) for m in UNSUP}
    for w in run["observed"]:
        for m, c in zip(UNSUP, cols):
            mod = fitted[m].get(w["service"])
            s = mod.score(signals(w)) if mod else None
            w["_f"][c] = float(s) if s is not None else float("nan")
    return cols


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
        for w in run["references"] + run["observed"]:
            mk.RUN_OF[id(w)] = run
    base = {"metric": (mk.columns("Metrik"), runs),
            "log": (mk.text_columns("bert") + mk.columns("LogStruct"), text_runs),
            "trace": (mk.columns("Trace"), runs)}
    ucols = {}
    for s, (_, pool) in base.items():
        ucols[s] = [add_unsup(r, s, "_" + s) for r in pool][0]
        print(f"{s}: denetimsiz puanlar hazır ({time.time() - started:.0f} sn)", flush=True)

    stored = json.load(open(CALISMA / "model_sonuclari_genis.json", encoding="utf-8"))["per_run"]
    table = lambda rid, key: {(s, t): p for s, t, p, _ in stored[rid][key]["scores"]}
    out = {}
    for s, (cols0, pool) in base.items():
        cols = cols0 + ucols[s]
        model = f"hib_{s}"
        preds = {r["id"]: {} for r in pool}
        for i, test in enumerate(pool):
            train = [r for r in pool if r["id"] != test["id"]]
            keep = [w for w in test["observed"] if mk.available(w, model)]
            for kind in ("rf", "xgb"):
                t = mk.inner_threshold(kind, cols, train, model)
                alarm = mk.to_half(mk.fit_predict(kind, cols, train, keep, symptoms=False), t)
                preds[test["id"]][f"{kind}_hib"] = {id(w): float(a) for w, a in zip(keep, alarm)}
            sv, ls = table(test["id"], f"svm_{s}"), table(test["id"], f"lstm_{s}")
            ens = {}
            for w in keep:
                key = (w["service"], w["window_start"])
                if key in sv and key in ls:
                    ens[id(w)] = (preds[test["id"]]["rf_hib"][id(w)] + preds[test["id"]]["xgb_hib"][id(w)] + sv[key] + ls[key]) / 4
            preds[test["id"]]["ens_hib"] = ens
            print(f"[{s} {i + 1}/{len(pool)}] {test['service']} {test['variant']} ({time.time() - started:.0f} sn)", flush=True)
        out[s] = {}
        f = lambda v: "—" if v is None else f"{v * 100:.1f}"
        for m in ("rf_hib", "xgb_hib", "ens_hib"):
            res, per_run = mk.evaluate(pool, preds, preds, m)
            out[s][m] = {"pooled": res, "per_run": {rid: {k: v[k] for k in ("tp", "fp", "fn", "tn")} for rid, v in per_run.items()}}
            print(f"{s:7} {m:8} F1 {f(res['f1'])}  Duyarlılık {f(res['recall'])}  Kesinlik {f(res['precision'])}  YAO {f(res['false_alarm_rate'])}  "
                  f"TP {res['tp']} FP {res['fp']} FN {res['fn']} TN {res['tn']}", flush=True)
        json.dump(out, open(CALISMA / "ek_hibrit_kaynak_sonuclari.json", "w", encoding="utf-8"), ensure_ascii=False)
    print("yazıldı")


if __name__ == "__main__":
    main()
