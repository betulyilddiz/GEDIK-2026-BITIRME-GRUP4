"""Deterministic engineering checks, not real Astronomy research results."""
import json
from datetime import datetime, timedelta, timezone

import pytest
from analysis import analyze
from novelty import MODEL_NAME

BASE = datetime(2026, 11, 1, 10, tzinfo=timezone.utc)


def measured_rows(*, fault="error", fraction=1, missing=None):
    rows = []
    for minute in range(10):
        faulty = minute >= 7
        for service in ("checkout", "payment"):
            for index in range(12):
                event = BASE + timedelta(minutes=minute, seconds=index + 1)
                error = faulty and fault == "error" and index < int(12*fraction)
                delay = 3000 if faulty and fault == "delay" else 20
                data = [
                    ("Prometheus", "request_error", float(error), {"sample_timestamp": event.timestamp()}),
                    ("Prometheus", "request_latency_ms", delay, {"sample_timestamp": event.timestamp()}),
                    ("OpenSearch", "log_event", 1, {"id": f"{minute}-{index}-{service}", "index": "logs", "document": {"@timestamp": event.isoformat(), "severityText": "ERROR" if error else "INFO"}}),
                    ("Jaeger", "span_duration_ms", delay, {"trace_id": f"{minute}-{index}", "span_id": service, "parent_span_id": "checkout" if service == "payment" else None, "status": {"code": 2 if error else 1}, "start_time_unix_nano": int(event.timestamp())*10**9}),
                ]
                for source, metric, value, payload in data:
                    if source != missing:
                        rows.append({"source": source, "service": service, "metric": metric, "value": value, "payload": json.dumps(payload)})
    return rows


def assess(rows, labels=None):
    if labels is None:
        labels = [{"service": "payment", "start_at": (BASE+timedelta(minutes=6)).isoformat(), "end_at": (BASE+timedelta(minutes=7)).isoformat(), "label": "normal"},
                  {"service": "payment", "start_at": (BASE+timedelta(minutes=7)).isoformat(), "end_at": (BASE+timedelta(minutes=10)).isoformat(), "label": "anomaly", "root_cause_service": "payment"}]
    return analyze(rows, labels, (BASE, BASE+timedelta(minutes=6)), (BASE+timedelta(minutes=6), BASE+timedelta(minutes=10)), 60)


@pytest.mark.parametrize("fraction", [.25, .5, 1])
def test_error_intensities_are_detected_and_labels_do_not_drive_predictions(fraction):
    rows = measured_rows(fraction=fraction)
    labeled = assess(rows)
    blind = assess(rows, [])
    assert [w["scores"] for w in labeled["windows"]] == [w["scores"] for w in blind["windows"]]
    assert [w["rankings"] for w in labeled["time_buckets"]] == [w["rankings"] for w in blind["time_buckets"]]
    assert labeled["time_buckets"][-1]["rankings"][MODEL_NAME][0]["service"] == "payment"
    assert labeled["evaluation"]["methods"][MODEL_NAME]["recall"] == 1
    assert labeled["evaluation"]["methods"][MODEL_NAME]["false_alarm_rate"] == 0


def test_delay_is_detected_even_without_error_logs():
    result = assess(measured_rows(fault="delay"))
    assert result["evaluation"]["methods"]["OpenSearch"]["recall"] == 0
    assert result["evaluation"]["methods"][MODEL_NAME]["recall"] == 1
    assert result["time_buckets"][-1]["rankings"][MODEL_NAME][0]["service"] == "payment"


@pytest.mark.parametrize("missing", ["Prometheus", "OpenSearch", "Jaeger"])
def test_missing_source_is_not_synthesized_or_credited(missing):
    result = assess(measured_rows(missing=missing))
    assert all(w["scores"][missing] is None for w in result["windows"])
    assert result["evaluation"]["common_windows"] == 0
    assert result["evaluation"]["methods"][missing]["f1"] is None


def test_missing_root_sources_are_excluded_from_root_evaluation():
    rows = [row for row in measured_rows() if row["service"] != "payment" or row["source"] == "Jaeger"]
    result = assess(rows)
    assert result["time_buckets"][-1]["expected_root"] == "payment"
    assert result["time_buckets"][-1]["assessed"]["Prometheus"] is False
    assert result["time_buckets"][-1]["assessed"]["Jaeger"] is True
    assert result["evaluation"]["common_root_windows"] == 0


def test_duplicates_and_order_do_not_change_scores():
    rows = measured_rows()
    baseline = assess(rows)
    repeated = assess(list(reversed(rows + rows)))
    def score_map(result):
        return {(w["service"], w["window_start"]): w["scores"] for w in result["windows"]}
    assert score_map(baseline) == score_map(repeated)


def test_model_trained_on_two_sources_is_visible_but_not_credited_in_full_comparison():
    result = assess(measured_rows(missing="OpenSearch"))
    assert MODEL_NAME in result["evaluation"]["methods"]
    assert result["evaluation"]["methods"][MODEL_NAME]["available_labeled_windows"] > 0
    assert result["evaluation"]["common_windows"] == 0
    assert result["evaluation"]["methods"][MODEL_NAME]["f1"] is None
