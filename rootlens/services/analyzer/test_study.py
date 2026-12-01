import asyncio
import json
from datetime import datetime, timedelta, timezone

import httpx
from fastapi.testclient import TestClient

import main
import week5
from analysis import analyze
from report_studies import build_report, load_studies, write_csv
from study import Study, WINDOW

BASE = datetime(2026, 11, 8, 10, tzinfo=timezone.utc)


def test_study_collects_aligned_windows_and_exports_reproducible_comparison(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "DB_PATH", str(tmp_path / "study.db"))
    main.initialise()
    clock = [BASE]
    fault_start = BASE + 10 * WINDOW
    cfg = {"prometheus_url": "http://metrics", "logs_url": "http://logs", "jaeger_url": "http://traces/jaeger/ui"}
    queried = []

    def source_response(request):
        path = request.url.path
        if path.endswith("/query"):
            sample = datetime.fromisoformat(request.url.params["time"])
            assert sample.second == 59
            query = request.url.params["query"]
            faulty = sample >= fault_start
            if "demo_payment_transactions_total" in query:
                value = 0 if faulty else 2
                return httpx.Response(200, json={"status": "success", "data": {"result": [
                    {"metric": {}, "value": [sample.timestamp(), str(value)]}
                ]}})
            if "_sum" in query:
                assert "rpc_server_duration_milliseconds_sum" in query and "1000 *" in query
                value = 3000 if faulty else 20
            else:
                value = 0 if "5.." in query else 1
            return httpx.Response(200, json={"status": "success", "data": {"result": [
                {"metric": {"service_name": "payment"}, "value": [sample.timestamp(), str(value)]}
            ]}})
        if path.endswith("/_search"):
            body = json.loads(request.content)
            limits = body["query"]["range"]["@timestamp"]
            lower, upper = (datetime.fromisoformat(limits[key]) for key in ("gte", "lt"))
            assert upper - lower == WINDOW
            filters = body["aggs"]["by_service"]["filters"]["filters"]
            assert all(service in filters for service in ("checkout", "cart", "payment"))
            hits = [
                {"_id": lower.isoformat(), "_index": "otel-logs",
                 "_source": {"@timestamp": lower.isoformat(), "resource": {"attributes": {"service": {"name": "payment"}}},
                             "severityText": "WARN" if lower >= fault_start else "INFO", "body": "Charge request received.",
                             "attributes": {"transactionId": "t-1", "lastFourDigits": "4242"}}},
                {"_id": "excluded", "_index": "otel-logs", "_source": {"@timestamp": upper.isoformat(),
                                                                      "service.name": "payment", "severityText": "ERROR"}},
            ]
            return httpx.Response(200, json={"aggregations": {"by_service": {"buckets": {
                "payment": {"doc_count": len(hits), "logs": {"hits": {"hits": hits}}},
            }}}})
        if path.endswith("/services"):
            return httpx.Response(200, json={"services": ["checkout", "cart"]})
        assert request.url.params["query.service_name"] == "checkout"
        lower = datetime.fromisoformat(request.url.params["query.startTimeMin"])
        upper = datetime.fromisoformat(request.url.params["query.startTimeMax"])
        assert upper - lower == WINDOW
        start = int(lower.timestamp()) * 1_000_000_000
        status = 2 if lower >= fault_start else 1
        return httpx.Response(200, json={"result": {"resourceSpans": [{
            "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "payment"}}]},
            "scopeSpans": [{"spans": [{
                "traceId": "trace-" + lower.isoformat(), "spanId": "payment-span", "parentSpanId": "",
                "name": "private operation", "kind": 2,
                "attributes": [{"key": "private", "value": {"stringValue": "secret"}}, {"key": "rpc.method", "value": {"stringValue": "oteldemo.PaymentService/Charge"}}],
                "status": {"code": status, "message": "private status"}, "startTimeUnixNano": str(start),
                "endTimeUnixNano": str(start + (3000 if status == 2 else 20) * 1_000_000),
            }]}],
        }]}})

    async_client = httpx.AsyncClient
    monkeypatch.setattr(week5.httpx, "AsyncClient", lambda **options: async_client(
        transport=httpx.MockTransport(source_response), **options,
    ))

    async def collect(start, end, service):
        queried.append((start, service))
        return await week5.fetch_snapshot(cfg, window=(start, end), trace_service=service)

    def fresh_study():
        return Study(main.connection, collect, lambda: clock[0])

    experiment = fresh_study()
    monkeypatch.setattr(main, "study", experiment)
    client = TestClient(main.app)
    run_id = client.post("/study/runs", json={"service": "payment"}).json()["id"]
    path = "/study/runs/" + run_id
    assert client.post("/study/runs", json={"service": "cart"}).status_code == 409
    assert client.post(path + "/fault").status_code == 409
    assert client.get(path + "/export").status_code == 404
    asyncio.run(experiment.advance())
    assert queried == []

    for window in range(7):
        clock[0] = BASE + (window + 1) * WINDOW + timedelta(seconds=20)
        asyncio.run(experiment.advance())
    assert client.get(path).json()["phase"] == "ready"
    clock[0] = BASE + 8 * WINDOW
    assert client.post(path + "/fault").json()["fault_start"] == fault_start.isoformat()
    assert client.post(path + "/fault").status_code == 409
    for window in range(3):
        clock[0] = fault_start + (window + 1) * WINDOW + timedelta(seconds=20)
        asyncio.run(fresh_study().advance())  # A restarted collector resumes from SQLite.

    run = client.get(path).json()
    assert run["phase"] == "complete"
    report_response = client.get("/study/report")
    assert report_response.status_code == 200
    assert report_response.headers["content-disposition"].endswith('"rootlens-report.json"')
    assert report_response.json()["comparisons"]["all"]["including_one_class_svm"]["runs"] == 1
    assert "payment / 100% / normal" in report_response.json()["conditions"]
    csv_response = client.get("/study/report", params={"format": "csv"})
    assert csv_response.status_code == 200
    assert csv_response.content.startswith(b"\xef\xbb\xbf")
    assert "OneClassSVM" in csv_response.text
    assert run["detection_seconds"]["OneClassSVM"] == 200
    assert len(queried) == 10
    assert run["result"]["evaluation"]["common_windows"] == 4
    assert run["result"]["evaluation"]["methods"]["OneClassSVM"]["top1"] == 1
    assert run["result"]["evaluation"]["methods"]["Prometheus"]["recall"] == 1
    assert run["result"]["evaluation"]["methods"]["OpenSearch"]["recall"] == 1
    last_window = run["result"]["windows"][-1]
    assert last_window["evidence"]["Prometheus"]["direction"] == "below"
    assert last_window["evidence"]["OpenSearch"]["signal"] == "Uyarı veya hata logu oranı"
    assert all(window["collection"]["counts"]["OpenSearch"] == 1 for window in run["windows"])

    response = client.get(path + "/export")
    assert response.headers["content-disposition"] == f'attachment; filename="rootlens-{run_id}.json"'
    export = response.json()
    # Log text and a few safe fields are kept for people; span attributes and card digits are not.
    assert "private" not in response.text
    assert "4242" not in response.text
    assert "Charge request received." in response.text
    assert "t-1" in response.text
    assert "excluded" not in response.text
    rows = [row for batch in export["samples_by_window"].values() for row in batch]
    assert analyze(rows, export["labels"], (BASE, BASE + 6 * WINDOW),
                   (BASE + 6 * WINDOW, fault_start + 3 * WINDOW), 60) == {
        key: value for key, value in export["run"]["result"].items() if key != "timing_ms"}
    archive_path = tmp_path / "rootlens-payment.json"
    archive_path.write_text(response.text, encoding="utf-8")
    report = build_report(load_studies([archive_path, archive_path]))
    comparison = report["comparisons"]["all"]["including_one_class_svm"]
    assert comparison["runs"] == 1
    assert comparison["planned_labeled_windows"] == comparison["common_windows"] == 4
    assert comparison["planned_root_windows"] == comparison["common_root_windows"] == 3
    assert comparison["methods"]["OneClassSVM"]["median_detection_seconds"] == 200
    assert report["runs"][0]["coverage_windows"]["OpenSearch"]["fault"] == 3
    csv_path = tmp_path / "report.csv"
    write_csv(csv_path, report)
    assert "payment,including_one_class_svm,OneClassSVM" in csv_path.read_text(encoding="utf-8-sig")
    next_run = client.post("/study/runs", json={"service": "cart"}).json()
    assert client.post(f"/study/runs/{next_run['id']}/stop").json()["phase"] == "cancelled"
    assert client.get(path).json() == run


def test_missing_sources_leave_unscored_windows_and_no_false_detection(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "DB_PATH", str(tmp_path / "empty.db"))
    main.initialise()
    clock = [BASE]

    async def empty(start, end, service):
        assert service == "cart"
        return {"collected_at": clock[0].isoformat(), "sources": {"OpenSearch": "error"},
                "samples": [], "issues": ["source unavailable"]}

    experiment = Study(main.connection, empty, lambda: clock[0])
    run = experiment.start("cart")
    clock[0] += timedelta(minutes=8)
    for _ in range(7):
        asyncio.run(experiment.advance())
    monkeypatch.setattr(main, "study", experiment)
    response = TestClient(main.app).post(f"/study/runs/{run['id']}/fault")
    assert response.status_code == 422
    assert experiment.get(run["id"])["phase"] == "ready"
    assert experiment.fault(run["id"])  # Replay remains available to test missing-data scoring.
    clock[0] += timedelta(minutes=6)
    for _ in range(3):
        asyncio.run(experiment.advance())
    run = experiment.get(run["id"])
    assert run["phase"] == "complete"
    assert run["windows"][-1]["collection"]["sources"] == {"OpenSearch": "error"}
    assert run["result"]["evaluation"]["common_windows"] == 0
    assert run["result"]["evaluation"]["methods"]["Fused"]["f1"] is None
    assert run["detection_seconds"] == {}
    comparison = build_report([run])["comparisons"]["cart"]["baseline_and_fused"]
    assert comparison["planned_root_windows"] == 3
    assert comparison["common_root_windows"] == 0
    assert comparison["methods"]["Fused"]["detected_runs"] == 0
    assert comparison["methods"]["Fused"]["detection_eligible_runs"] == 0
