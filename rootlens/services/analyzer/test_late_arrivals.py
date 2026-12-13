"""Reconciliation uses actual late observations without changing event labels."""
import asyncio
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest

import main
import week5
import late_arrivals
from report_studies import build_report
from study import Study, WINDOW, schedule, window_rows

BASE = datetime(2026, 11, 13, 10, tzinfo=timezone.utc)


def span(start, name, error=False):
    return {"source": "Jaeger", "service": "cart", "metric": "span_duration_ms", "value": 120000 if error else 2,
            "payload": {"trace_id": name, "span_id": name, "parent_span_id": "", "kind": 2,
                        "name": "POST /oteldemo.CartService/EmptyCart", "start_time_unix_nano": str(int(start.timestamp()) * 10**9),
                        "attributes": {"grpc.status_code": "9" if error else "0", "http.status_code": 200}}}


def snapshot(start, samples, collected=None, source="ok"):
    return {"collected_at": (collected or start + WINDOW + timedelta(seconds=20)).isoformat(),
            "sources": {"Jaeger": source}, "samples": samples, "issues": [], "sample_limits_reached": []}


@pytest.fixture
def experiment(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "DB_PATH", str(tmp_path / "late.db"))
    main.initialise()
    clock, requests = [BASE], []

    async def collect(start, end, service):
        requests.append((start, end, service))
        return snapshot(start, [span(start, "original-" + start.isoformat())], clock[0])

    study = Study(main.connection, collect, lambda: clock[0], late_collect=collect)
    run = study.start("cart")
    for start, stage in schedule({**run, "reference_start": BASE.isoformat()}):
        clock[0] = start + WINDOW + timedelta(seconds=20)
        with study.connection() as db:
            raw = db.execute("SELECT * FROM study_runs WHERE id=?", (run["id"],)).fetchone()
        study.save_window(raw, start, stage, snapshot(start, [span(start, "original-" + start.isoformat())]))
    clock[0] = BASE + 8 * WINDOW
    study.fault(run["id"])
    with study.connection() as db:
        raw = db.execute("SELECT * FROM study_runs WHERE id=?", (run["id"],)).fetchone()
    for start, stage in schedule(raw):
        if stage == "fault":
            clock[0] = start + WINDOW + timedelta(seconds=20)
            study.save_window(raw, start, stage, snapshot(start, [span(start, "original-" + start.isoformat())]))
    assert study.get(run["id"])["phase"] == "complete"
    return study, clock, requests, run["id"]


def test_late_error_merges_once_persists_and_never_backdates_detection(experiment):
    study, clock, requests, run_id = experiment
    initial = study.export(run_id)
    assert initial["run"]["late_arrivals"]["total_windows"] == 10
    assert initial["run"]["late_arrivals"]["state"] == "pending"
    with pytest.raises(ValueError, match="Geç trace"):
        build_report([initial["run"]])
    fault = datetime.fromisoformat(initial["run"]["fault_start"])
    clock[0] = fault + 9 * WINDOW

    async def late(start, end, service):
        return snapshot(start, [span(start, "original-" + start.isoformat()), span(start, "late-" + start.isoformat(), start >= fault),
                                span(end, "outside", True)], clock[0])
    resumed = Study(study.connection, study.collect, lambda: clock[0], late_collect=late)
    for _ in range(10):
        assert asyncio.run(late_arrivals.reconcile_one(resumed))
    assert not asyncio.run(late_arrivals.reconcile_one(resumed))
    final = resumed.export(run_id)
    assert final["run"]["late_arrivals"]["state"] == "checked"
    assert final["run"]["late_arrivals"]["added_spans"] == 10
    for start, rows in final["samples_by_window"].items():
        assert len(rows) == 2
        assert rows[0] == initial["samples_by_window"][start][0]
        assert rows[1]["collected_at"] == clock[0].isoformat()
        assert json.loads(rows[1]["payload"])["span_id"] != "outside"
    for w in final["run"]["windows"]:
        if w["stage"] == "fault":
            assert w["collection"]["operation_audit"]["error_server_spans"] == 1
    assert final["labels"] == initial["labels"]
    elapsed = (clock[0] - datetime.fromisoformat(initial["run"]["fault_marked_at"])).total_seconds()
    assert final["run"]["detection_seconds"]["Jaeger"] == elapsed
    assert len(final["late_trace_revisions"]) == 11
    assert final["late_trace_revisions"][0]["window_start"] == "initial"
    assert all(j["attempts"] == 1 for j in final["late_trace_checks"])
    build_report([final["run"]])


def test_first_check_remains_pending_until_deadline_and_deduplicates(experiment):
    study, clock, _, run_id = experiment
    clock[0] += timedelta(seconds=5)
    # Prefer the latest fault window to exercise both checks.
    with study.connection() as db:
        latest = db.execute("SELECT max(window_start) FROM study_late_checks").fetchone()[0]
        db.execute("UPDATE study_late_checks SET state='checked' WHERE window_start!=?", (latest,))
    assert asyncio.run(late_arrivals.reconcile_one(study))
    assert study.get(run_id)["late_arrivals"]["state"] == "pending"
    assert not asyncio.run(late_arrivals.reconcile_one(study))
    clock[0] += 6 * WINDOW
    assert asyncio.run(late_arrivals.reconcile_one(study))
    final = study.export(run_id)
    assert final["run"]["late_arrivals"]["state"] == "checked"
    assert final["run"]["late_arrivals"]["added_spans"] == 0
    assert max(j["attempts"] for j in final["late_trace_checks"]) == 2


def test_source_failure_preserves_rows_and_is_excluded_from_report(experiment):
    study, clock, _, run_id = experiment
    initial = study.export(run_id)
    clock[0] += 10 * WINDOW
    async def failure(*args):
        raise httpx.ReadTimeout("unavailable")
    study.late_collect = failure
    for _ in range(10):
        asyncio.run(late_arrivals.reconcile_one(study))
    final = study.export(run_id)
    assert final["samples_by_window"] == initial["samples_by_window"]
    assert final["run"]["late_arrivals"]["state"] == "partial"
    assert final["run"]["late_arrivals"]["failed_windows"] == 10
    with pytest.raises(ValueError, match="Geç trace"):
        build_report([final["run"]])


def test_late_reads_wait_for_fault_restoration(experiment):
    study, clock, requests, run_id = experiment
    clock[0] += 10 * WINDOW
    with study.connection() as db:
        db.execute("INSERT INTO study_controls VALUES(?, 'cartFailure','off','100%','applied','')", (run_id,))
    assert not asyncio.run(late_arrivals.reconcile_one(study))
    assert not requests
    with study.connection() as db:
        db.execute("UPDATE study_controls SET state='restored'")
    assert asyncio.run(late_arrivals.reconcile_one(study))
    assert len(requests) == 1


def test_trace_only_queries_operation_without_polling_other_sources(monkeypatch):
    called = []
    def response(request):
        called.append(request)
        if request.url.path.endswith('/services'):
            return httpx.Response(200, json={"services": ["cart"]})
        assert request.url.params["query.operationName"] == "POST /oteldemo.CartService/EmptyCart"
        return httpx.Response(200, json={"result": {"resourceSpans": []}})
    client = httpx.AsyncClient
    monkeypatch.setattr(week5.httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(response), **kw))
    cfg = {"prometheus_url": "http://metrics", "logs_url": "http://logs", "jaeger_url": "http://traces"}
    result = asyncio.run(week5.fetch_snapshot(cfg, window=(BASE, BASE + WINDOW), trace_service="cart", trace_only=True,
                                             trace_operation="POST /oteldemo.CartService/EmptyCart"))
    assert len(called) == 2
    assert all(request.url.host == "traces" for request in called)
    assert result["sources"]["Jaeger"] == "empty"


def test_dotnet_grpc_error_is_preserved_despite_http_200():
    rows = window_rows(snapshot(BASE, [span(BASE, "failure", True)]), BASE)
    audit = late_arrivals.operation_audit(rows, "cart")
    assert audit["error_server_spans"] == 1
    assert json.loads(rows[0]["payload"])["attributes"]["grpc.status_code"] == 9


def test_targeted_cart_read_is_added_without_replacing_general_read(monkeypatch):
    calls = []
    async def fetch(cfg, **kwargs):
        calls.append(kwargs)
        return {"samples": [{"id": len(calls)}], "sources": {"Jaeger": "ok"}, "sample_limits_reached": []}
    monkeypatch.setattr(main, "fetch_snapshot", fetch)
    monkeypatch.setattr(main, "settings", lambda: {})
    result = asyncio.run(main.collect_late_traces(BASE, BASE + WINDOW, "cart"))
    assert len(result["samples"]) == 2
    assert calls[0]["trace_service"] == calls[1]["trace_service"] == "cart"
    assert "trace_operation" not in calls[0]
    assert calls[1]["trace_operation"] == "POST /oteldemo.CartService/EmptyCart"


def test_late_union_preserves_metrics_and_logs(experiment):
    study, clock, _, run_id = experiment
    initial = study.export(run_id)
    start = next(iter(initial["samples_by_window"]))
    # Existing archived non-trace observations must survive a trace-only reread.
    extras = [{"source": source, "service": "cart", "metric": metric, "value": 1,
               "collected_at": BASE.isoformat(), "payload": "{}"}
              for source, metric in (("Prometheus", "request_rate"), ("OpenSearch", "log_count"))]
    with study.connection() as db:
        archive = json.loads(db.execute("SELECT snapshot FROM study_windows WHERE run_id=? AND window_start=?", (run_id, start)).fetchone()[0])
        archive["rows"].extend(extras)
        db.execute("UPDATE study_windows SET snapshot=? WHERE run_id=? AND window_start=?", (json.dumps(archive), run_id, start))
    clock[0] += 10 * WINDOW
    async def late(lower, upper, service):
        return snapshot(lower, [span(lower, "additional")], clock[0])
    study.late_collect = late
    assert asyncio.run(late_arrivals.reconcile_one(study))
    rows = study.export(run_id)["samples_by_window"][start]
    assert all(extra in rows for extra in extras)
    assert len(rows) == 4


def test_partial_query_preserves_valid_late_spans_but_blocks_success_report(experiment):
    study, clock, _, run_id = experiment
    clock[0] += 10 * WINDOW
    async def partially_available(start, end, service):
        value = snapshot(start, [span(start, "available-late", True)], clock[0], source="partial")
        value["trace_query_statuses"] = {"general":"ok", "operation":"error"}
        return value
    study.late_collect = partially_available
    assert asyncio.run(late_arrivals.reconcile_one(study))
    final = study.export(run_id)
    assert final["run"]["late_arrivals"]["added_spans"] == 1
    assert final["run"]["late_arrivals"]["failed_windows"] == 1
    assert "operation: error" in final["late_trace_checks"][0]["error"]
    with pytest.raises(ValueError):
        build_report([final["run"]])
