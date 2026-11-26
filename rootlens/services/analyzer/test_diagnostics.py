import asyncio
from datetime import timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

import diagnostics
import main
from report_studies import build_report, group_conditions
from study import Study


def test_checks_target_coverage_and_flags_without_writing(monkeypatch):
    async def snapshot(cfg, **options):
        assert options["window"][1] - options["window"][0] == timedelta(minutes=1)
        return {"sources": dict.fromkeys(("Prometheus", "OpenSearch", "Jaeger"), "ok"),
                "samples": [{"source": source, "service": "opentelemetry-demo/payment"} for source in ("Prometheus", "OpenSearch", "Jaeger")],
                "issues": [], "sample_limits_reached": []}
    monkeypatch.setattr(diagnostics, "fetch_snapshot", snapshot)
    factory = httpx.AsyncClient
    def response(request):
        assert request.method == "GET"
        return httpx.Response(200, json={"flags": {
            "paymentFailure": {"defaultVariant": "50%", "variants": {"50%": .5}, "state": "ENABLED"},
            "cartFailure": {"defaultVariant": "off", "variants": {"off": 0}, "state": "ENABLED"},
        }})
    monkeypatch.setattr(diagnostics.httpx, "AsyncClient", lambda **kw: factory(transport=httpx.MockTransport(response), **kw))
    result = asyncio.run(diagnostics.check_system({}, "http://flags/feature"))
    assert result["targets"]["payment"]["all_sources_observed"] is True
    # Traces were queried for the payment workflow only; other targets are not judged from it.
    assert set(result["targets"]) == {"payment"}
    assert result["features"]["active_flags"] == [{"flag": "paymentFailure", "variant": "50%"}]


def test_diagnostic_failure_never_becomes_ready(monkeypatch):
    async def snapshot(*args, **kwargs):
        raise TimeoutError()
    monkeypatch.setattr(diagnostics, "fetch_snapshot", snapshot)
    factory = httpx.AsyncClient
    monkeypatch.setattr(diagnostics.httpx, "AsyncClient", lambda **kw: factory(transport=httpx.MockTransport(lambda r: httpx.Response(503)), **kw))
    result = asyncio.run(diagnostics.check_system({}, "http://flags"))
    assert not result["features"]["reachable"]
    assert all(not target["all_sources_observed"] for target in result["targets"].values())


@pytest.mark.parametrize("variant", ["25%", "50%", "100%"])
@pytest.mark.parametrize("service", ["payment", "cart"])
def test_study_configuration_is_saved_and_validated(monkeypatch, tmp_path, service, variant):
    monkeypatch.setattr(main, "DB_PATH", str(tmp_path / "configuration.db"))
    main.initialise()
    experiment = Study(main.connection, None)
    monkeypatch.setattr(main, "study", experiment)
    client = TestClient(main.app)
    response = client.post("/study/runs", json={"service": service, "fault_variant": variant, "load_profile": "high", "operator_note": "20 users"})
    assert response.status_code == 201
    run = response.json()
    assert run["configuration"] == {"fault_variant": variant, "load_profile": "high", "operator_note": "20 users"}
    assert client.post("/study/runs", json={"service": service, "fault_variant": "90%"}).status_code == 422
    assert client.post("/study/runs", json={"service": service, "operator_note": "x" * 301}).status_code == 422
    client.post(f"/study/runs/{run['id']}/stop")
    exported = client.get(f"/study/runs/{run['id']}/export")
    assert exported.status_code == 200
    assert exported.json()["run"]["phase"] == "cancelled"
    assert client.get("/study/report").status_code == 422


def test_old_database_migration_preserves_experiments(monkeypatch, tmp_path):
    import sqlite3
    path = str(tmp_path / "old.db")
    with sqlite3.connect(path) as db:
        db.execute("CREATE TABLE study_runs (id TEXT PRIMARY KEY, service TEXT NOT NULL, started_at TEXT NOT NULL, reference_start TEXT NOT NULL, phase TEXT NOT NULL, fault_marked_at TEXT, fault_start TEXT, completed_at TEXT, result TEXT, detection TEXT NOT NULL DEFAULT '{}')")
        db.execute("INSERT INTO study_runs (id, service, started_at, reference_start, phase) VALUES ('old', 'payment', '2026-11-01T10:00:00+00:00', '2026-11-01T10:00:00+00:00', 'cancelled')")
    monkeypatch.setattr(main, "DB_PATH", path)
    main.initialise()
    main.initialise()
    run = Study(main.connection, None).get("old")
    assert run["configuration"]["fault_variant"] == "100%"
    assert run["phase"] == "cancelled"


def test_empty_report_and_condition_stratification():
    with pytest.raises(ValueError, match="en az bir"):
        build_report([])
    groups = group_conditions([
        {"service": "payment", "configuration": {"fault_variant": "25%", "load_profile": "normal"}},
        {"service": "payment", "configuration": {"fault_variant": "50%", "load_profile": "normal"}},
        {"service": "payment", "configuration": {"fault_variant": "50%", "load_profile": "high"}},
    ])
    assert len(groups) == 3


@pytest.mark.parametrize("broken_source", ["Prometheus", "OpenSearch", "Jaeger"])
def test_partial_source_failures_preserve_other_samples(monkeypatch, broken_source):
    from datetime import datetime, timezone
    import week5
    factory = httpx.AsyncClient
    start = datetime(2026, 11, 1, 10, tzinfo=timezone.utc)
    names = {"metrics": "Prometheus", "logs": "OpenSearch", "traces": "Jaeger"}
    concurrent = [0, 0]
    async def response(request):
        concurrent[0] += 1
        concurrent[1] = max(concurrent)
        await asyncio.sleep(.001)
        concurrent[0] -= 1
        if names[request.url.host] == broken_source:
            raise httpx.ReadTimeout("timeout", request=request)
        if request.url.host == "metrics":
            return httpx.Response(200, json={"status": "success", "data": {"result": [{"metric": {"service_name": "payment"}, "value": [start.timestamp()+15, "1"]}]}})
        if request.url.host == "logs":
            hit = {"_id": "id", "_index": "logs", "_source": {"@timestamp": start.isoformat(), "service.name": "payment"}}
            return httpx.Response(200, json={"aggregations": {"by_service": {"buckets": {"payment": {"doc_count": 1, "logs": {"hits": {"hits": [hit]}}}}}}})
        if request.url.path.endswith("services"):
            return httpx.Response(200, json={"services": ["checkout"]})
        span = {"startTimeUnixNano": str(int(start.timestamp())*10**9), "endTimeUnixNano": str(int(start.timestamp())*10**9+1000000), "traceId": "trace", "spanId": "span"}
        return httpx.Response(200, json={"result": {"resourceSpans": [{"resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "payment"}}]}, "scopeSpans": [{"spans": [span]}]}]}})
    monkeypatch.setattr(week5.httpx, "AsyncClient", lambda **kw: factory(transport=httpx.MockTransport(response), **kw))
    result = asyncio.run(week5.fetch_snapshot({"prometheus_url": "http://metrics", "logs_url": "http://logs", "jaeger_url": "http://traces/jaeger/ui"}, window=(start, start+timedelta(minutes=1))))
    assert result["sources"][broken_source] == "error"
    assert {row["source"] for row in result["samples"]} == set(names.values()) - {broken_source}
    assert concurrent[1] >= 3


@pytest.mark.parametrize("body", [{"status": "success", "data": None}, {"status": "success", "data": {"result": [{"value": []}]}}])
def test_malformed_metrics_do_not_crash_other_collectors(monkeypatch, body):
    import week5
    factory = httpx.AsyncClient
    def response(request):
        if request.url.host == "metrics": return httpx.Response(200, json=body)
        if request.url.host == "logs": return httpx.Response(200, json={"hits": {"hits": []}})
        return httpx.Response(200, json={"services": []})
    monkeypatch.setattr(week5.httpx, "AsyncClient", lambda **kw: factory(transport=httpx.MockTransport(response), **kw))
    result = asyncio.run(week5.fetch_snapshot({"prometheus_url": "http://metrics", "logs_url": "http://logs", "jaeger_url": "http://traces"}))
    assert result["sources"]["Prometheus"] == "error"
    assert "OpenSearch" in result["sources"] and "Jaeger" in result["sources"]
