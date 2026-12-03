import asyncio
import json

import httpx

import telemetry

ENVELOPE = {"result": {"resourceSpans": [{
    "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "frontend"}}]},
    "scopeSpans": [{"spans": [
        {"traceId": "a" * 32, "spanId": "1", "name": "GET /cart", "startTimeUnixNano": "1000000000", "endTimeUnixNano": "1010000000", "status": {}},
        {"traceId": "a" * 32, "spanId": "2", "parentSpanId": "1", "name": "AddItem", "startTimeUnixNano": "1002000000", "endTimeUnixNano": "1008000000", "status": {"code": 2, "message": "boom"}},
    ]}],
}]}}
CFG = {"jaeger_url": "http://jaeger.test/jaeger/ui"}


def run(handler):
    transport = httpx.MockTransport(handler)
    original = httpx.AsyncClient
    telemetry.httpx.AsyncClient = lambda **kw: original(transport=transport, **{k: v for k, v in kw.items() if k != "trust_env"})
    try:
        return asyncio.run(telemetry.trace_by_id(CFG, "a" * 32))
    finally:
        telemetry.httpx.AsyncClient = original


def test_trace_found_has_parent_child_steps_and_failing_span():
    trace = run(lambda request: httpx.Response(200, text=json.dumps(ENVELOPE)))
    assert trace["span_count"] == 2 and trace["failed"] is True
    assert [s["depth"] for s in trace["spans"]] == [0, 1]
    assert trace["failing_span"] == "2"


def test_trace_gone_from_jaeger_is_reported_not_invented():
    assert run(lambda request: httpx.Response(404, json={"errors": [{"code": 404, "msg": "trace not found"}]})) is None


def test_experiment_keeps_traces_after_jaeger_forgets_them(tmp_path):
    import json as _json
    import sqlite3

    import study as study_module

    path = tmp_path / "t.db"

    def connection():
        db = sqlite3.connect(path)
        db.row_factory = sqlite3.Row
        return db

    with connection() as db:
        study_module.create_study_tables(db)
    served = {"f" * 32: {"trace_id": "f" * 32, "span_count": 2, "spans": []}}

    async def fetch(trace_id):
        return served.get(trace_id)  # None = Jaeger has nothing: nothing may be stored

    s = study_module.Study(connection, None, fetch_trace=fetch)
    rows = [{"source": "Jaeger", "payload": _json.dumps({"trace_id": "f" * 32, "status": {"code": 2}})},
            {"source": "Jaeger", "payload": _json.dumps({"trace_id": "e" * 32, "status": {"code": 0}})},
            {"source": "OpenSearch", "payload": _json.dumps({})}]
    asyncio.run(s.store_traces("run1", rows))
    assert s.saved_trace("f" * 32)["span_count"] == 2
    assert s.saved_trace("e" * 32) is None  # Jaeger had no copy: not invented


def test_old_trace_still_shows_the_steps_recorded_during_the_experiment(tmp_path):
    import json as _json
    import sqlite3

    import study as study_module

    path = tmp_path / "p.db"

    def connection():
        db = sqlite3.connect(path)
        db.row_factory = sqlite3.Row
        return db

    with connection() as db:
        study_module.create_study_tables(db)
        payload = {"trace_id": "c" * 32, "span_id": "s1", "parent_span_id": None, "start_time_unix_nano": 5, "operation": "charge", "status": {"code": 2}}
        snapshot = {"rows": [{"source": "Jaeger", "service": "payment", "name": "span_duration_ms", "value": 1.5, "payload": _json.dumps(payload)},
                             {"source": "Jaeger", "service": "payment", "name": "x", "value": 9, "payload": _json.dumps({**payload, "trace_id": "d" * 32})}]}
        db.execute("INSERT INTO study_windows VALUES (?, ?, ?)", ("run1", "2026-01-01T00:00:00+00:00", _json.dumps(snapshot)))
    s = study_module.Study(connection, None)
    steps = s.partial_trace("c" * 32)
    assert len(steps) == 1 and steps[0]["failed"] is True and steps[0]["service"] == "payment" and steps[0]["duration_ms"] == 1.5
    assert s.partial_trace("e" * 32) is None
