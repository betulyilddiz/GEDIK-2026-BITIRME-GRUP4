import json

import httpx
from fastapi.testclient import TestClient

import assistant
import main
from preview import preset
from test_analysis import example_client


def test_unconfigured_assistant_keeps_api_key_out_of_status(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    client = TestClient(main.app)
    assert client.get("/assistant/status").json() == {
        "configured": False, "provider": "OpenAI", "model": assistant.MODEL,
    }
    assert client.post("/assistant/chat", json={"question": "Ne oldu?"}).status_code == 503


def test_assistant_recalculates_and_sends_only_summarized_measurements(monkeypatch, tmp_path):
    client = example_client(monkeypatch, tmp_path)
    parameters = preset()
    result = client.get("/analysis/run", params=parameters).json()
    selected = result["time_buckets"][2]["window_start"]
    monkeypatch.setenv("OPENAI_API_KEY", "example-key")
    async_client = httpx.AsyncClient

    def provider(request):
        assert str(request.url) == assistant.RESPONSES_URL
        assert request.headers["Authorization"] == "Bearer example-key"
        payload = json.loads(request.content)
        assert payload["model"] == assistant.MODEL
        assert payload["store"] is False
        message = json.loads(payload["input"])
        assert message["question"] == "Neden payment?"
        evidence = message["experiment"]
        assert evidence["method"] == "Fused"
        window = evidence["selected_window"]
        assert window["start"] == selected
        assert window["candidates"][0]["service"] == "payment"
        assert {"caller": "checkout", "callee": "payment", "traces": 3} in window["edges"]
        assert window["services"]
        assert "trace_id" not in payload["input"]
        assert "payload" not in payload["input"]
        return httpx.Response(200, json={"output": [
            {"type": "reasoning"},
            {"type": "message", "role": "assistant", "content": [
                {"type": "output_text", "text": "İlk aday ödeme servisi."},
            ]},
        ]})

    monkeypatch.setattr(assistant.httpx, "AsyncClient", lambda **kwargs: async_client(
        transport=httpx.MockTransport(provider), **kwargs,
    ))
    assert client.get("/assistant/status").json()["configured"] is True
    response = client.post("/assistant/chat", json={
        "question": " Neden payment? ",
        "method": "Fused",
        "analysis": parameters,
        "window_start": selected,
    })
    assert response.status_code == 200
    assert response.json() == {"model": assistant.MODEL, "text": "İlk aday ödeme servisi."}


def test_gemini_receives_server_study_evidence_and_hides_secrets(monkeypatch, tmp_path):
    client = example_client(monkeypatch, tmp_path)
    monkeypatch.setenv("GEMINI_API_KEY", "private-gemini-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.1-pro-preview")
    result = client.get("/analysis/run", params=preset()).json()
    run_id = "a" * 32
    class SavedStudy:
        def get(self, identifier):
            assert identifier == run_id
            return {"result": result, "phase": "complete", "windows": [{"collection": {"counts": {}}}]}
    monkeypatch.setattr(main, "study", SavedStudy())
    async_client = httpx.AsyncClient
    def provider(request):
        assert request.headers["x-goog-api-key"] == "private-gemini-key"
        assert request.url.path.endswith("/gemini-3.1-pro-preview:generateContent")
        assert "key=" not in str(request.url)
        payload = json.loads(request.content)
        data = json.loads(payload["contents"][0]["parts"][0]["text"])
        assert data["experiment"]["phase"] == "complete"
        assert data["experiment"]["measurements"]["selected_window"]
        assert "payload" not in json.dumps(data)
        return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {"parts": [
            {"thought": True, "text": "Internal thought"}, {"text": "Ölçümlere göre ilk aday ödeme servisi."}
        ]}}]})
    monkeypatch.setattr(assistant.httpx, "AsyncClient", lambda **kw: async_client(transport=httpx.MockTransport(provider), **kw))
    status = client.get("/assistant/status").json()
    assert status["provider"] == "Gemini" and "private" not in json.dumps(status)
    answer = client.post("/assistant/chat", json={"question": "Ne oldu?", "study_id": run_id})
    assert answer.status_code == 200
    assert answer.json()["text"] == "Ölçümlere göre ilk aday ödeme servisi."


def test_gemini_quota_error_is_actionable(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "private-key")
    async_client = httpx.AsyncClient
    monkeypatch.setattr(assistant.httpx, "AsyncClient", lambda **kw: async_client(
        transport=httpx.MockTransport(lambda request: httpx.Response(429, json={})), **kw))
    response = TestClient(main.app).post("/assistant/chat", json={"question": "Nedir?"})
    assert response.status_code == 502
    assert "kotası" in response.json()["detail"]


def test_study_not_found_does_not_send_any_provider_request(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "key")
    class EmptyStudy:
        def get(self, identifier): return None
    monkeypatch.setattr(main, "study", EmptyStudy())
    response = TestClient(main.app).post("/assistant/chat", json={"question": "Ne oldu?", "study_id": "a" * 32})
    assert response.status_code == 404


import pytest


@pytest.mark.parametrize("status, fragment", [(401, "anahtarı"), (403, "erişimi"), (404, "modeli"), (429, "kotası"), (500, "yanıt")])
def test_gemini_http_failures_are_explained_without_exposing_secrets(monkeypatch, status, fragment):
    monkeypatch.setenv("GEMINI_API_KEY", "secret-gemini-key")
    factory = httpx.AsyncClient
    monkeypatch.setattr(assistant.httpx, "AsyncClient", lambda **kw: factory(
        transport=httpx.MockTransport(lambda request: httpx.Response(status, json={"error": "secret-gemini-key"})), **kw))
    response = TestClient(main.app).post("/assistant/chat", json={"question": "Ne oldu?"})
    assert response.status_code == 502
    assert fragment in response.json()["detail"]
    assert "secret-gemini-key" not in response.text


@pytest.mark.parametrize("kind", ["timeout", "empty", "truncated"])
def test_gemini_incomplete_responses_are_not_displayed_as_success(monkeypatch, kind):
    monkeypatch.setenv("GEMINI_API_KEY", "key")
    factory = httpx.AsyncClient
    def provider(request):
        if kind == "timeout": raise httpx.ReadTimeout("timeout", request=request)
        return httpx.Response(200, json={"candidates": [] if kind == "empty" else [{"finishReason": "MAX_TOKENS", "content": {"parts": [{"text": "unfinished"}]}}]})
    monkeypatch.setattr(assistant.httpx, "AsyncClient", lambda **kw: factory(transport=httpx.MockTransport(provider), **kw))
    response = TestClient(main.app).post("/assistant/chat", json={"question": "Ne oldu?"})
    assert response.status_code == (504 if kind == "timeout" else 502)


def test_connection_check_is_small_and_does_not_read_experiment(monkeypatch):
    monkeypatch.setenv('GEMINI_API_KEY', 'private-key')
    monkeypatch.setenv('GEMINI_MODEL', 'gemini-3.8-flash')
    class UnusedStudy:
        def get(self, run_id): raise AssertionError('Connection check must not load study data')
    monkeypatch.setattr(main, 'study', UnusedStudy())
    factory = httpx.AsyncClient
    def provider(request):
        payload = json.loads(request.content)
        content = json.loads(payload['contents'][0]['parts'][0]['text'])
        assert content['experiment'] is None and content['history'] == []
        assert payload['generationConfig'] == {'maxOutputTokens': 2048, 'thinkingConfig': {'thinkingLevel': 'low'}}
        assert len(payload['systemInstruction']['parts'][0]['text']) < 300
        return httpx.Response(200, json={'candidates': [{'finishReason': 'STOP', 'content': {'parts': [{'text': 'Ölçülen sonuçları açıklarım.'}]}}]})
    monkeypatch.setattr(assistant.httpx, 'AsyncClient', lambda **kw: factory(transport=httpx.MockTransport(provider), **kw))
    response = TestClient(main.app).post('/assistant/chat', json={'purpose': 'connection', 'question': 'Görevin?', 'study_id': 'a'*32})
    assert response.status_code == 200
    assert response.json()['text'] == 'Ölçülen sonuçları açıklarım.'


def test_total_ai_deadline_cancels_a_stalled_provider(monkeypatch):
    import asyncio
    import time
    monkeypatch.setenv('GEMINI_API_KEY', 'private-key')
    monkeypatch.setenv('GEMINI_MODEL', 'gemini-3.8-flash')
    monkeypatch.setattr(assistant, 'ANSWER_DEADLINE_SECONDS', .03)
    cancelled = []
    factory = httpx.AsyncClient
    async def provider(request):
        try:
            await asyncio.sleep(10)
        finally:
            cancelled.append(True)
    monkeypatch.setattr(assistant.httpx, 'AsyncClient', lambda **kw: factory(transport=httpx.MockTransport(provider), **kw))
    started = time.monotonic()
    response = TestClient(main.app).post('/assistant/chat', json={'purpose': 'connection', 'question': 'Görevin?'})
    assert response.status_code == 504
    assert time.monotonic() - started < 1
    assert cancelled == [True]
    assert 'private-key' not in response.text


def test_explicit_fast_model_does_not_override_anomaly_evidence(monkeypatch, tmp_path):
    client = example_client(monkeypatch, tmp_path)
    monkeypatch.setenv('GEMINI_API_KEY', 'private-key')
    monkeypatch.setenv('GEMINI_MODEL', 'gemini-3.8-flash')
    factory = httpx.AsyncClient
    def provider(request):
        assert request.url.path.endswith('/gemini-3.5-flash-lite:generateContent')
        payload = json.loads(request.content)
        assert payload['generationConfig']['thinkingConfig'] == {'thinkingLevel': 'minimal'}
        assert payload['generationConfig']['maxOutputTokens'] == 4096
        data = json.loads(payload['contents'][0]['parts'][0]['text'])
        assert data['experiment']['selected_window']['candidates']
        return httpx.Response(200, json={'candidates': [{'finishReason': 'STOP', 'content': {'parts': [{'text': 'Ölçüm kanıtı korunuyor.'}]}}]})
    monkeypatch.setattr(assistant.httpx, 'AsyncClient', lambda **kw: factory(transport=httpx.MockTransport(provider), **kw))
    params = preset()
    result = client.get('/analysis/run', params=params).json()
    response = client.post('/assistant/chat', json={'question': 'Ne oldu?', 'model': 'gemini-3.5-flash-lite', 'method': 'Fused', 'analysis': params, 'window_start': result['time_buckets'][2]['window_start']})
    assert response.status_code == 200
    assert response.json()['model'] == 'gemini-3.5-flash-lite'
    assert client.get('/analysis/run', params=params).json() == result
