"""Minimal, non-personal operation evidence. Never infer execution from a flag."""
import json
from collections import Counter

OPERATIONS = {"EmptyCart", "GetCart", "AddItem", "Charge", "GetAds", "GetQuote", "ShipOrder", "PlaceOrder"}
TARGET_OPERATION = {"cart": "EmptyCart", "payment": "Charge", "ad": "GetAds", "shipping": "GetQuote"}
RPC_ERRORS = {"UNKNOWN", "UNAVAILABLE", "INTERNAL", "FAILED_PRECONDITION", "DEADLINE_EXCEEDED", "CANCELLED", "RESOURCE_EXHAUSTED", "INVALID_ARGUMENT", "NOT_FOUND", "PERMISSION_DENIED", "UNAUTHENTICATED", "ABORTED", "OUT_OF_RANGE", "UNIMPLEMENTED", "DATA_LOSS", "ALREADY_EXISTS"}


def _attributes(payload):
    attributes = payload.get("attributes")
    return attributes if isinstance(attributes, dict) else {}


def operation_name(payload):
    attributes = _attributes(payload)
    for raw in (payload.get("operation"), attributes.get("rpc.method"), payload.get("name")):
        if isinstance(raw, str):
            method = raw.rsplit("/", 1)[-1].rsplit(".", 1)[-1]
            if method in OPERATIONS:
                return method
    return None


def span_is_error(payload):
    status = payload.get("status")
    status = status if isinstance(status, dict) else {}
    if status.get("code") in ("STATUS_CODE_ERROR", 2, "2"):
        return True
    attributes = _attributes(payload)
    for key in ("grpc.status_code", "rpc.grpc.status_code", "rpc.response.status_code"):
        value = attributes.get(key)
        if value is not None and not isinstance(value, bool):
            try:
                if 0 < int(value) <= 16:
                    return True
            except (ValueError, TypeError):
                if isinstance(value, str) and value.upper() in RPC_ERRORS:
                    return True
    for key in ("http.response.status_code", "http.status_code"):
        try:
            if int(attributes.get(key, 0)) >= 500:
                return True
        except (ValueError, TypeError):
            pass
    return False


def safe_span_metadata(payload):
    """Allowlist semantic status codes and known RPC operation names only."""
    output = {}
    operation = operation_name(payload)
    if operation:
        output["operation"] = operation
    kind = payload.get("kind")
    if kind in (1, 2, 3, 4, 5, "SPAN_KIND_INTERNAL", "SPAN_KIND_SERVER", "SPAN_KIND_CLIENT", "SPAN_KIND_PRODUCER", "SPAN_KIND_CONSUMER"):
        output["kind"] = kind
    attributes = _attributes(payload)
    safe = {}
    for key in ("grpc.status_code", "rpc.grpc.status_code", "rpc.response.status_code", "http.response.status_code", "http.status_code"):
        value = attributes.get(key)
        if isinstance(value, (str, int)) and not isinstance(value, bool):
            try:
                safe[key] = int(value)
            except ValueError:
                if value.upper() in RPC_ERRORS | {"OK"}:
                    safe[key] = value.upper()
    if safe:
        output["attributes"] = safe
    return output


def operation_audit(rows, service):
    if service not in TARGET_OPERATION:
        # Normal scenario: no fault, so there is no target operation to audit.
        return {"expected_operation": None, "observed_server_spans": 0, "error_server_spans": 0,
                "target_spans": 0, "state": "not_applicable",
                "meaning": "Bu senaryoda arıza uygulanmadığı için hedef işlem denetimi yapılmaz."}
    expected = TARGET_OPERATION[service]
    operations, failed = Counter(), Counter()
    target_spans = 0
    seen = set()
    for row in rows:
        if row["source"] != "Jaeger" or row["service"].removeprefix("opentelemetry-demo/") != service:
            continue
        try:
            payload = json.loads(row["payload"])
        except (ValueError, TypeError):
            continue
        if not isinstance(payload, dict):
            continue
        identity = (payload.get("trace_id"), payload.get("span_id"))
        if identity != (None, None):
            if identity in seen:
                continue
            seen.add(identity)
        target_spans += 1
        operation = operation_name(payload)
        # Avoid counting internal/client children as incoming operation calls.
        if operation and payload.get("kind") in (2, "SPAN_KIND_SERVER"):
            operations[operation] += 1
            failed[operation] += int(span_is_error(payload))
    return {"expected_operation": expected, "observed_server_spans": operations[expected],
            "error_server_spans": failed[expected], "target_spans": target_spans,
            "state": "observed" if operations[expected] else "not_observed",
            "meaning": "İşlem çağrısı gözlenmesi arızanın etkisini tek başına doğrulamaz. Gözlenmemesi de çağrı yapılmadığını kanıtlamaz; örnekleme veya işlem bilgisi eksik olabilir."}
