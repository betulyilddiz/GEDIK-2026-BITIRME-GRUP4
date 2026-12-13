"""SVM, Random Forest, XGBoost, LSTM and Ensemble from the model study, added to a stored run for the assistant.

calisma_deneyler.json is made by rootlens/tools/arayuz_verisi.py from the leave-one-experiment-out study (every
experiment scored by models that never saw it); the dashboard uses the same file (src/data/calisma_deneyler.json).
Alarm scores there are doubled, so above 1 is an alarm, as for the analyzer's own scores.
"""
import json
import os
from functools import lru_cache
from pathlib import Path

STUDY_METHODS = ("svm", "rf", "xgb", "lstm", "ens")
STUDY_FILE = Path(os.getenv("ROOTLENS_STUDY_FILE", Path(__file__).with_name("calisma_deneyler.json")))

DESCRIPTIONS = {
    "svm": "SVM: arızalı ve normal dakikalardan öğrenen destek vektör makinesi; skor > 1 alarmdır",
    "rf": "Random Forest: arızalı ve normal dakikalardan öğrenen karar ağaçları topluluğu; skor > 1 alarmdır",
    "xgb": "XGBoost: arızalı ve normal dakikalardan öğrenen gradyan artırmalı ağaçlar; skor > 1 alarmdır",
    "lstm": "LSTM: servisin dakikalar boyunca değişimini okuyan yinelemeli sinir ağı; skor > 1 alarmdır",
    "ens": "Ensemble: SVM, Random Forest, XGBoost ve LSTM puanlarının ortalaması; skor > 1 alarmdır",
}
ROOT_CAUSE_TEXT = ("Kök neden puanı aynı yöntemin ayrı eğitilmiş ikinci modelinden gelir: arıza dakikalarında bozulan servisi "
                   "olumlu, etkilenen diğer servisleri olumsuz örnek olarak öğrenir; girdisinde trace çağrı grafiğinden çağıran "
                   "ve çağrılan servislerin sapması da vardır. Deney, o deneyi hiç görmemiş modellerle puanlandı.")


@lru_cache(maxsize=1)
def _load():
    try:
        return json.loads(STUDY_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def with_study(run_id, result):
    """A copy of `result` with the five methods' scores, rankings and evaluation; unchanged if the run is not in the study."""
    data = _load()
    study = (data or {}).get("runs", {}).get(run_id)
    if not result or not study:
        return result
    pairs = {(study["services"][s], study["minutes"][m]): i for i, (s, m) in enumerate(study["cells"])}
    windows = []
    for window in result["windows"]:
        i = pairs.get((window["service"], window["window_start"]))
        if i is not None:
            window = {**window, "scores": {**window["scores"], **{m: study["scores"][m][i][0] for m in data["methods"]}}}
        windows.append(window)
    buckets = []
    for bucket in result["time_buckets"]:
        rankings = dict(bucket["rankings"])
        for method in data["methods"]:
            items = [{"service": study["services"][s], "score": study["scores"][method][i][0], "rank_score": study["scores"][method][i][1]}
                     for i, (s, m) in enumerate(study["cells"])
                     if study["minutes"][m] == bucket["window_start"] and study["scores"][method][i][1] is not None]
            items.sort(key=lambda item: (-item["rank_score"], item["service"]))
            rankings[method] = [{**item, "role": "root_candidate" if k == 0 else "anomalous" if (item["score"] or 0) > 1 else None}
                                for k, item in enumerate(items)]
        buckets.append({**bucket, "rankings": rankings})
    evaluation = {**result["evaluation"], "methods": {**result["evaluation"]["methods"], **study["evaluation"]}}
    return {**result, "windows": windows, "time_buckets": buckets, "evaluation": evaluation}
