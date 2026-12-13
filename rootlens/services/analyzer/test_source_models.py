import json
import os

import main


def test_source_models_file_is_served_and_consistent():
    data = main.study_source_models()
    assert data["available"] is True
    assert data["runs"] >= 1 and data["text_runs"] <= data["runs"]
    assert len(data["models"]) == len(data["methods"]) * len(data["sources"]) == 20
    for key, model in data["models"].items():
        # 5 methods x 4 data types: every key is "<method>_<source>" and both parts are described.
        assert model["method"] in data["methods"] and model["source"] in data["sources"]
        assert key == f"{model['method']}_{model['source']}"
        cell = data["pooled"][key]
        total = cell["tp"] + cell["fp"] + cell["fn"] + cell["tn"]
        assert total == cell["windows"] > 0
        assert abs(cell["f1"] - 2 * cell["tp"] / (2 * cell["tp"] + cell["fp"] + cell["fn"])) < 1e-9


def test_existing_models_reproduce_dashboard_counts():
    # The study's copy of the existing models must equal what the analysis computed (same windows, same labels).
    with open(main.SOURCE_MODELS_FILE, encoding="utf-8") as handle:
        data = json.load(handle)
    for model, counts in data["existing_check"].items():
        assert {k: data["pooled"][model][k] for k in ("tp", "fp", "fn", "tn")} == counts


def test_missing_file_reports_unavailable(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "SOURCE_MODELS_FILE", os.path.join(tmp_path, "none.json"))
    assert main.study_source_models() == {"available": False}


def test_run_result_gets_the_models_minute_scores(monkeypatch):
    study = {"models": {"xgb_all": {"title": "XGBoost · Üçü birlikte", "method": "xgb", "source": "all", "description": ""}},
             "per_run": {"r1": {"xgb_all": {"windows": 2, "tp": 1, "fp": 0, "fn": 0, "tn": 1, "precision": 1.0, "recall": 1.0, "f1": 1.0,
                                           "false_alarm_rate": 0.0, "accuracy": 1.0, "top1": 1.0, "root_minutes": 1, "top1_hits": 1, "top3_hits": 1,
                                           "scores": [["payment", "t1", 0.9, 0.8], ["checkout", "t1", 0.2, 0.3]]}}}}
    monkeypatch.setattr(main, "load_source_models", lambda: study)
    run = {"id": "r1", "result": {"windows": [{"service": "payment", "window_start": "t1", "scores": {}},
                                              {"service": "checkout", "window_start": "t1", "scores": {}}],
                                  "time_buckets": [{"window_start": "t1", "rankings": {}}], "evaluation": {"methods": {}}}}
    out = main.with_source_models(run)
    assert [w["scores"]["xgb_all"] for w in out["result"]["windows"]] == [1.8, 0.4]  # alarm when > 1
    ranking = out["result"]["time_buckets"][0]["rankings"]["xgb_all"]
    assert [c["service"] for c in ranking] == ["payment", "checkout"] and ranking[0]["role"] == "root_candidate"
    assert out["result"]["evaluation"]["methods"]["xgb_all"]["top3"] == 1.0
    assert run["result"]["windows"][0]["scores"] == {}  # the stored run is not modified
    assert main.with_source_models({"id": "other", "result": run["result"]})["result"] is run["result"]
