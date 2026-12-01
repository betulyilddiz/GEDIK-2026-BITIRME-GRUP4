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
