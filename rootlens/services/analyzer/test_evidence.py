import json
from datetime import datetime, timezone

import pytest

from analysis import log_is_error, telemetry_features
from evidence import safe_span_metadata, operation_audit, span_is_error
from study import window_rows


@pytest.mark.parametrize("severity, error, warning", [
    ({"number": 9, "text": "Information"}, False, False),
    ({"number": 13, "text": "Warning"}, False, True),
    ({"number": 17, "text": "Error"}, True, True),
    ({"text": "ERROR"}, True, True),
])
def test_real_opensearch_nested_severity(severity, error, warning):
    assert log_is_error({"severity": severity}) is error
    assert log_is_error({"severity": severity}, include_warning=True) is warning


def test_cart_rpc_failure_survives_archive_without_private_content():
    start = datetime(2026, 11, 13, 10, 50, tzinfo=timezone.utc)
    payload = {"trace_id": "t", "span_id": "s", "parent_span_id": "p",
               "start_time_unix_nano": str(int(start.timestamp()) * 10**9),
               "name": "oteldemo.CartService/EmptyCart", "kind": 2, "status": {},
               "attributes": {"rpc.grpc.status_code": 9, "user.id": "private-user", "db.statement": "private-query"}}
    snapshot = {"collected_at": start.isoformat(), "samples": [
        {"source": "Jaeger", "service": "cart", "metric": "span_duration_ms", "value": 100,
         "unit": "ms", "payload": payload}]}
    rows = window_rows(snapshot, start)
    assert "private" not in json.dumps(rows)
    assert "EmptyCart" in rows[0]["payload"]
    audit = operation_audit(rows + rows, "cart")
    assert audit["observed_server_spans"] == audit["error_server_spans"] == 1
    samples, _ = telemetry_features(rows, (start, start), (start, start.replace(minute=51)), 60)
    assert next(s for s in samples if s["metric"] == "span_error")["value"] == 1


def test_operation_coverage_does_not_invent_calls_or_count_client_spans():
    def row(operation, kind):
        return {"source": "Jaeger", "service": "cart", "payload": json.dumps({
            "trace_id": operation, "span_id": str(kind), "operation": operation, "kind": kind})}
    audit = operation_audit([row("GetCart", 2), row("EmptyCart", 3)], "cart")
    assert audit["observed_server_spans"] == 0
    assert audit["state"] == "not_observed"
    assert safe_span_metadata({"name": "private arbitrary route", "attributes": {"user.id": "secret"}}) == {}


@pytest.mark.parametrize("code", ["nonsense", -1, 99, False, None])
def test_invalid_rpc_status_does_not_invent_a_failure(code):
    assert not span_is_error({"attributes": {"rpc.grpc.status_code": code}})


def test_other_status_evidence_is_checked_after_successful_rpc_attribute():
    assert span_is_error({"attributes": {"rpc.grpc.status_code": 0, "http.response.status_code": 503}})
    assert not span_is_error({"status": "malformed", "attributes": []})
    assert safe_span_metadata({"attributes": []}) == {}
    audit = operation_audit([{"source": "Jaeger", "service": "cart", "payload": raw} for raw in ("bad json", "[]", "null")], "cart")
    assert audit["observed_server_spans"] == 0


@pytest.mark.parametrize("service, operation", [("cart", "EmptyCart"), ("payment", "Charge"), ("ad", "GetAds"), ("shipping", "GetQuote")])
def test_all_four_scenarios_archive_operation_and_error_evidence(service, operation):
    start = datetime(2026, 11, 13, 10, 50, tzinfo=timezone.utc)
    span = {"trace_id": "trace", "span_id": "span", "start_time_unix_nano": str(int(start.timestamp())*10**9),
            "name": "oteldemo.Service/"+operation, "kind": "SPAN_KIND_SERVER", "status": {"code": 2, "message": "private exception"},
            "attributes": {"rpc.method": operation, "user.id": "private-user"}}
    snapshot = {"collected_at": start.isoformat(), "samples": [
        {"source": "Jaeger", "service": "opentelemetry-demo/"+service, "metric": "span_duration_ms", "value": 100, "payload": span},
        {"source": "OpenSearch", "service": service, "metric": "log_event", "value": 1,
         "payload": {"document": {"@timestamp": start.isoformat(), "severity": {"number": 17, "text": "Error"}, "body": "Charge request failed."}}}]}
    rows = window_rows(snapshot, start)
    # Span details stay private; the log text is kept so people can read it.
    assert len(rows)==2 and "private" not in json.dumps(rows)
    assert "Charge request failed." in json.dumps(rows)
    assert operation_audit(rows, service)["error_server_spans"]==1
    samples, _=telemetry_features(rows, (start,start), (start,start.replace(minute=51)),60)
    assert next(r for r in samples if r["metric"]=="log_error")["value"]==1
    assert next(r for r in samples if r["metric"]=="span_error")["value"]==1
