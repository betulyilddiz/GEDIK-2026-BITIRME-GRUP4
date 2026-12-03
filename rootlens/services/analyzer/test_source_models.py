import json
import os

import main


def test_source_models_file_is_served_and_consistent():
    data = main.study_source_models()
    assert data["available"] is True
    assert data["runs"] >= 1 and data["text_runs"] <= data["runs"]
    for key, model in data["models"].items():
        assert model["group"] in ("Metrik", "Log", "Trace", "Üçü birlikte")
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
