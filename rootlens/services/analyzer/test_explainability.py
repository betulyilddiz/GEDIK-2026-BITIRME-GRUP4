import numpy as np
import pytest

from analysis import DEPENDENCY_WEIGHT, detection_summary, rank_services
from novelty import fit_models


def window(service, scores, expected=None, span_error=0.0):
    return {"service": service, "scores": scores, "expected": expected, "evidence": {},
            "features": {"jaeger__span_error": {"mean": span_error}}}


def test_accuracy_and_the_other_metrics_use_the_standard_confusion_formulas():
    windows = [window("a", {}, "anomaly")] * 3 + [window("a", {}, "normal")] * 7
    scores = [2.0, 2.0, 0.5] + [2.0] + [0.5] * 6            # tp=2, fn=1, fp=1, tn=6
    result = detection_summary(windows, scores)
    assert (result["tp"], result["fn"], result["fp"], result["tn"]) == (2, 1, 1, 6)
    assert result["precision"] == pytest.approx(2 / 3)
    assert result["recall"] == pytest.approx(2 / 3)
    assert result["f1"] == pytest.approx(2 * 2 / (2 * 2 + 1 + 1))
    assert result["false_alarm_rate"] == pytest.approx(1 / 7)
    assert result["accuracy"] == pytest.approx(8 / 10)
    assert result["accuracy"] != result["f1"]                # F1 is not "overall accuracy"


def test_root_cause_score_keeps_its_parts_visible():
    windows = [window("checkout", {"Fused": 3.0}, span_error=0.4), window("payment", {"Fused": 3.0}, span_error=0.4)]
    ranked = rank_services(windows, "Fused", {("checkout", "payment", "trace-1")})
    by_service = {item["service"]: item for item in ranked}
    payment, checkout = by_service["payment"], by_service["checkout"]
    assert payment["dependency_bonus"] == DEPENDENCY_WEIGHT and payment["dependency_penalty"] == 0
    assert checkout["dependency_penalty"] == DEPENDENCY_WEIGHT and checkout["dependency_bonus"] == 0
    for item in ranked:
        assert item["rank_score"] == pytest.approx(item["score"] + item["dependency_bonus"] - item["dependency_penalty"])
    assert ranked[0]["service"] == "payment"                 # the callee outranks the caller that only passes the failure up


def test_autoencoder_explanation_names_the_features_that_broke_the_reconstruction():
    rng = np.random.default_rng(7)
    names = ["error rate", "latency", "logs"]
    def signals(values):
        return {name: ("Prometheus" if i < 2 else "OpenSearch", float(value), 0.05) for i, (name, value) in enumerate(zip(names, values))}
    normal = [{"service": "payment", "values": [0.0, 10 + rng.normal(0, .3), 20 + rng.normal(0, .3)]} for _ in range(8)]
    models = fit_models(normal, lambda w: signals(w["values"]), kind="Autoencoder")
    model = models["payment"]
    explained = model.explain(signals([0.9, 10.0, 20.0]))   # only the error rate broke
    assert explained["model"] == "Autoencoder" and explained["score"] > 1
    assert explained["features"][0]["name"] == "error rate"
    assert sum(item["share"] for item in explained["features"]) == pytest.approx(1.0)
    assert explained["score"] == pytest.approx(model.score(signals([0.9, 10.0, 20.0])))
    description = model.describe()
    assert description["features"] == sorted(names) and len(description["typical"]) == len(description["scale"]) == 3


def test_a_rate_fault_without_any_failed_request_is_marked_not_effective():
    from main import fault_stats

    def run(variant, calls, failed):
        audit = {"state": "observed", "observed_server_spans": calls, "error_server_spans": failed, "expected_operation": "Charge"}
        return {"service": "payment", "configuration": {"fault_variant": variant},
                "windows": [{"stage": "fault", "start": "t", "collection": {"operation_audit": audit}}]}
    assert fault_stats(run("50%", 50, 0))["effective"] is False
    assert fault_stats(run("50%", 50, 24))["effective"] is True
    assert fault_stats(run("50%", 5, 0))["effective"] is None      # too few requests to judge
    assert fault_stats(run("10%", 50, 0))["effective"] is None     # a 10% fault may legitimately show nothing


def test_a_rate_fault_whose_target_operation_never_appeared_is_not_counted():
    from main import fault_stats

    def run(variant, states):
        audit = lambda state: {"state": state, "observed_server_spans": 3, "error_server_spans": 1, "expected_operation": "EmptyCart"}
        return {"service": "cart", "configuration": {"fault_variant": variant},
                "windows": [{"stage": "fault", "start": "t", "collection": {"operation_audit": audit(state)}} for state in states]}
    stats = fault_stats(run("100%", ["not_observed", "not_observed", "not_observed"]))
    assert stats["effective"] is False and "gözlenmedi" in stats["invalid_reason"]
    assert fault_stats(run("100%", ["not_observed", "observed", "not_observed"]))["effective"] is None   # something was seen: cannot tell
    assert fault_stats(run("10%", ["not_observed"]))["effective"] is None                                  # small fault: never judged
    assert fault_stats({"service": "payment", "configuration": {"fault_variant": "unreachable"}, "windows": [{"stage": "fault", "start": "t", "collection": {"operation_audit": {"state": "not_observed"}}}]})["effective"] is None


def test_one_eligibility_rule_decides_which_experiments_enter_the_pooled_numbers():
    import main

    def run(policy, late="done", service="payment", variant="100%", state="observed"):
        audit = {"state": state, "observed_server_spans": 3, "error_server_spans": 1, "expected_operation": "Charge"}
        return {"service": service, "configuration": {"fault_variant": variant}, "late_arrivals": {"state": late},
                "windows": [{"stage": "fault", "start": "t", "collection": {"policy": policy, "operation_audit": audit}}]}
    assert main.pool_exclusion(run(main.COLLECTION_POLICY)) is None
    assert "politikası" in main.pool_exclusion(run("older-policy"))
    assert "Geç trace" in main.pool_exclusion(run(main.COLLECTION_POLICY, late="pending"))
    assert "gözlenmedi" in main.pool_exclusion(run(main.COLLECTION_POLICY, state="not_observed"))
