"""Çıkarma deneyi: çağrı grafiği özellikleri (graph|*) olmadan tüm model ailesi.
Ana karşılaştırmayla aynı protokol ve aynı ayarlar: bir deneyi dışarıda bırak, eşik iç 4 katlı CV ile yalnız eğitimden,
dört model (SVM, RF, XGBoost, LSTM) ve onların ortalaması (Ensemble). Tek fark: 5 çağrı grafiği sütunu özellik kümesinden çıkarılır.
Kök neden sıralaması ana çalışmadaki gibi (symptoms=True modeller) hesaplanır. Parametre ayarı yok, tek koşu.

    rootlens/tools/.venv-modeller/Scripts/python rootlens/tools/ek_grafsiz.py
"""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import model_karsilastirma as mk  # noqa: E402

CALISMA = HERE / ".modeller_calisma"
KINDS = ("svm", "rf", "xgb", "lstm")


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
    full = mk.columns("Metrik") + mk.columns("Trace") + mk.columns("LogStruct") + mk.text_columns("bert")
    cols = [c for c in full if not c.startswith("graph|")]
    print(f"{len(full)} -> {len(cols)} özellik (graph| çıkarıldı)", flush=True)
    for run in runs:
        for w in run["references"] + run["observed"]:
            mk.RUN_OF[id(w)] = run

    preds = {r["id"]: {} for r in runs}
    ranks = {r["id"]: {} for r in runs}
    for i, test in enumerate(runs):
        train = [r for r in runs if r["id"] != test["id"]]
        keep = [w for w in test["observed"] if mk.available(w, "x_all")]
        for kind in KINDS:
            model = f"{kind}_all"
            t = mk.inner_threshold(kind, cols, train, model)
            alarm = mk.to_half(mk.fit_predict(kind, cols, train, keep, symptoms=False), t)
            rank = mk.fit_predict(kind, cols, train, keep, symptoms=True)
            preds[test["id"]][f"{kind}_ng"] = {id(w): float(p) for w, p in zip(keep, alarm)}
            ranks[test["id"]][f"{kind}_ng"] = {id(w): float(p) for w, p in zip(keep, rank)}
        ens, ens_rank = {}, {}
        for w in keep:
            ens[id(w)] = sum(preds[test["id"]][f"{k}_ng"][id(w)] for k in KINDS) / 4
            ens_rank[id(w)] = sum(ranks[test["id"]][f"{k}_ng"][id(w)] for k in KINDS) / 4
        preds[test["id"]]["ens_ng"], ranks[test["id"]]["ens_ng"] = ens, ens_rank
        print(f"[{i + 1}/{len(runs)}] {test['service']} {test['variant']} ({time.time() - started:.0f} sn)", flush=True)

    out = {}
    f = lambda v: "—" if v is None else f"{v * 100:.1f}"
    for m in [f"{k}_ng" for k in KINDS] + ["ens_ng"]:
        res, per_run = mk.evaluate(runs, preds, ranks, m)
        out[m] = {"pooled": res, "per_run": per_run}
        print(f"{m:8} F1 {f(res['f1'])}  Duyarlılık {f(res['recall'])}  Kesinlik {f(res['precision'])}  YAO {f(res['false_alarm_rate'])}  "
              f"Top1 {f(res['top1'])}  Top3 {f(res['top3'])}  TP {res['tp']} FP {res['fp']} FN {res['fn']} TN {res['tn']}")
    json.dump(out, open(CALISMA / "ek_grafsiz_sonuclari.json", "w", encoding="utf-8"), ensure_ascii=False)
    print("yazıldı")


if __name__ == "__main__":
    main()
