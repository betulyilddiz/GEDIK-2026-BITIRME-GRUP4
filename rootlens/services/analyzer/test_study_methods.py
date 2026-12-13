import json

import study_methods


def test_study_scores_rankings_and_evaluation_are_added(tmp_path, monkeypatch):
    data = {"methods": ["ens"], "runs": {"r1": {
        "services": ["cart", "checkout"], "minutes": ["m1"], "cells": [[0, 0], [1, 0]],
        "scores": {"ens": [[1.6, 0.9], [0.4, 0.2]]},
        "evaluation": {"ens": {"tp": 1, "fp": 0, "fn": 0, "tn": 1}}}}}
    path = tmp_path / "calisma.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    monkeypatch.setattr(study_methods, "STUDY_FILE", path)
    study_methods._load.cache_clear()
    result = {"windows": [{"service": "cart", "window_start": "m1", "scores": {"KNN": 2.0}},
                          {"service": "checkout", "window_start": "m1", "scores": {}}],
              "time_buckets": [{"window_start": "m1", "rankings": {"KNN": []}}],
              "evaluation": {"methods": {"KNN": {"tp": 0}}}}
    merged = study_methods.with_study("r1", result)
    assert merged["windows"][0]["scores"] == {"KNN": 2.0, "ens": 1.6}
    ranking = merged["time_buckets"][0]["rankings"]["ens"]
    assert [c["service"] for c in ranking] == ["cart", "checkout"] and ranking[0]["role"] == "root_candidate"
    assert merged["evaluation"]["methods"]["ens"]["tp"] == 1 and merged["evaluation"]["methods"]["KNN"] == {"tp": 0}
    assert study_methods.with_study("other", result) is result  # a run outside the study is left as it is
    study_methods._load.cache_clear()
