import asyncio
import json
import sqlite3

from logbrowser import clean_document, level_of, run_logs


def test_clean_document_keeps_text_and_safe_fields_only():
    document = {"@timestamp": "2026-11-30T10:00:05Z", "severity": {"text": "warn", "number": 13}, "body": "x" * 500,
                "attributes": {"transactionId": "t-1", "cardType": "visa", "lastFourDigits": "4242", "amount": {"units": 5}},
                "resource": {"host.name": "private-host"}}
    kept = clean_document(document)
    assert kept["body"] == "x" * 300
    assert kept["attributes"] == {"transactionId": "t-1", "cardType": "visa"}
    assert "resource" not in kept and "4242" not in json.dumps(kept)


def test_level_of_uses_the_same_thresholds_as_the_analysis():
    assert level_of({"severity": {"text": "warn", "number": 13}}) == ("warn", "warn")
    assert level_of({"severityNumber": 17, "severityText": "ERROR"})[0] == "error"
    assert level_of({"severityText": "INFO"})[0] == "info"
    assert level_of({})[0] == "info"


def _db(rows_by_window):
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE study_windows (run_id TEXT, window_start TEXT, snapshot TEXT)")
    for start, rows in rows_by_window.items():
        db.execute("INSERT INTO study_windows VALUES ('r', ?, ?)", (start, json.dumps({"rows": rows})))
    return lambda: db


def _row(stamp, text, body, service="payment"):
    document = {"@timestamp": stamp, "severityText": text, "body": body}
    return {"source": "OpenSearch", "service": service,
            "payload": json.dumps({"index": "otel-logs", "id": stamp + body, "document": document})}


def test_run_logs_splits_healthy_and_fault_minutes_from_stored_text():
    connection = _db({
        "2026-11-30T10:00:00+00:00": [_row("2026-11-30T10:00:05Z", "INFO", "Charge request received.")],
        "2026-11-30T10:01:00+00:00": [_row("2026-11-30T10:01:07Z", "WARN", "Charge failed"),
                                      _row("2026-11-30T10:01:09Z", "INFO", "Charge request received."),
                                      _row("2026-11-30T10:01:10Z", "INFO", "other service", service="cart")],
    })
    run = {"id": "r", "window_seconds": 60, "windows": [
        {"start": "2026-11-30T10:00:00+00:00", "stage": "reference"}, {"start": "2026-11-30T10:01:00+00:00", "stage": "fault"}]}
    result = asyncio.run(run_logs(run, connection, {}, service="payment"))
    assert result["source"] == "stored" and result["total"] == 3
    assert result["summary"]["healthy"] == {"minutes": 1, "total": 1, "error": 0, "warn": 0, "info": 1}
    assert result["summary"]["fault"]["warn"] == 1 and result["summary"]["fault"]["total"] == 2
    only_problems = asyncio.run(run_logs(run, connection, {}, service="payment", problems=True))
    assert [item["body"] for item in only_problems["items"]] == ["Charge failed"]
    fault_only = asyncio.run(run_logs(run, connection, {}, service="payment", group="fault"))
    assert {item["group"] for item in fault_only["items"]} == {"fault"}


def test_old_experiments_without_text_still_give_counts_per_service():
    def bare(stamp, text, service):
        return {"source": "OpenSearch", "service": service,
                "payload": json.dumps({"id": stamp + service, "document": {"@timestamp": stamp, "severityText": text}})}
    connection = _db({
        "2026-11-30T10:00:00+00:00": [bare("2026-11-30T10:00:05Z", "INFO", "payment"), bare("2026-11-30T10:00:06Z", "INFO", "cart")],
        "2026-11-30T10:01:00+00:00": [bare("2026-11-30T10:01:05Z", "WARN", "payment"), bare("2026-11-30T10:01:06Z", "INFO", "payment")],
    })
    run = {"id": "r", "window_seconds": 60, "windows": [
        {"start": "2026-11-30T10:00:00+00:00", "stage": "reference"}, {"start": "2026-11-30T10:01:00+00:00", "stage": "fault"}]}
    result = asyncio.run(run_logs(run, connection, {}, service="", limit=1))
    assert result["available"] and result["has_text"] is False
    assert result["by_service"]["payment"] == {"healthy": {"total": 1, "error": 0, "warn": 0}, "fault": {"total": 2, "error": 0, "warn": 1}}
    assert result["by_service"]["cart"]["fault"]["total"] == 0
    assert result["items"][0]["body"] == ""


def test_histogram_step_gives_a_readable_number_of_bars():
    from logbrowser import bucket_seconds
    assert bucket_seconds(15 * 60) == 60
    assert bucket_seconds(24 * 3600) == 1800
    assert bucket_seconds(31 * 86400) == 86400


def test_search_builds_level_service_and_text_filters(monkeypatch):
    from datetime import datetime, timedelta, timezone
    import logbrowser
    sent = {}

    async def fake_post(cfg, query):
        sent.update(query)
        return {"hits": {"total": {"value": 1}, "hits": [{"_id": "a", "_index": "otel-logs", "_source": {
            "@timestamp": "2026-11-30T10:00:05Z", "severity": {"text": "warn", "number": 13}, "body": "Charge failed",
            "resource": {"service.name": "payment"}, "attributes": {"transactionId": "t-1"}, "traceId": "abc"}}]},
                "aggregations": {"over_time": {"buckets": [{"key_as_string": "2026-11-30T10:00:00.000Z", "doc_count": 1, "problems": {"doc_count": 1}}]}}}

    monkeypatch.setattr(logbrowser, "_post", fake_post)
    end = datetime(2026, 11, 30, 10, 15, tzinfo=timezone.utc)
    result = asyncio.run(logbrowser.search_logs({}, start=end - timedelta(minutes=15), end=end, service="payment",
                                                level="problems", text="failed", limit=50))
    assert result["total"] == 1 and result["items"][0]["level"] == "warn" and result["items"][0]["trace_id"] == "abc"
    assert result["histogram"] == [{"t": "2026-11-30T10:00:00.000Z", "total": 1, "problems": 1}]
    filters = sent["query"]["bool"]["filter"]
    assert len(filters) == 4 and any("simple_query_string" in f for f in filters) and sent["size"] == 50


def test_run_samples_splits_traces_and_metrics_by_experiment_period():
    from logbrowser import run_samples
    def span(failed):
        return {"source": "Jaeger", "service": "payment", "metric": "span_duration_ms", "value": 1.5, "unit": "ms",
                "payload": json.dumps({"trace_id": "t", "start_time_unix_nano": "1793000000000000000", "operation": "Charge",
                                       "status": {"code": 2 if failed else None}})}
    connection = _db({
        "2026-11-30T10:00:00+00:00": [span(False), span(False)],
        "2026-11-30T10:01:00+00:00": [span(True), span(False), {"source": "Prometheus", "service": "payment", "metric": "error_rate", "value": 0.2, "unit": "per_second", "payload": "{}"}],
    })
    run = {"id": "r", "windows": [{"start": "2026-11-30T10:00:00+00:00", "stage": "reference"}, {"start": "2026-11-30T10:01:00+00:00", "stage": "fault"}]}
    result = run_samples(run, connection, source="Jaeger", service="payment")
    assert result["summary"]["healthy"]["total"] == 2 and result["summary"]["healthy"]["failed"] == 0
    assert result["summary"]["fault"]["total"] == 2 and result["summary"]["fault"]["failed"] == 1
    assert [item["failed"] for item in run_samples(run, connection, source="Jaeger", group="fault")["items"]] == [True, False]
    metrics = run_samples(run, connection, source="Prometheus", service="payment")
    assert metrics["summary"]["fault"]["total"] == 1 and metrics["items"][0]["metric"] == "error_rate"
    # per service, normal period next to fault period
    # every span of the fixture belongs to trace "t": one request per period, the fault one failed
    assert result["by_service"]["payment"] == {"healthy": {"total": 1, "failed": 0}, "fault": {"total": 1, "failed": 1}}
    assert metrics["metrics"]["payment"]["error_rate"] == {"healthy": None, "fault": 0.2}
