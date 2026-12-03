"""Regressions for defects found against the running Astronomy Shop on 13 Nov 2026."""
import asyncio
import json
from datetime import datetime, timedelta, timezone

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

import analysis
import assistant
import main
import novelty
import week5
from study import known_labels

BASE = datetime(2026, 11, 13, 10, tzinfo=timezone.utc)
CFG = {"prometheus_url": "http://metrics", "logs_url": "http://logs", "jaeger_url": "http://traces/jaeger/ui"}


def jaeger_client(monkeypatch, traces_response, seen=None):
    factory = httpx.AsyncClient

    def response(request):
        if request.url.path.endswith("/services"):
            return httpx.Response(200, json={"services": ["checkout"]})
        if seen is not None:
            seen.append(dict(request.url.params))
        return traces_response
    monkeypatch.setattr(week5.httpx, "AsyncClient", lambda **kw: factory(transport=httpx.MockTransport(response), **kw))


def test_jaeger_no_traces_found_is_an_empty_window_not_a_source_error(monkeypatch):
    # Jaeger 2.21 answers an empty search with HTTP 404 and this body.
    jaeger_client(monkeypatch, httpx.Response(404, json={"error": {"httpCode": 404, "message": "No traces found"}}))
    result = asyncio.run(week5.fetch_snapshot(CFG, window=(BASE, BASE + timedelta(minutes=1)), trace_service="checkout", trace_only=True))
    assert result["sources"]["Jaeger"] == "empty"
    assert list(week5.trace_resources('{"error":{"httpCode":404,"message":"No traces found"}}')) == []


def test_other_jaeger_failures_still_count_as_errors(monkeypatch):
    jaeger_client(monkeypatch, httpx.Response(404, text="404 page not found"))
    result = asyncio.run(week5.fetch_snapshot(CFG, window=(BASE, BASE + timedelta(minutes=1)), trace_service="checkout", trace_only=True))
    assert result["sources"]["Jaeger"] == "error"


def test_trace_limit_uses_parameter_names_jaeger_honours(monkeypatch):
    seen = []
    jaeger_client(monkeypatch, httpx.Response(404, json={"error": {"httpCode": 404, "message": "No traces found"}}), seen)
    asyncio.run(week5.fetch_snapshot(CFG, window=(BASE, BASE + timedelta(minutes=1)), trace_service="checkout", trace_only=True))
    assert seen[0]["query.num_traces"] == "80" and seen[0]["query.search_depth"] == "80"
    assert "query.numTraces" not in seen[0]


def test_metric_queries_cover_services_without_native_request_metrics():
    queries = week5.default_queries(window=(BASE, BASE + timedelta(minutes=1)))
    for name in ("request_rate", "error_rate", "request_latency_ms"):
        assert "traces_span_metrics" in queries[name]
    # A service with native metrics must not also receive span-metric errors/latency.
    assert "unless on(service_name)" in queries["error_rate"]
    assert "unless on(service_name)" in queries["request_latency_ms"]
    assert "SPAN_KIND_CONSUMER" in queries["request_rate"]  # Kafka consumers: accounting, fraud-detection


def window(service, features, start=BASE):
    return {"service": service, "window_start": start.isoformat(), "window_end": (start + timedelta(minutes=1)).isoformat(),
            "features": {key: {"mean": value, "count": 1} for key, value in features.items()}}


def test_payment_success_drop_is_detected_with_sparse_normal_data():
    # Real run 363e9e41: sparse normal rates made the lower bound 0, so a total outage scored 0.
    rates = [0.05, 0.0, 0.1, 0.05, 0.0, 0.1]
    limits = analysis.fit_reference([window("payment", {"prometheus__payment_success_rate": rate}) for rate in rates])
    threshold = limits["payment", analysis.PAYMENT_SUCCESS_SIGNAL]
    assert threshold > 0
    outage = analysis.score_window(window("payment", {"prometheus__payment_success_rate": 0.0}), limits)
    assert outage["scores"]["Prometheus"] > 1
    healthy = analysis.score_window(window("payment", {"prometheus__payment_success_rate": 0.05}), limits)
    assert healthy["scores"]["Prometheus"] <= 1


def test_observability_and_traffic_services_are_never_candidates():
    stamp = (BASE + timedelta(seconds=5)).timestamp()
    rows = [{"source": "Prometheus", "service": service, "metric": "request_rate", "value": 1.0,
             "payload": json.dumps({"sample_timestamp": stamp}), "collected_at": BASE.isoformat()}
            for service in ("jaeger", "load-generator", "frontend-web", "otelcol-contrib", "payment")]
    samples, _ = analysis.telemetry_features(rows, (BASE, BASE + timedelta(minutes=1)), (BASE + timedelta(minutes=1), BASE + timedelta(minutes=2)), 60)
    assert {row["service"] for row in samples} == {"payment"}


def scored(service, score, raw):
    return {"service": service, "features": {}, "scores": {"Prometheus": score},
            "evidence": {"Prometheus": {"score": score, "raw_score": raw}}}


def test_clipped_ties_use_unclipped_strength_and_never_alphabetical_luck():
    ranked = analysis.rank_services([scored("order", 4.0, 5.0), scored("payment", 4.0, 9.0)], "Prometheus", set())
    assert [item["service"] for item in ranked] == ["payment", "order"]
    tied = analysis.rank_services([scored("order", 4.0, 5.0), scored("payment", 4.0, 5.0)], "Prometheus", set())
    # Exact ties are not a correct Top-1 for either service.
    assert analysis.root_position(tied, "payment") == 2
    assert analysis.root_position(tied, "order") == 2
    assert analysis.root_position(ranked, "payment") == 1


def test_control_window_labels_every_service_normal_fault_only_target():
    run = {"service": "payment", "reference_start": BASE.isoformat(), "fault_start": (BASE + timedelta(minutes=10)).isoformat()}
    windows = {BASE + timedelta(minutes=6), BASE + timedelta(minutes=10)}
    labels = known_labels(run, windows)
    control = next(item for item in labels if item["label"] == "normal")
    fault = next(item for item in labels if item["label"] == "anomaly")
    assert control["service"] == "*" and fault["service"] == "payment"
    indexed = {"*": [(BASE + timedelta(minutes=6), BASE + timedelta(minutes=7), control)],
               "payment": [(BASE + timedelta(minutes=10), BASE + timedelta(minutes=11), fault)]}
    assert analysis.label_window(window("cart", {}, BASE + timedelta(minutes=6)), indexed) == ("normal", None)
    assert analysis.label_window(window("payment", {}, BASE + timedelta(minutes=6)), indexed) == ("normal", None)
    assert analysis.label_window(window("payment", {}, BASE + timedelta(minutes=10)), indexed) == ("anomaly", "payment")
    assert analysis.label_window(window("cart", {}, BASE + timedelta(minutes=10)), indexed) == (None, None)


def test_svm_boundary_includes_held_out_normal_variability():
    rng = np.random.default_rng(7)
    normal = [{"service": "cart", "signals": {"a": ("Prometheus", float(v1), 0.1), "b": ("Jaeger", float(v2), 0.1)}}
              for v1, v2 in rng.normal(1.0, 0.2, size=(6, 2))]
    model = novelty.fit_models(normal, lambda item: item["signals"])["cart"]
    for item in normal:
        assert model.score(item["signals"]) <= 1


def test_saturated_far_anomaly_always_alarms():
    # Lab run 13 Nov: order at 100% HTTP errors scored 0 because the relaxed boundary had
    # reached the RBF saturation floor. Points unlike every normal window must alarm.
    normal = [{"service": "order", "signals": {"err": ("Prometheus", 0.0, 0.05), "lat": ("Jaeger", 5.0 + i * 0.3 + (2.0 if i == 3 else 0), 1.0)}}
              for i in range(6)]
    model = novelty.fit_models(normal, lambda item: item["signals"])["order"]
    assert model.score({"err": ("Prometheus", 1.0, 0.05), "lat": ("Jaeger", 1.0, 1.0)}) > 1
    assert model.score({"err": ("Prometheus", 0.0, 0.05), "lat": ("Jaeger", 3000.0, 1.0)}) > 1


def gemini(monkeypatch, handler):
    monkeypatch.setenv("GEMINI_API_KEY", "private-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.8-flash")
    factory = httpx.AsyncClient
    monkeypatch.setattr(assistant.httpx, "AsyncClient", lambda **kw: factory(transport=httpx.MockTransport(handler), **kw))


def answer(text):
    return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": text}]}}]})


@pytest.mark.parametrize("failure", [503, 429, 404, "timeout"])
def test_overloaded_model_falls_back_to_fast_model_and_says_so(monkeypatch, failure):
    calls = []

    def handler(request):
        calls.append(request.url.path)
        if "gemini-3.8-flash" in request.url.path:
            if failure == "timeout":
                raise httpx.ReadTimeout("slow", request=request)
            return httpx.Response(failure, json={"error": {"message": "high demand"}})
        return answer("Yedek model yanıtı.")
    gemini(monkeypatch, handler)
    response = TestClient(main.app).post("/assistant/chat", json={"purpose": "connection", "question": "Görevin?"})
    assert response.status_code == 200
    assert response.json() == {"text": "Yedek model yanıtı.", "model": assistant.FALLBACK_MODEL, "requested_model": "gemini-3.8-flash"}
    assert [path.rsplit("/", 1)[1] for path in calls] == ["gemini-3.8-flash:generateContent", "gemini-3.5-flash-lite:generateContent"]


def test_invalid_key_is_not_retried_with_another_model(monkeypatch):
    calls = []

    def handler(request):
        calls.append(request.url.path)
        return httpx.Response(403, json={"error": "private-key"})
    gemini(monkeypatch, handler)
    response = TestClient(main.app).post("/assistant/chat", json={"purpose": "connection", "question": "Görevin?"})
    assert response.status_code == 502 and "erişimi" in response.json()["detail"]
    assert len(calls) == 1 and "private-key" not in response.text


def test_working_selected_model_is_reported_without_fallback(monkeypatch):
    gemini(monkeypatch, lambda request: answer("Birincil model."))
    response = TestClient(main.app).post("/assistant/chat", json={"purpose": "connection", "question": "Görevin?"})
    assert response.json() == {"text": "Birincil model.", "model": "gemini-3.8-flash"}


def test_pooled_report_counts_control_false_alarms_on_every_service():
    from report_studies import compare_runs
    methods = ("Prometheus",)

    def w(service, start, expected, score):
        return {"service": service, "window_start": start, "expected": expected, "scores": {"Prometheus": score}}
    run = {"id": "r", "service": "payment", "detection_seconds": {},
           "windows": [{"stage": "control", "start": "c"}, {"stage": "fault", "start": "f"}],
           "result": {"windows": [w("payment", "c", "normal", 0.5), w("cart", "c", "normal", 2.0),
                                  w("payment", "f", "anomaly", 3.0), w("cart", "f", None, 2.0)],
                      "time_buckets": []}}
    result = compare_runs([run], methods)
    assert result["methods"]["Prometheus"]["fp"] == 1  # cart alarmed while no fault was active
    assert result["methods"]["Prometheus"]["tp"] == 1
    assert result["planned_labeled_windows"] == 3


def test_traffic_drop_is_an_anomaly_and_not_double_counted_by_the_svm():
    # Live cart run 13 Nov: the fault stopped checkouts (rate ~0.27/s -> ~0.02/s) without errors.
    rates = [0.25, 0.28, 0.27, 0.30, 0.26, 0.29]
    limits = analysis.fit_reference([window("checkout", {"prometheus__request_rate": r}) for r in rates])
    drop = analysis.score_window(window("checkout", {"prometheus__request_rate": 0.02}), limits)
    assert drop["scores"]["Prometheus"] > 1 and drop["evidence"]["Prometheus"]["signal"] == analysis.TRAFFIC_DROP_SIGNAL
    normal = analysis.score_window(window("checkout", {"prometheus__request_rate": 0.24}), limits)
    assert normal["scores"]["Prometheus"] <= 1
    assert analysis.TRAFFIC_DROP_SIGNAL not in analysis.model_signals(window("checkout", {"prometheus__request_rate": 0.2}))


def test_network_delay_is_attributed_to_the_called_service():
    # Live run 14 Nov: 500 ms netem on payment left payment's own server spans unchanged;
    # only checkout's client span to payment grew. That client time belongs to payment.
    stamp = BASE + timedelta(minutes=1, seconds=10)
    nanos = str(int(stamp.timestamp() * 1e9))
    def span(service, span_id, parent, kind, value):
        return {"source": "Jaeger", "service": service, "metric": "span_duration_ms", "value": value,
                "collected_at": stamp.isoformat(), "payload": json.dumps({"trace_id": "t", "span_id": span_id,
                "parent_span_id": parent, "kind": kind, "start_time_unix_nano": nanos})}
    rows = [span("checkout", "c1", "root", "SPAN_KIND_CLIENT", 1010.0), span("payment", "p1", "c1", "SPAN_KIND_SERVER", 2.0)]
    samples, _ = analysis.telemetry_features(rows, (BASE, BASE + timedelta(minutes=1)), (BASE + timedelta(minutes=1), BASE + timedelta(minutes=2)), 60)
    seen = [s for s in samples if s["metric"] == "caller_seen_duration_ms"]
    assert len(seen) == 1 and seen[0]["service"] == "payment" and seen[0]["value"] == 1010.0


def test_vanished_telemetry_of_a_regular_service_is_evidence():
    # Live run 14 Nov (paymentUnreachable): payment stopped emitting spans and logs; only the
    # success counter remained, so log/trace/fused could not score payment at all.
    refs = [window("payment", {"jaeger__span_duration_ms": 1.0, "opensearch__log_event": 1.0}, BASE + timedelta(minutes=i)) for i in range(6)]
    for ref in refs:
        ref["features"]["jaeger__span_duration_ms"]["count"] = 20
        ref["features"]["opensearch__log_event"]["count"] = 8
    presence = analysis.expected_presence(refs)
    assert presence == {("payment", "Jaeger"): 20, ("payment", "OpenSearch"): 8}
    gone = analysis.score_window(window("payment", {"prometheus__payment_success_rate": 0.0}), {}, presence)
    assert gone["scores"]["Jaeger"] == 4.0 and gone["scores"]["OpenSearch"] == 4.0 and gone["scores"]["Fused"] == 4.0
    sparse = analysis.expected_presence([{**r, "features": {"jaeger__span_duration_ms": {"mean": 1, "count": 2}}} for r in refs])
    assert sparse == {}  # irregular services are never flagged for silence

