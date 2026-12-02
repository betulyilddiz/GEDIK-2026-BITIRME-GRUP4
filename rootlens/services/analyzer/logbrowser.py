"""Real log messages of one experiment, for the dashboard's raw-records page.

Two sources, in this order:
1. messages stored with the experiment (new experiments keep the log text and a few safe fields);
2. OpenSearch itself, read live for the experiment's minutes (works for older experiments while
   OpenSearch still holds those days; OpenSearch indices are lost when its container is recreated).
Nothing here writes to OpenSearch or changes the experiment.
"""
import json
from datetime import datetime, timedelta, timezone

import httpx

from week5 import LOG_SERVICE_FIELDS, STUDY_LOG_SERVICES, _log_service

BODY_LIMIT = 300
# Only these log attributes are kept: they explain a payment without revealing card data.
SAFE_ATTRIBUTES = ("transactionId", "cardType", "loyalty_level")
FETCH_LIMIT = 5000


def clean_document(document):
    """The part of an OpenSearch log document that is safe and useful to keep."""
    kept = {key: document[key] for key in
            ("@timestamp", "severityNumber", "severity_number", "severityText", "severity_text", "severity")
            if key in document}
    body = document.get("body")
    if isinstance(body, str):
        kept["body"] = body[:BODY_LIMIT]
    attributes = document.get("attributes")
    if isinstance(attributes, dict):
        safe = {key: attributes[key] for key in SAFE_ATTRIBUTES
                if isinstance(attributes.get(key), (str, int, float))}
        if safe:
            kept["attributes"] = safe
    return kept


def level_of(document):
    """(level, original text) with level in error | warn | info, same thresholds as the analysis."""
    nested = document.get("severity")
    number = document.get("severityNumber", document.get("severity_number"))
    if isinstance(nested, dict):
        number = number if number is not None else nested.get("number")
    text = document.get("severityText") or document.get("severity_text") or (
        nested.get("text") if isinstance(nested, dict) else nested)
    text = text if isinstance(text, str) else ""
    if isinstance(number, (int, float)) and number > 0:
        return ("error" if number >= 17 else "warn" if number >= 13 else "info"), text
    lowered = text.lower()
    return ("error" if any(word in lowered for word in ("err", "fatal", "crit")) else
            "warn" if "warn" in lowered else "info"), text


def _parse(value):
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).astimezone(timezone.utc)
    except ValueError:
        return None


def _stored(connection, run_id):
    """OpenSearch rows saved with the experiment: [(service, document)]."""
    found = []
    with connection() as db:
        for row in db.execute("SELECT snapshot FROM study_windows WHERE run_id=? ORDER BY window_start", (run_id,)):
            for sample in json.loads(row[0]).get("rows", []):
                if sample.get("source") != "OpenSearch":
                    continue
                payload = sample.get("payload")
                payload = json.loads(payload) if isinstance(payload, str) else payload or {}
                found.append((sample.get("service", ""), {**payload.get("document", {}), "_id": payload.get("id")}))
    return found


def _service_filter(service):
    return {"bool": {"minimum_should_match": 1, "should": [
        {"terms": {field + suffix: [service, "opentelemetry-demo/" + service]}}
        for field in LOG_SERVICE_FIELDS for suffix in ("", ".keyword")]}}


async def _live(cfg, start, end, service):
    filters = [{"range": {"@timestamp": {"gte": start.strftime("%Y-%m-%dT%H:%M:%SZ"), "lt": end.strftime("%Y-%m-%dT%H:%M:%SZ")}}}]
    if service:
        filters.append(_service_filter(service))
    query = {"size": FETCH_LIMIT, "query": {"bool": {"filter": filters}},
             "sort": [{"@timestamp": {"order": "asc", "unmapped_type": "date"}}]}
    url = cfg["logs_url"].rstrip("/") + "/otel-logs*,ss4o_logs-*/_search"
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(url, params={"ignore_unavailable": "true", "allow_no_indices": "true"}, json=query)
        response.raise_for_status()
    return [(str(_log_service(hit.get("_source", {}))), {**hit.get("_source", {}), "_id": hit.get("_id")})
            for hit in response.json().get("hits", {}).get("hits", [])]


async def run_logs(run, connection, cfg, *, service="", group="all", minute="", problems=False, limit=200):
    windows = {}
    width = timedelta(seconds=run["window_seconds"])
    for window in run["windows"]:
        start = _parse(window["start"])
        if start:
            windows[start] = "fault" if window["stage"] == "fault" else "healthy"
    if not windows:
        return {"available": False, "reason": "Bu deneyde ölçülmüş dakika yok.", "source": None}

    stored_rows = _stored(connection, run["id"])
    has_text = any("body" in doc for _, doc in stored_rows)
    source, rows = "stored", stored_rows
    if not has_text and service:
        # Older experiments saved no text. If OpenSearch still holds those minutes, read the real text from there.
        try:
            live_rows = await _live(cfg, min(windows), max(windows) + width, service)
        except (httpx.HTTPError, ValueError):
            live_rows = []
        if live_rows:
            source, rows, has_text = "live", live_rows, True
    if not rows:
        return {"available": False, "source": None,
                "reason": "Bu deneyde kayıtlı log yok."}

    items, summary = [], {name: {"minutes": set(), "total": 0, "error": 0, "warn": 0, "info": 0} for name in ("healthy", "fault")}
    by_service = {}
    for row_service, document in rows:
        stamp = _parse(document.get("@timestamp"))
        if stamp is None:
            continue
        slot = stamp.replace(second=0, microsecond=0)
        if slot not in windows:
            continue
        level, text = level_of(document)
        # Every service, healthy minutes beside fault minutes (for the service list).
        cell = by_service.setdefault(row_service, {name: {"total": 0, "error": 0, "warn": 0} for name in ("healthy", "fault")})[windows[slot]]
        cell["total"] += 1
        if level != "info":
            cell[level] += 1
        if service and row_service != service:
            continue
        bucket = summary[windows[slot]]
        bucket["minutes"].add(slot)
        bucket["total"] += 1
        bucket[level] += 1
        if group != "all" and windows[slot] != group:
            continue
        if minute and slot.isoformat() != (_parse(minute) or slot).isoformat():
            continue
        if problems and level == "info":
            continue
        attributes = document.get("attributes") if isinstance(document.get("attributes"), dict) else {}
        items.append({
            "time": stamp.isoformat(), "minute": slot.isoformat(), "group": windows[slot], "service": row_service,
            "level": level, "level_text": text, "body": (document.get("body") or "")[:BODY_LIMIT] if isinstance(document.get("body"), str) else "",
            "attributes": {key: attributes[key] for key in SAFE_ATTRIBUTES if isinstance(attributes.get(key), (str, int, float))},
            "id": document.get("_id"),
        })
    items.sort(key=lambda item: item["time"])
    for bucket in summary.values():
        bucket["minutes"] = len(bucket["minutes"])
    return {"available": True, "source": source, "has_text": has_text, "service": service, "summary": summary,
            "by_service": by_service,
            "total": len(items), "items": items[:limit], "truncated": len(items) > limit}


# --- Log explorer: search every log line OpenSearch holds ---------------------------------------------

MAX_WINDOW = 10000  # OpenSearch's default result window


def _severity(gte=None, lt=None):
    bounds = {key: value for key, value in (("gte", gte), ("lt", lt)) if value is not None}
    return {"bool": {"minimum_should_match": 1, "should": [
        {"range": {"severity.number": bounds}}, {"range": {"severityNumber": bounds}}]}}


def _stamp(moment):
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def bucket_seconds(span_seconds):
    """A histogram step that gives roughly 30-60 bars for the chosen time range."""
    for step in (60, 300, 900, 1800, 3600, 10800, 21600, 86400):
        if span_seconds / step <= 60:
            return step
    return 86400


async def _post(cfg, query):
    url = cfg["logs_url"].rstrip("/") + "/otel-logs*,ss4o_logs-*/_search"
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(url, params={"ignore_unavailable": "true", "allow_no_indices": "true"}, json=query)
        response.raise_for_status()
    return response.json()


async def search_logs(cfg, *, start, end, service="", level="all", text="", limit=100, offset=0):
    """Newest-first log lines with a per-bucket histogram and the exact total."""
    filters = [{"range": {"@timestamp": {"gte": _stamp(start), "lt": _stamp(end)}}}]
    must_not = []
    if service:
        filters.append(_service_filter(service))
    if level == "problems":
        filters.append(_severity(gte=13))
    elif level == "error":
        filters.append(_severity(gte=17))
    elif level == "warn":
        filters.append(_severity(gte=13, lt=17))
    elif level == "info":
        must_not.append(_severity(gte=13))
    if text.strip():
        filters.append({"simple_query_string": {"query": text.strip()[:200], "fields": ["body"], "default_operator": "and"}})
    step = bucket_seconds((end - start).total_seconds())
    offset = max(0, min(offset, MAX_WINDOW - limit))
    data = await _post(cfg, {
        "size": limit, "from": offset, "track_total_hits": True,
        "query": {"bool": {"filter": filters, "must_not": must_not}},
        "sort": [{"@timestamp": {"order": "desc", "unmapped_type": "date"}}],
        "aggs": {"over_time": {"date_histogram": {
            "field": "@timestamp", "fixed_interval": f"{step}s", "min_doc_count": 0,
            "extended_bounds": {"min": int(start.timestamp() * 1000), "max": int(end.timestamp() * 1000) - 1}},
            "aggs": {"problems": {"filter": _severity(gte=13)}}}},
    })
    items = []
    for hit in data["hits"]["hits"]:
        document = hit.get("_source", {})
        level_name, text_value = level_of(document)
        body = document.get("body")
        attributes = document.get("attributes") if isinstance(document.get("attributes"), dict) else {}
        stamp = _parse(document.get("@timestamp"))
        items.append({
            "time": stamp.isoformat() if stamp else document.get("@timestamp"), "level": level_name, "level_text": text_value,
            "service": str(_log_service(document)),
            "body": body if isinstance(body, str) else (json.dumps(body, ensure_ascii=False) if body else ""),
            "attributes": attributes, "trace_id": document.get("traceId") or document.get("trace_id"),
            "span_id": document.get("spanId") or document.get("span_id"), "id": hit.get("_id"), "index": hit.get("_index"),
        })
    total = data["hits"]["total"]["value"]
    return {
        "total": total, "items": items, "offset": offset, "limit": limit, "has_more": offset + limit < min(total, MAX_WINDOW),
        "interval_seconds": step, "from": start.isoformat(), "to": end.isoformat(),
        "histogram": [{"t": bucket["key_as_string"], "total": bucket["doc_count"], "problems": bucket["problems"]["doc_count"]}
                      for bucket in data["aggregations"]["over_time"]["buckets"]],
    }


async def service_counts(cfg, *, start, end):
    """Per service: log lines in the range and how many were warnings or errors."""
    data = await _post(cfg, {"size": 0, "query": {"range": {"@timestamp": {"gte": _stamp(start), "lt": _stamp(end)}}},
                             "aggs": {"by_service": {"filters": {"filters": {name: _service_filter(name) for name in STUDY_LOG_SERVICES}},
                                                     "aggs": {"problems": {"filter": _severity(gte=13)}}}}})
    buckets = data.get("aggregations", {}).get("by_service", {}).get("buckets", {})
    return {"from": start.isoformat(), "to": end.isoformat(),
            "services": {name: {"total": bucket["doc_count"], "problems": bucket["problems"]["doc_count"]} for name, bucket in buckets.items()}}


# --- Traces and metrics stored with an experiment ------------------------------------------------------

def _is_failed(payload):
    status = payload.get("status")
    return isinstance(status, dict) and status.get("code") in (2, "STATUS_CODE_ERROR", "2")


def run_samples(run, connection, *, source, service="", group="all", limit=100):
    """Traces (Jaeger) or metrics (Prometheus) saved with the experiment, split into healthy and fault minutes."""
    groups = {}
    for window in run["windows"]:
        start = _parse(window["start"])
        if start:
            groups[start] = "fault" if window["stage"] == "fault" else "healthy"
    summary = {name: {"minutes": set(), "total": 0, "failed": 0} for name in ("healthy", "fault")}
    # Per service, normal period next to fault period: trace counts / failed traces, or the mean of each metric.
    by_service, metric_values, trace_sets = {}, {}, {}
    items = []
    with connection() as db:
        for window_start, snapshot in db.execute(
                "SELECT window_start, snapshot FROM study_windows WHERE run_id=? ORDER BY window_start", (run["id"],)):
            minute = _parse(window_start)
            name = groups.get(minute)
            if name is None:
                continue
            for sample in json.loads(snapshot).get("rows", []):
                if sample.get("source") != source or (service and sample.get("service") != service):
                    continue
                payload = sample.get("payload")
                payload = json.loads(payload) if isinstance(payload, str) else payload or {}
                failed = source == "Jaeger" and _is_failed(payload)
                bucket = summary[name]
                bucket["minutes"].add(minute)
                bucket["total"] += 1
                bucket["failed"] += int(failed)
                owner = sample.get("service") or ""
                if source == "Jaeger":
                    # One request leaves several spans in a service (server and client side): count distinct traces.
                    trace_id = payload.get("trace_id") or f"span-{len(items)}-{bucket['total']}"
                    sets = trace_sets.setdefault(owner, {"healthy": [set(), set()], "fault": [set(), set()]})[name]
                    sets[0].add(trace_id)
                    if failed:
                        sets[1].add(trace_id)
                else:
                    cell = by_service.setdefault(owner, {"healthy": {"total": 0, "failed": 0}, "fault": {"total": 0, "failed": 0}})[name]
                    cell["total"] += 1
                if source == "Prometheus" and isinstance(sample.get("value"), (int, float)):
                    metric_values.setdefault(owner, {}).setdefault(sample.get("metric") or "", {"healthy": [], "fault": []})[name].append(sample["value"])
                if group != "all" and name != group:
                    continue
                nanos = payload.get("start_time_unix_nano")
                moment = datetime.fromtimestamp(int(nanos) / 1e9, tz=timezone.utc) if nanos else minute
                items.append({
                    "time": moment.isoformat(), "minute": minute.isoformat(), "group": name, "service": sample.get("service"),
                    "name": payload.get("operation") or sample.get("metric"), "metric": sample.get("metric"),
                    "value": sample.get("value"), "unit": sample.get("unit"), "failed": failed,
                    "trace_id": payload.get("trace_id"),
                })
    items.sort(key=lambda item: item["time"])
    for bucket in summary.values():
        bucket["minutes"] = len(bucket["minutes"])
    if not summary["healthy"]["total"] and not summary["fault"]["total"]:
        return {"available": False, "reason": "Bu deneyde bu servise ait kayıt yok."}
    for owner, periods in trace_sets.items():
        by_service[owner] = {name: {"total": len(all_ids), "failed": len(bad)} for name, (all_ids, bad) in periods.items()}
    metrics = {owner: {metric: {name: (sum(values) / len(values) if values else None) for name, values in periods.items()}
                       for metric, periods in by_metric.items()} for owner, by_metric in metric_values.items()}
    return {"available": True, "source": source, "summary": summary, "by_service": by_service, "metrics": metrics,
            "total": len(items), "items": items[:limit], "truncated": len(items) > limit}
