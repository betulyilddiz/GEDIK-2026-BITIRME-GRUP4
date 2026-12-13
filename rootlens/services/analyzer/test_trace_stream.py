"""Jaeger v3 is a server-streaming API, not necessarily one JSON document."""
import asyncio
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest

import week5
from evidence import operation_audit
from study import window_rows

BASE = datetime(2026, 11, 13, 10, tzinfo=timezone.utc)


def envelope(span_id):
    return {"result": {"resourceSpans": [{"resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "cart"}}]},
        "scopeSpans": [{"spans": [{"traceId": "trace-" + span_id, "spanId": span_id, "kind": 2,
          "name": "POST /oteldemo.CartService/EmptyCart", "startTimeUnixNano": str(int(BASE.timestamp()) * 10**9),
          "endTimeUnixNano": str(int(BASE.timestamp()) * 10**9 + 2_000_000), "status": {"code": 2}}]}]}]}}


@pytest.mark.parametrize("separator", ["\n", "\r\n", " ", ""])
def test_concatenated_envelopes_keep_every_chunk(monkeypatch, separator):
    def response(request):
        if request.url.path.endswith('/services'):
            return httpx.Response(200, json={"services": ["cart"]})
        return httpx.Response(200, text=separator.join(json.dumps(envelope(str(i))) for i in range(3)))
    client = httpx.AsyncClient
    monkeypatch.setattr(week5.httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(response), **kw))
    cfg = {"prometheus_url":"http://metrics", "logs_url":"http://logs", "jaeger_url":"http://traces"}
    result = asyncio.run(week5.fetch_snapshot(cfg, window=(BASE, BASE + timedelta(minutes=1)), trace_service="cart", trace_only=True))
    assert result['sources']['Jaeger'] == 'ok'
    assert len(result['samples']) == 3
    assert operation_audit(window_rows(result, BASE), 'cart')['error_server_spans'] == 3


@pytest.mark.parametrize("text", ["", " \n", "null", "[]", "{}", '{"result":[]}', '{"error":{"code":13}}', '{"result":{"resourceSpans":null}}'])
def test_invalid_stream_never_becomes_successful_empty_query(text):
    with pytest.raises((ValueError, TypeError)):
        list(week5.trace_resources(text))


def test_truncated_or_failed_tail_keeps_prior_chunk_but_reports_error():
    for tail in ('{', json.dumps({"error":{"code":13}})):
        iterator = week5.trace_resources(json.dumps(envelope('first')) + '\n' + tail)
        first = next(iterator)
        assert first['scopeSpans'][0]['spans'][0]['spanId'] == 'first'
        with pytest.raises(ValueError):
            next(iterator)
