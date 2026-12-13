"""Week 5: reproducible telemetry snapshots and simple, explicit threshold baseline.

Collects real Prometheus metric samples, OpenSearch log documents, and Jaeger spans.
A successful HTTP response alone does not count as collected telemetry.
"""

import asyncio
import json
from datetime import datetime, timedelta, timezone

import httpx


# Upper bounds per collection run; adjust after verifying real data volume.
MAX_LOGS = 100
MAX_TRACES = 20
MAX_SPANS = 200
TRACE_LOOKBACK_MINUTES = 15
LOG_LOOKBACK_MINUTES = 15
HTTP_REQUESTS = "http_server_request_duration_seconds_count"
RPC_REQUESTS = "rpc_server_call_duration_seconds_count"
LEGACY_RPC_REQUESTS = "rpc_server_duration_milliseconds_count"
PAYMENT_SUCCESS_METRIC = "payment_success_rate"
# The collector's spanmetrics connector covers every traced service, including the
# ones without native request metrics (payment, currency, email, quote, recommendation,
# image-provider, accounting, fraud-detection). Native metrics stay preferred.
SPAN_CALLS = "traces_span_metrics_calls_total"
SPAN_DURATION = "traces_span_metrics_duration_milliseconds"
SPAN_INBOUND = 'span_kind=~"SPAN_KIND_SERVER|SPAN_KIND_CONSUMER"'
STUDY_LOG_LIMIT = 100
STUDY_LOG_SERVICES = (
    "accounting", "ad", "cart", "checkout", "currency", "email", "fraud-detection", "frontend",
    "frontend-proxy", "image-provider", "kafka", "payment", "product-catalog", "quote",
    "recommendation", "shipping",
)
LOG_SERVICE_FIELDS = (
    "serviceName", "service_name", "service.name", "resource.service.name", "resource.attributes.service.name",
)


def service_rate(metric, selector=""):
    return f"sum by (service_name) (rate({metric}{selector}[2m]))"


def default_queries(window):
    """Per-service request, error and latency queries.

    Native server metrics are used where a service exports them; every other service
    falls back to span metrics, so one service never mixes the two sources.
    """
    native = " or ".join(map(service_rate, (HTTP_REQUESTS, RPC_REQUESTS, LEGACY_RPC_REQUESTS)))
    spans = service_rate(SPAN_CALLS, "{" + SPAN_INBOUND + "}")
    requests = f"{native} or {spans}"
    native_errors = " or ".join((
        service_rate(HTTP_REQUESTS, '{http_response_status_code=~"5.."}'),
        service_rate(RPC_REQUESTS, '{rpc_response_status_code=~".+",rpc_response_status_code!~"OK|0"}'),
        service_rate(LEGACY_RPC_REQUESTS, '{rpc_grpc_status_code=~".+",rpc_grpc_status_code!~"OK|0"}'),
    ))
    span_errors = service_rate(SPAN_CALLS, "{" + SPAN_INBOUND + ',status_code="STATUS_CODE_ERROR"}')
    queries = {
        'up': 'up',
        'request_rate': requests,
        'error_rate': f'{native_errors} or ({span_errors} unless on(service_name) ({native})) or (0 * ({requests}))',
    }
    if window:
        latency = []
        for metric, multiplier in ((HTTP_REQUESTS, 1000), (RPC_REQUESTS, 1000), (LEGACY_RPC_REQUESTS, 1)):
            total = service_rate(metric.removesuffix("_count") + "_sum")
            count = service_rate(metric)
            latency.append(f"({multiplier} * {total} / ({count} > 0))")
        span_latency = (f"({service_rate(SPAN_DURATION + '_sum', '{' + SPAN_INBOUND + '}')} / "
                        f"({service_rate(SPAN_DURATION + '_count', '{' + SPAN_INBOUND + '}')} > 0))")
        latency.append(f"({span_latency} unless on(service_name) ({native}))")
        queries["request_latency_ms"] = " or ".join(latency)
        queries[PAYMENT_SUCCESS_METRIC] = "sum(rate(demo_payment_transactions_total[2m]))"
    return queries


def _no_traces(envelope):
    """Jaeger answers an empty search with 404 / gRPC NOT_FOUND "No traces found"."""
    error = envelope.get("error") if isinstance(envelope, dict) else None
    if not isinstance(error, dict):
        return False
    message = str(error.get("message", "")).lower()
    return error.get("httpCode") == 404 or (error.get("code") == 5 and "not found" in message) or "no traces found" in message


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def create_tables(db):
    db.execute('''CREATE TABLE IF NOT EXISTS telemetry_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT, collected_at TEXT NOT NULL,
      source TEXT NOT NULL, service TEXT NOT NULL, metric TEXT NOT NULL,
      value REAL, unit TEXT NOT NULL, payload TEXT NOT NULL)''')

    db.execute('''CREATE TABLE IF NOT EXISTS collection_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, collected_at TEXT NOT NULL,
      status TEXT NOT NULL, summary TEXT NOT NULL)''')


def anomaly_rule(metric, value, threshold):
    """Baseline only: explicitly configured numeric threshold, not an AI model."""
    if value is None:
        return {'status': 'no_data', 'anomaly': False, 'reason': 'Ölçüm yok'}

    is_anomaly = float(value) > float(threshold)
    return {
        'status': 'anomaly' if is_anomaly else 'normal',
        'anomaly': is_anomaly,
        'reason': (
            f'{metric}: {value:.4g} > {threshold:.4g}'
            if is_anomaly else f'{metric}: eşik aşılmadı'
        )
    }


def _attribute_value(attr):
    value = attr.get('value', {})
    for key in ('stringValue', 'intValue', 'doubleValue', 'boolValue'):
        if key in value:
            return value[key]
    return value


def _attributes(items):
    return {a['key']: _attribute_value(a) for a in items if 'key' in a}


def _span_duration_ms(span):
    try:
        start = int(span['startTimeUnixNano'])
        end = int(span['endTimeUnixNano'])
        return max(0.0, (end - start) / 1_000_000)
    except (KeyError, TypeError, ValueError):
        return None


def _log_service(document):
    resource = document.get("resource")
    resource = resource if isinstance(resource, dict) else {}
    attributes = resource.get("attributes") or document.get("resource.attributes", {})
    if isinstance(attributes, list):
        attributes = _attributes(attributes)
    for group in (document, resource, attributes):
        if not isinstance(group, dict):
            continue
        for key in LOG_SERVICE_FIELDS:
            if isinstance(group.get(key), str) and group[key]:
                return group[key]
        if isinstance(group.get("service"), dict) and group["service"].get("name"):
            return group["service"]["name"]
    return "unknown"


def _log_query(log_range, *, study_window):
    sort = [{"@timestamp": {"order": "desc", "unmapped_type": "date"}}]
    query = {"range": {"@timestamp": log_range}}
    if not study_window:
        return {"size": MAX_LOGS, "query": query, "sort": sort}
    filters = {
        service: {"bool": {"minimum_should_match": 1, "should": [
            {"terms": {field + suffix: [service, "opentelemetry-demo/" + service]}}
            for field in LOG_SERVICE_FIELDS for suffix in ("", ".keyword")
        ]}}
        for service in STUDY_LOG_SERVICES
    }
    return {"size": 0, "query": query, "aggs": {"by_service": {
        "filters": {"filters": filters},
        "aggs": {"logs": {"top_hits": {"size": STUDY_LOG_LIMIT, "sort": sort}}},
    }}}


def trace_resources(text):
    """Read unary or concatenated JSON envelopes from Jaeger's streaming HTTP API.

    FindTraces is server-streaming (jaeger-idl api_v3/query_service.proto).
    Never convert a malformed/error envelope into a successful empty query.
    """
    decoder = json.JSONDecoder()
    offset, found = 0, False
    while offset < len(text):
        while offset < len(text) and text[offset].isspace():
            offset += 1
        if offset == len(text):
            break
        envelope, offset = decoder.raw_decode(text, offset)
        if _no_traces(envelope):
            found = True
            continue
        if not isinstance(envelope, dict) or "error" in envelope:
            raise ValueError("Jaeger stream returned an error envelope")
        result = envelope.get("result")
        if not isinstance(result, dict) or not isinstance(result.get("resourceSpans", []), list):
            raise ValueError("Invalid Jaeger trace envelope")
        found = True
        yield from result.get("resourceSpans", [])
    if not found:
        raise ValueError("Empty Jaeger HTTP body")


def _no_traces_body(text):
    try:
        return _no_traces(json.loads(text))
    except ValueError:
        return False


async def fetch_snapshot(cfg, queries=None, *, window=None, trace_service="checkout", trace_only=False, trace_operation=None):
    """Collect bounded live evidence; never invent or replace missing data."""
    if queries is None:
        queries = default_queries(window)

    now = datetime.now(timezone.utc)
    start, end = window or (now - timedelta(minutes=TRACE_LOOKBACK_MINUTES), now)
    trace_limit, span_limit = (80, 2000) if window else (MAX_TRACES, MAX_SPANS)
    log_range = {"gte": start.isoformat(), "lt": end.isoformat()} if window else {"gte": f"now-{LOG_LOOKBACK_MINUTES}m"}
    query_time = {"time": (end - timedelta(seconds=1)).isoformat()} if window else {}
    output = {
        'collected_at': now.isoformat(),
        'sources': {},
        'samples': [],
        'issues': [],
        'sample_limits_reached': [],
    }

    async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
        async def collect_prometheus():
            prom_count = 0
            prom_errors = 0
            async def query_metric(metric, query):
                try:
                    return await client.get(cfg['prometheus_url'].rstrip('/') + '/api/v1/query',
                                            params={'query': query, **query_time})
                except httpx.HTTPError as error:
                    return error
            responses = await asyncio.gather(*(query_metric(metric, query) for metric, query in queries.items()))
            for (metric, query), response in zip(queries.items(), responses):
                try:
                    if isinstance(response, Exception):
                        raise response
                    r = response
                    r.raise_for_status()
                    body = r.json()
                    if body.get('status') != 'success':
                        raise ValueError('Prometheus response status not success')

                    for item in body.get('data', {}).get('result', []):
                        raw = item.get('value', [None, None])[1]
                        try:
                            value = float(raw)
                        except (TypeError, ValueError, IndexError):
                            continue
                        if value != value or abs(value) == float('inf'):
                            continue
                        labels = item.get('metric', {})
                        service = "payment" if metric == PAYMENT_SUCCESS_METRIC else (
                            labels.get('service_name')
                            or labels.get('service')
                            or labels.get('job')
                            or 'unknown'
                        )
                        output['samples'].append({
                            'source': 'Prometheus',
                            'service': service,
                            'metric': metric,
                            'value': value,
                            'unit': {'up': 'boolean', 'request_latency_ms': 'ms'}.get(metric, 'per_second'),
                            'payload': {'labels': labels, 'promql': query, 'sample_timestamp': item['value'][0]},
                        })
                        prom_count += 1
                except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError, AttributeError) as exc:
                    prom_errors += 1
                    output['issues'].append(f'Prometheus {metric}: {exc}')

            output['sources']['Prometheus'] = (
                'ok' if prom_count and not prom_errors
                else 'partial' if prom_count else 'error' if prom_errors else 'empty'
            )
            if not prom_count:
                output['issues'].append('Prometheus: sorgular metrik örneği döndürmedi')

        async def collect_logs():
            # Astronomy Shop uses dated otel-logs indices. Include the older exporter default.
            try:
                search_url = cfg['logs_url'].rstrip('/') + '/otel-logs*,ss4o_logs-*/_search'
                r = await client.post(
                    search_url,
                    params={'ignore_unavailable': 'true', 'allow_no_indices': 'true'},
                    json=_log_query(log_range, study_window=window is not None),
                )
                r.raise_for_status()
                data = r.json()
                if window:
                    buckets = data["aggregations"]["by_service"]["buckets"].values()
                    hits = [hit for bucket in buckets for hit in bucket["logs"]["hits"]["hits"]]
                    limited = any(bucket["doc_count"] > STUDY_LOG_LIMIT for bucket in buckets)
                else:
                    hits = data.get("hits", {}).get("hits", [])
                    limited = len(hits) >= MAX_LOGS
                if limited:
                    output['sample_limits_reached'].append('OpenSearch')
                for hit in {(hit.get("_index"), hit["_id"]): hit for hit in hits}.values():
                    doc = hit.get('_source', {})
                    output['samples'].append({
                        'source': 'OpenSearch',
                        'service': str(_log_service(doc)),
                        'metric': 'log_event',
                        'value': 1.0,
                        'unit': 'event',
                        'payload': {'index': hit.get('_index'), 'id': hit.get('_id'), 'document': doc},
                    })
                output['sources']['OpenSearch'] = 'ok' if hits else 'empty'
                if not hits:
                    output['issues'].append('OpenSearch: gerçek log dokümanı bulunamadı')
            except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
                output['sources']['OpenSearch'] = 'error'
                output['issues'].append(f'OpenSearch log search: {exc}')

        async def collect_traces():
            # 3. JAEGER: fetch real span contents, bounded to a recent window.
            jaeger_base = cfg['jaeger_url'].split('/jaeger/')[0].rstrip('/')
            try:
                r = await client.get(jaeger_base + '/jaeger/ui/api/v3/services')
                r.raise_for_status()
                services = r.json().get('services', [])
                # Query one representative business workflow; do not store a service list
                # and call it trace data. Can be extended to other services later.
                if trace_service not in services:
                    output['sources']['Jaeger'] = 'empty'
                    output['issues'].append(f'Jaeger: {trace_service} servisi bulunamadı')
                else:
                    params = {
                        'query.service_name': trace_service,
                        'query.startTimeMin': start.isoformat(),
                        'query.startTimeMax': end.isoformat(),
                        # Jaeger 2.x ignores the camelCase numTraces; these are the honoured names.
                        'query.num_traces': str(trace_limit),
                        'query.search_depth': str(trace_limit),
                    }
                    if trace_operation:
                        params['query.operationName'] = trace_operation
                    r = await client.get(
                        jaeger_base + '/jaeger/ui/api/v3/traces', params=params,
                    )
                    if r.status_code == 404 and _no_traces_body(r.text):
                        resources = []
                    else:
                        r.raise_for_status()
                        resources = trace_resources(r.text)
                    span_count = 0
                    seen_traces = set()
                    for resource_spans in resources:
                        service = str(_attributes(
                            resource_spans.get('resource', {}).get('attributes', [])
                        ).get('service.name', 'unknown'))
                        for scope in resource_spans.get('scopeSpans', []):
                            for span in scope.get('spans', []):
                                trace_id = span.get('traceId')
                                if trace_id not in seen_traces:
                                    if len(seen_traces) >= trace_limit:
                                        continue
                                    seen_traces.add(trace_id)
                                if span_count >= span_limit:
                                    break
                                duration = _span_duration_ms(span)
                                if duration is None:
                                    continue
                                output['samples'].append({
                                    'source': 'Jaeger',
                                    'service': service,
                                    'metric': 'span_duration_ms',
                                    'value': duration,
                                    'unit': 'ms',
                                    'payload': {
                                        'trace_id': trace_id,
                                        'span_id': span.get('spanId'),
                                        'parent_span_id': span.get('parentSpanId'),
                                        'name': span.get('name'),
                                        'kind': span.get('kind'),
                                        'status': span.get('status'),
                                        'attributes': _attributes(span.get('attributes', [])),
                                        'start_time_unix_nano': span.get('startTimeUnixNano'),
                                        'end_time_unix_nano': span.get('endTimeUnixNano'),
                                    },
                                })
                                span_count += 1
                            if span_count >= span_limit:
                                break
                        if span_count >= span_limit:
                            break
                    if len(seen_traces) >= trace_limit or span_count >= span_limit:
                        output['sample_limits_reached'].append('Jaeger')
                    output['sources']['Jaeger'] = 'ok' if span_count else 'empty'
                    if not span_count:
                        output['issues'].append('Jaeger: zaman aralığında gerçek span bulunamadı')
            except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
                output['sources']['Jaeger'] = 'error'
                output['issues'].append(f'Jaeger trace API: {exc}')

        if trace_only:
            await collect_traces()
        else:
            await asyncio.gather(collect_prometheus(), collect_logs(), collect_traces())

    output['sample_count'] = len(output['samples'])
    output['status'] = 'complete' if not output['issues'] else 'partial'
    return output


def persist_snapshot(db, snapshot):
    for s in snapshot['samples']:
        db.execute(
            '''INSERT INTO telemetry_samples
              (collected_at, source, service, metric, value, unit, payload)
              VALUES (?, ?, ?, ?, ?, ?, ?)''',
            (
                snapshot['collected_at'], s['source'], s['service'], s['metric'],
                s['value'], s['unit'], json.dumps(s['payload'], ensure_ascii=False),
            ),
        )

    cur = db.execute(
        'INSERT INTO collection_runs (collected_at, status, summary) VALUES (?, ?, ?)',
        (
            snapshot['collected_at'], snapshot['status'],
            json.dumps({
                'sources': snapshot['sources'],
                'sample_count': snapshot['sample_count'],
                'issues': snapshot['issues'],
            }, ensure_ascii=False),
        ),
    )
    return cur.lastrowid
