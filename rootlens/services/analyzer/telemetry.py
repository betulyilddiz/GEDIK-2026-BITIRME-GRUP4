"""Live telemetry read-outs for the panel: real services, real dependencies, real metrics, real traces.

Nothing here is invented: a source that does not answer is reported as "no data", never as healthy.
"""

import asyncio
import time
from datetime import datetime, timezone

import httpx

from week5 import trace_resources, _attributes, _span_duration_ms

WINDOW = "5m"
# Only metrics that were verified to exist in this Prometheus are offered.
SERVICE_QUERIES = {
    "request_rate": ('Saniyedeki istek sayısı', 'sum(rate(traces_span_metrics_calls_total{{service_name="{s}",span_kind=~"SPAN_KIND_SERVER|SPAN_KIND_CONSUMER"}}[' + WINDOW + ']))'),
    "error_rate": ('Hatalı istek oranı', '(sum(rate(traces_span_metrics_calls_total{{service_name="{s}",status_code="STATUS_CODE_ERROR",span_kind=~"SPAN_KIND_SERVER|SPAN_KIND_CONSUMER"}}[' + WINDOW + '])) or vector(0))'
                   ' / clamp_min(sum(rate(traces_span_metrics_calls_total{{service_name="{s}",span_kind=~"SPAN_KIND_SERVER|SPAN_KIND_CONSUMER"}}[' + WINDOW + '])), 1e-9)'),
    "latency_ms": ('Ortalama gecikme (ms)', 'sum(rate(traces_span_metrics_duration_milliseconds_sum{{service_name="{s}",span_kind=~"SPAN_KIND_SERVER|SPAN_KIND_CONSUMER"}}[' + WINDOW + ']))'
                   ' / clamp_min(sum(rate(traces_span_metrics_duration_milliseconds_count{{service_name="{s}",span_kind=~"SPAN_KIND_SERVER|SPAN_KIND_CONSUMER"}}[' + WINDOW + '])), 1e-9)'),
    "cpu": ('İşlemci kullanımı', 'container_cpu_utilization_ratio{{container_name="{s}"}}'),
    "memory": ('Bellek (bayt)', 'container_memory_usage_total_bytes{{container_name="{s}"}}'),
}


def _jaeger(cfg):
    return cfg["jaeger_url"].rstrip("/") + "/api"


async def _prom(client, cfg, query, **extra):
    response = await client.get(cfg["prometheus_url"].rstrip("/") + "/api/v1/query", params={"query": query, **extra})
    response.raise_for_status()
    body = response.json()
    if body.get("status") != "success":
        raise ValueError("Prometheus status not success")
    return body["data"]["result"]


async def _prom_range(client, cfg, query, minutes, step):
    end = time.time()
    response = await client.get(cfg["prometheus_url"].rstrip("/") + "/api/v1/query_range",
                                params={"query": query, "start": end - minutes * 60, "end": end, "step": step})
    response.raise_for_status()
    result = response.json()["data"]["result"]
    return [[float(t), float(v)] for t, v in (result[0]["values"] if result else []) if v not in ("NaN", "+Inf", "-Inf")]


def _number(result):
    try:
        value = float(result[0]["value"][1])
        return value if value == value and abs(value) != float("inf") else None
    except (IndexError, KeyError, TypeError, ValueError):
        return None


async def overview(cfg, opensearch_count):
    """Services, dependency edges and per-service request/error rates read live. A missing source is reported, not hidden."""
    sources, services, edges = {}, {}, []
    async with httpx.AsyncClient(timeout=15, trust_env=False) as client:
        async def names():
            response = await client.get(_jaeger(cfg) + "/v3/services")
            response.raise_for_status()
            return response.json().get("services", [])

        async def deps():
            end = int(time.time() * 1000)
            response = await client.get(_jaeger(cfg) + "/dependencies", params={"endTs": end, "lookback": 900000})
            response.raise_for_status()
            return response.json().get("data", [])

        rate_q = 'sum by (service_name) (rate(traces_span_metrics_calls_total{span_kind=~"SPAN_KIND_SERVER|SPAN_KIND_CONSUMER"}[' + WINDOW + ']))'
        err_q = 'sum by (service_name) (rate(traces_span_metrics_calls_total{status_code="STATUS_CODE_ERROR",span_kind=~"SPAN_KIND_SERVER|SPAN_KIND_CONSUMER"}[' + WINDOW + ']))'
        results = await asyncio.gather(names(), deps(), _prom(client, cfg, rate_q), _prom(client, cfg, err_q),
                                       opensearch_count(), return_exceptions=True)
    jaeger_names, dependencies, rates, errors, logs = results
    sources["Jaeger"] = {"ok": not isinstance(jaeger_names, Exception) and not isinstance(dependencies, Exception),
                         "detail": str(jaeger_names if isinstance(jaeger_names, Exception) else dependencies if isinstance(dependencies, Exception) else "")[:120]}
    sources["Prometheus"] = {"ok": not isinstance(rates, Exception), "detail": str(rates)[:120] if isinstance(rates, Exception) else ""}
    sources["OpenSearch"] = {"ok": not isinstance(logs, Exception), "detail": str(logs)[:120] if isinstance(logs, Exception) else ""}
    rate_by = {} if isinstance(rates, Exception) else {x["metric"].get("service_name"): float(x["value"][1]) for x in rates}
    error_by = {} if isinstance(errors, Exception) else {x["metric"].get("service_name"): float(x["value"][1]) for x in errors}
    log_by = {} if isinstance(logs, Exception) else logs
    for name in sorted(set(([] if isinstance(jaeger_names, Exception) else jaeger_names)) | set(rate_by)):
        if name.startswith("jaeger") or name == "unknown_service":
            continue
        rate, error = rate_by.get(name), error_by.get(name, 0.0)
        # "No data" is its own state; a service without any observation is never shown as healthy.
        state = "veri yok" if rate is None else "hata var" if rate > 0 and error / rate > 0.01 else "normal"
        services[name] = {"name": name, "requests_per_second": rate, "errors_per_second": error if rate is not None else None,
                          "error_rate": (error / rate) if rate else None, "logs_15m": log_by.get(name), "state": state}
    if not isinstance(dependencies, Exception):
        edges = [{"from": d["parent"], "to": d["child"], "calls": d.get("callCount", 0)} for d in dependencies
                 if d.get("parent") in services and d.get("child") in services and d.get("parent") != d.get("child")]
    return {"collected_at": datetime.now(timezone.utc).isoformat(), "service_count": len(services),
            "services": list(services.values()), "edges": edges, "sources": sources,
            "edges_are_from_real_traces": sources["Jaeger"]["ok"]}


async def entry_traffic(cfg, service="checkout", minutes=3):
    """Requests per second the service handled in the last minutes (None when Prometheus has no series).

    An order-flow fault (payment, cart, shipping) can only show up if checkout is really processing orders.
    """
    async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
        result = await _prom(client, cfg, f'sum(rate(traces_span_metrics_calls_total{{service_name="{service}"}}[{int(minutes)}m]))')
    return _number(result)


async def operation_rate(cfg, service, span_name, minutes=10):
    """Requests per second one operation of a service handled over the last minutes (server spans), None without a series."""
    async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
        result = await _prom(client, cfg, f'sum(rate(traces_span_metrics_calls_total{{service_name="{service}",span_name="{span_name}",span_kind="SPAN_KIND_SERVER"}}[{int(minutes)}m]))')
    return _number(result)


async def service_metrics(cfg, service, minutes=30):
    """Current value and a short history for each metric that exists, with the exact PromQL used."""
    step = max(15, minutes * 60 // 120)
    out = []
    async with httpx.AsyncClient(timeout=15, trust_env=False) as client:
        for key, (title, template) in SERVICE_QUERIES.items():
            query = template.format(s=service).replace("{{", "{").replace("}}", "}")
            try:
                now = _number(await _prom(client, cfg, query))
                series = await _prom_range(client, cfg, query, minutes, step)
                out.append({"key": key, "title": title, "promql": query, "value": now, "series": series, "available": bool(series) or now is not None})
            except (httpx.HTTPError, ValueError) as error:
                out.append({"key": key, "title": title, "promql": query, "value": None, "series": [], "available": False, "error": str(error)[:120]})
    return {"service": service, "minutes": minutes, "metrics": out}


def _span(resource_service, span):
    attrs = _attributes(span.get("attributes", []))
    status = (span.get("status") or {}).get("code")
    failed = status in (2, "STATUS_CODE_ERROR", "2") or bool(attrs.get("error"))
    return {"span_id": span.get("spanId"), "parent_id": span.get("parentSpanId") or None, "service": resource_service,
            "operation": span.get("name"), "kind": span.get("kind"), "start_ns": int(span.get("startTimeUnixNano", 0)),
            "duration_ms": _span_duration_ms(span), "failed": failed,
            "message": (span.get("status") or {}).get("message") or attrs.get("exception.message") or attrs.get("error.message"),
            "attributes": {k: v for k, v in attrs.items() if isinstance(v, (str, int, float, bool))}}


def _resource_service(resource_spans):
    attrs = _attributes((resource_spans.get("resource") or {}).get("attributes", []))
    return attrs.get("service.name", "unknown")


async def service_traces(cfg, service, minutes=15, limit=20, only_failed=False):
    """Recent traces that touch the service, each with its spans in parent-child order."""
    now = time.time()
    fmt = lambda t: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))
    params = {"query.service_name": service, "query.start_time_min": fmt(now - minutes * 60),
              "query.start_time_max": fmt(now), "query.num_traces": limit * (3 if only_failed else 1)}
    async with httpx.AsyncClient(timeout=25, trust_env=False) as client:
        response = await client.get(_jaeger(cfg) + "/v3/traces", params=params)
        response.raise_for_status()
        text = response.text
    items = _build_traces(text)
    if only_failed:
        items = [t for t in items if t["failed"]]
    items.sort(key=lambda t: -t["duration_ms"] if not t["failed"] else -1e12)
    return {"service": service, "minutes": minutes, "traces": items[:limit]}


async def trace_by_id(cfg, trace_id):
    """One trace by number, or None when Jaeger no longer holds it (its memory store drops old traces)."""
    async with httpx.AsyncClient(timeout=25, trust_env=False) as client:
        response = await client.get(_jaeger(cfg) + "/v3/traces/" + trace_id)
        if response.status_code == 404:
            return None
        response.raise_for_status()
        text = response.text
    items = _build_traces(text)
    return items[0] if items else None


def _build_traces(text):
    traces = {}
    for resource in trace_resources(text):
        name = _resource_service(resource)
        for scope in resource.get("scopeSpans", []):
            for span in scope.get("spans", []):
                traces.setdefault(span.get("traceId"), []).append(_span(name, span))
    return [_assemble(trace_id, spans) for trace_id, spans in traces.items()]


def trace_from_steps(trace_id, steps):
    """The steps RootLens recorded during an experiment, as the same parent-child shape (no step is invented)."""
    seen, spans = set(), []
    for step in steps:
        if step["span_id"] in seen:
            continue
        seen.add(step["span_id"])
        spans.append({"span_id": step["span_id"], "parent_id": step["parent_id"], "service": step["service"],
                      "operation": step["operation"] or "iç işlem", "kind": None, "start_ns": step["start_ns"],
                      "duration_ms": step["duration_ms"], "failed": step["failed"], "message": None, "attributes": {}})
    return _assemble(trace_id, spans) if spans else None


def _assemble(trace_id, spans):
    spans.sort(key=lambda s: s["start_ns"])
    origin = spans[0]["start_ns"]
    ids = {s["span_id"] for s in spans}
    depth = {}
    for s in spans:
        depth[s["span_id"]] = (depth.get(s["parent_id"], -1) + 1) if s["parent_id"] in ids else 0
        s["depth"], s["offset_ms"] = depth[s["span_id"]], (s["start_ns"] - origin) / 1e6
    failing = [s for s in spans if s["failed"]]
    # The failing span that has no failing child is where the error began.
    parents_of_failed = {s["parent_id"] for s in failing}
    origin_span = next((s for s in failing if s["span_id"] not in parents_of_failed), None)
    end = max(s["offset_ms"] + (s["duration_ms"] or 0) for s in spans)
    return {"trace_id": trace_id, "span_count": len(spans), "duration_ms": end, "failed": bool(failing),
            "failing_span": origin_span["span_id"] if origin_span else None, "spans": spans,
            "services": sorted({s["service"] for s in spans})}
