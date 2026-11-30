"""Time-separated baselines and service ranking over recorded telemetry."""

import json
import time
from collections import Counter, defaultdict
from statistics import median

from novelty import EXTRA_MODELS, MODEL_NAME, MIN_MODEL_WINDOWS, fit_models
from evidence import span_is_error
from week6 import get_event_time, normalize_service, parse_time, preprocess


SOURCES = ("Prometheus", "OpenSearch", "Jaeger")
METHODS = (*SOURCES, "Fused")
RANKING_METHODS = (*METHODS, MODEL_NAME, *EXTRA_MODELS)
# Ablation: every two-source combination, scored like Fused but only when both sources exist.
PAIRS = {
    "Prometheus+OpenSearch": ("Prometheus", "OpenSearch"),
    "Prometheus+Jaeger": ("Prometheus", "Jaeger"),
    "OpenSearch+Jaeger": ("OpenSearch", "Jaeger"),
}
ABLATION_METHODS = (*SOURCES, *PAIRS, "Fused")
ALL_METHODS = (*RANKING_METHODS, *PAIRS)
GRAPH_METHODS = {"Jaeger", "Fused", MODEL_NAME, *EXTRA_MODELS, "Prometheus+Jaeger", "OpenSearch+Jaeger"}
ANALYSIS_VERSION = "v18.0-explainable"
MIN_REFERENCE_WINDOWS = 3
MIN_FUSED_SOURCES = 2
PAYMENT_SUCCESS_SIGNAL = "Başarılı ödeme hızı"
# Traffic drop is anomalous too (a crashed or unreachable dependency stops requests): the request
# rate is also checked against a lower bound. Derived signal, so it is not fed to the SVM twice.
TRAFFIC_DROP_SIGNAL = "İstek hızı düşüşü"
LOWER_BOUND_SIGNALS = {PAYMENT_SUCCESS_SIGNAL, TRAFFIC_DROP_SIGNAL}
DERIVED_SIGNALS = {TRAFFIC_DROP_SIGNAL}
# A service that produced spans/logs in every normal window and suddenly produces none (crashed or
# unreachable) is anomalous for that source; absence is evidence, not "no data".
ABSENCE_SIGNAL = "Telemetri kesildi"
ABSENCE_MIN_COUNT = 5
ABSENCE_FEATURES = {"Jaeger": "jaeger__span_duration_ms", "OpenSearch": "opensearch__log_event"}
# Telemetry producers that are not application services: the observability stack itself,
# the traffic generator and the end user's browser. They must never become root-cause candidates.
NON_APPLICATION_SERVICES = frozenset({
    "jaeger", "otelcol-contrib", "otel-collector", "prometheus", "grafana", "opensearch",
    "load-generator", "frontend-web",
})
# A drop of the success rate below this share of its normal median is always anomalous,
# even when sparse normal data makes the median-absolute-deviation margin very wide.
LOWER_BOUND_MIN_SHARE = 0.25
INBOUND_SPAN_KINDS = {2, 5, "2", "5", "SPAN_KIND_SERVER", "SPAN_KIND_CONSUMER"}
CLIENT_SPAN_KINDS = {3, "3", "SPAN_KIND_CLIENT"}
WILDCARD_SERVICE = "*"
DEPENDENCY_WEIGHT = 0.75
EXPLAINED_MODEL = "Autoencoder"


def log_is_error(document, *, include_warning=False):
    severity = document.get("severityNumber", document.get("severity_number"))
    nested = document.get("severity")
    if isinstance(nested, dict):
        severity = severity if severity is not None else nested.get("number")
    if isinstance(severity, (int, float)) and severity > 0:
        return severity >= (13 if include_warning else 17)
    level = document.get("severityText") or document.get("severity_text") or (nested.get("text") if isinstance(nested, dict) else nested)
    level = str(level or "").strip().upper()
    if level:
        levels = {"ERROR", "ERR", "FATAL", "CRITICAL", "SEVERE", "ALERT", "EMERGENCY"}
        return level in levels or (include_warning and level in {"WARN", "WARNING"})
    return None


def telemetry_features(rows, normal, target, bucket_seconds):
    samples, spans = [], {}
    seen = set()
    span_index = {}
    for row in rows:
        source = row["source"]
        service = normalize_service(row["service"])
        if source not in SOURCES or service.lower() in ("", "unknown", "all") or service in NON_APPLICATION_SERVICES:
            continue
        try:
            payload = json.loads(row["payload"])
        except (ValueError, TypeError):
            continue
        if not isinstance(payload, dict):
            continue
        event = get_event_time({**row, "payload": payload})
        if event is None or not (normal[0] <= event < normal[1] or target[0] <= event < target[1]):
            continue
        bucket = int(event.timestamp()) // bucket_seconds * bucket_seconds
        extra = []
        if source == "Jaeger":
            trace_id, span_id = payload.get("trace_id"), payload.get("span_id")
            if isinstance(trace_id, str) and trace_id and isinstance(span_id, str) and span_id:
                identity = (source, trace_id, span_id)
                if target[0] <= event < target[1]:
                    spans.setdefault((trace_id, span_id), (service, payload.get("parent_span_id"), bucket))
            else:
                identity = (source, service, event, row["payload"])
            error = span_is_error(payload)
            derived = ("span_error", float(error))
            if payload.get("kind") in INBOUND_SPAN_KINDS and isinstance(row.get("value"), (int, float)):
                # Requests this service served; client/internal spans mix in other services' time.
                extra.append({**row, "metric": "inbound_span_duration_ms"})
            if isinstance(trace_id, str) and isinstance(span_id, str):
                span_index[(trace_id, span_id)] = (service, payload.get("kind"), payload.get("parent_span_id"), row)
        elif source == "OpenSearch":
            document = payload.get("document") or {}
            if not isinstance(document, dict):
                continue
            log_id = payload.get("id")
            identity = (source, payload.get("index"), log_id) if isinstance(log_id, str) and log_id else (
                source, service, event, row["payload"]
            )
            error = log_is_error(document)
            derived = ("log_error", float(error)) if error is not None else None
        else:
            identity = (source, service, row["metric"], event)
            derived = None

        if identity in seen:
            continue
        seen.add(identity)
        samples.append(row)
        samples.extend(extra)
        if derived is not None:
            metric, value = derived
            samples.append({**row, "metric": metric, "value": value})
        if source == "OpenSearch" and derived is not None:
            samples.append({**row, "metric": "log_warning_or_error",
                            "value": float(log_is_error(document, include_warning=True))})
    # Latency seen by the caller: the caller's client span to a service includes network and
    # queueing delay that the service's own spans cannot see (e.g. a slow link to payment).
    # It is attributed to the called service, in the window of the called service's span.
    for (trace_id, _), (service, kind, parent_id, row) in span_index.items():
        if kind not in INBOUND_SPAN_KINDS or not isinstance(parent_id, str):
            continue
        parent = span_index.get((trace_id, parent_id))
        if parent and parent[0] != service and parent[1] in CLIENT_SPAN_KINDS and isinstance(parent[3].get("value"), (int, float)):
            samples.append({**row, "metric": "caller_seen_duration_ms", "value": parent[3]["value"]})
    return samples, spans


def signals(window):
    features = window["features"]
    fields = {
        "prometheus__request_rate": ("Prometheus", "İstek hızı", "mean", 0.1),
        "prometheus__error_rate": ("Prometheus", "Hata hızı", "mean", 0.05),
        "prometheus__payment_success_rate": ("Prometheus", PAYMENT_SUCCESS_SIGNAL, "mean", 0.001),
        "prometheus__request_latency_ms": ("Prometheus", "HTTP yanıt süresi", "mean", 2.0),
        "prometheus__request_error": ("Prometheus", "HTTP hata oranı", "mean", 0.05),
        "opensearch__log_event": ("OpenSearch", "Kayıtlı log sayısı", "count", 1.0),
        "opensearch__log_error": ("OpenSearch", "Hatalı log oranı", "mean", 0.05),
        "opensearch__log_warning_or_error": ("OpenSearch", "Uyarı veya hata logu oranı", "mean", 0.05),
        "jaeger__inbound_span_duration_ms": ("Jaeger", "Gelen istek süresi (medyan)", "median", 1.0),
        "jaeger__caller_seen_duration_ms": ("Jaeger", "Çağıranın gördüğü süre (medyan)", "median", 1.0),
        "jaeger__span_error": ("Jaeger", "Hatalı span oranı", "mean", 0.05),
    }
    result = {
        name: (source, features[key][stat], floor)
        for key, (source, name, stat, floor) in fields.items()
        if key in features
    }
    if "prometheus__request_rate" in features:
        result[TRAFFIC_DROP_SIGNAL] = ("Prometheus", features["prometheus__request_rate"]["mean"], 0.1)
    if "prometheus__up" in features:
        result["Erişilemeyen hedef oranı"] = ("Prometheus", 1 - features["prometheus__up"]["mean"], 0.1)
    return result


def model_signals(window):
    return {name: value for name, value in signals(window).items() if name not in DERIVED_SIGNALS}


def fit_reference(windows):
    reference = defaultdict(list)
    for window in windows:
        for name, (_, value, floor) in signals(window).items():
            reference[window["service"], name, floor].append(value)

    limits = {}
    for (service, name, floor), values in reference.items():
        if len(values) < MIN_REFERENCE_WINDOWS:
            continue
        center = median(values)
        mad = median(abs(value - center) for value in values)
        margin = max(3 * mad, abs(center) * 0.5, floor)
        if name in LOWER_BOUND_SIGNALS:
            limits[service, name] = max(center - margin, LOWER_BOUND_MIN_SHARE * center, 0)
        else:
            limits[service, name] = center + margin
    return limits


def expected_presence(references):
    """(service, source) -> smallest record count seen in every normal window, if always >= ABSENCE_MIN_COUNT."""
    counts = defaultdict(list)
    for window in references:
        for source, key in ABSENCE_FEATURES.items():
            counts[window["service"], source].append(window["features"].get(key, {}).get("count", 0))
    return {key: min(values) for key, values in counts.items()
            if len(values) >= MIN_REFERENCE_WINDOWS and min(values) >= ABSENCE_MIN_COUNT}


def score_window(window, limits, presence=None):
    evidence = {}
    for name, (source, value, _) in signals(window).items():
        threshold = limits.get((window["service"], name))
        if threshold is None:
            continue
        lower_bound = name in LOWER_BOUND_SIGNALS
        if lower_bound:
            raw = threshold / max(value, threshold / 100) if threshold > 0 else 0.0
        else:
            raw = max(0.0, value / threshold)
        score = min(4.0, raw)
        if source not in evidence or (score, raw) > (evidence[source]["score"], evidence[source]["raw_score"]):
            evidence[source] = {"signal": name, "value": value, "threshold": threshold, "score": score,
                                "raw_score": raw, "direction": "below" if lower_bound else "above"}

    for source, key in ABSENCE_FEATURES.items():
        expected = (presence or {}).get((window["service"], source))
        if expected and not window["features"].get(key, {}).get("count"):
            evidence[source] = {"signal": ABSENCE_SIGNAL, "value": 0, "threshold": expected, "score": 4.0,
                                "raw_score": float(expected), "direction": "below"}
    scores = {source: evidence[source]["score"] if source in evidence else None for source in SOURCES}
    scores["Fused"] = (
        sum(item["score"] for item in evidence.values()) / len(evidence)
        if len(evidence) >= MIN_FUSED_SOURCES else None
    )
    for name, pair in PAIRS.items():
        scores[name] = (sum(evidence[source]["score"] for source in pair) / 2
                        if all(source in evidence for source in pair) else None)
    return {**window, "scores": scores, "evidence": evidence}


def dependencies(spans):
    by_bucket = defaultdict(set)
    for (trace_id, _), (callee, parent_id, bucket) in spans.items():
        if not isinstance(parent_id, str) or not parent_id:
            continue
        parent = spans.get((trace_id, parent_id))
        if parent and parent[0] != callee:
            by_bucket[bucket].add((parent[0], callee, trace_id))
    return by_bucket


def rank_services(windows, method, edges):
    scores = {
        window["service"]: window["scores"][method]
        for window in windows
        if (window["scores"][method] or 0) > 1
    }
    # Clipped scores (max 4) often tie; the unclipped ratio keeps the stronger deviation first.
    strength = {window["service"]: tie_strength(window, method) for window in windows}
    span_errors = {
        window["service"]: window["features"].get("jaeger__span_error", {}).get("mean")
        for window in windows
    }
    downstream, upstream = defaultdict(set), defaultdict(set)
    callers = defaultdict(set)
    if method in GRAPH_METHODS:
        for caller, callee, trace_id in edges:
            if caller in scores and callee in scores:
                if (span_errors[caller] or 0) > 0 and span_errors[callee] == 0:
                    continue
                downstream[callee].add(trace_id)
                upstream[caller].add(trace_id)
                callers[callee].add(caller)
    ranked = [
        {
            "service": service,
            "score": score,
            # Root-cause score = anomaly score + 0.75 if an anomalous service calls it (it is further down the chain)
            #                    - 0.75 if it calls an anomalous service (it may only be passing the failure up).
            "dependency_bonus": DEPENDENCY_WEIGHT if downstream[service] else 0.0,
            "dependency_penalty": DEPENDENCY_WEIGHT if upstream[service] else 0.0,
            "rank_score": score + (DEPENDENCY_WEIGHT if downstream[service] else 0) - (DEPENDENCY_WEIGHT if upstream[service] else 0),
            "downstream_trace_count": len(downstream[service]),
            "upstream_trace_count": len(upstream[service]),
            "caller_services": sorted(callers[service]),
            "tie_strength": strength.get(service, 0.0),
        }
        for service, score in scores.items()
    ]
    ranked = sorted(ranked, key=lambda item: (-item["rank_score"], -item["tie_strength"], item["service"]))
    # Root cause vs. affected: a service that calls another anomalous service in the same
    # traces is most likely seeing the callee's failure propagate upwards (a symptom).
    for index, item in enumerate(ranked):
        if method not in GRAPH_METHODS:
            item["role"] = "root_candidate" if index == 0 else "anomalous"
        elif index == 0 and not item["upstream_trace_count"]:
            item["role"] = "root_candidate"
        elif item["upstream_trace_count"]:
            item["role"] = "affected"
        else:
            item["role"] = "root_candidate" if index == 0 else "anomalous"
    return ranked


def tie_strength(window, method):
    evidence = window.get("evidence", {})
    if method in SOURCES:
        return evidence.get(method, {}).get("raw_score", 0.0)
    if method in PAIRS:
        return max((evidence.get(source, {}).get("raw_score", 0.0) for source in PAIRS[method]), default=0.0)
    return max((item.get("raw_score", 0.0) for item in evidence.values()), default=0.0)


def ranking_quality(positives, negatives):
    """AUROC (ties count half) and average precision over window scores."""
    if not positives or not negatives:
        return None, None
    wins = sum((p > n) + 0.5 * (p == n) for p in positives for n in negatives)
    auroc = wins / (len(positives) * len(negatives))
    ordered = sorted([(s, 1) for s in positives] + [(s, 0) for s in negatives], key=lambda item: -item[0])
    hits, precision_sum, index = 0, 0.0, 0
    while index < len(ordered):
        # Equal scores form one block: the method cannot order them.
        block = [label for score, label in ordered if score == ordered[index][0]]
        index += len(block)
        block_hits = sum(block)
        hits += block_hits
        precision_sum += block_hits * hits / index
    return auroc, precision_sum / len(positives)


def root_position(ranked, root):
    """1-based rank of the root; exact ties count against the method (name order is not evidence)."""
    for item in ranked:
        if item["service"] == root:
            key = (item["rank_score"], item["tie_strength"])
            return sum((other["rank_score"], other["tie_strength"]) >= key for other in ranked)
    return None


def label_window(window, labels):
    start, end = parse_time(window["window_start"]), parse_time(window["window_end"])
    candidates = labels.get(window["service"], [])
    if not any(lower < end and start < upper for lower, upper, _ in candidates):
        # A wildcard label states that no fault was active for any service (control window).
        candidates = labels.get(WILDCARD_SERVICE, [])
    matching = {
        (item["label"], item.get("root_cause_service"))
        for lower, upper, item in candidates
        if lower < end and start < upper
    }
    if len(matching) != 1 or not any(
        lower <= start and end <= upper for lower, upper, _ in candidates
    ):
        return None, None
    return next(iter(matching))


def ratio(numerator, denominator):
    return numerator / denominator if denominator else None


def evaluate(windows, time_buckets, *, methods=None):
    labeled = [window for window in windows if window["expected"] in ("normal", "anomaly")]
    if methods is None:
        methods = RANKING_METHODS if any(
            window["scores"].get(MODEL_NAME) is not None for window in labeled
        ) else METHODS
    common = [window for window in labeled if all(window["scores"][method] is not None for method in methods)]
    expected_buckets = [bucket for bucket in time_buckets if bucket["expected_root"]]
    common_buckets = [
        bucket for bucket in expected_buckets
        if all(bucket["assessed"][method] for method in methods)
    ]
    results = {}
    for method in methods:
        outcomes = Counter(
            (window["scores"][method] > 1, window["expected"] == "anomaly") for window in common
        )
        tp, fp, fn, tn = (outcomes[key] for key in ((True, True), (True, False), (False, True), (False, False)))
        positions = [root_position(bucket["rankings"][method], bucket["expected_root"]) for bucket in common_buckets]
        auroc, auprc = ranking_quality([w["scores"][method] for w in common if w["expected"] == "anomaly"],
                                       [w["scores"][method] for w in common if w["expected"] == "normal"])
        results[method] = {
            "available_labeled_windows": sum(window["scores"][method] is not None for window in labeled),
            "tp": tp, "fp": fp, "fn": fn, "tn": tn,
            "precision": ratio(tp, tp + fp),
            "recall": ratio(tp, tp + fn),
            "f1": ratio(2 * tp, 2 * tp + fp + fn),
            "false_alarm_rate": ratio(fp, fp + tn),
            "accuracy": ratio(tp + tn, tp + tn + fp + fn),
            "top1": ratio(sum(p is not None and p <= 1 for p in positions), len(positions)),
            "top3": ratio(sum(p is not None and p <= 3 for p in positions), len(positions)),
            "mrr": ratio(sum(1 / p for p in positions if p), len(positions)),
            "auroc": auroc, "auprc": auprc,
        }
    return {
        "labeled_windows": len(labeled),
        "common_windows": len(common),
        "labeled_root_windows": len(expected_buckets),
        "common_root_windows": len(common_buckets),
        "methods": results,
    }


MATRIX_COLUMNS = {"Prometheus": "Metrik", "OpenSearch": "Log", "Jaeger": "Trace", "All": "Hepsi"}
THRESHOLD_ROW = "Eşik kuralı"


def detection_summary(windows, scores):
    """Alarm quality of one detector on labelled windows it could score (score > 1 = alarm)."""
    pairs = [(window["expected"] == "anomaly", score) for window, score in zip(windows, scores)
             if window["expected"] in ("normal", "anomaly") and score is not None]
    tp = sum(a and s > 1 for a, s in pairs)
    fn = sum(a and s <= 1 for a, s in pairs)
    fp = sum((not a) and s > 1 for a, s in pairs)
    tn = sum((not a) and s <= 1 for a, s in pairs)
    return {"windows": len(pairs), "tp": tp, "fp": fp, "fn": fn, "tn": tn,
            "precision": ratio(tp, tp + fp), "recall": ratio(tp, tp + fn),
            "f1": ratio(2 * tp, 2 * tp + fp + fn), "false_alarm_rate": ratio(fp, fp + tn),
            "accuracy": ratio(tp + tn, tp + tn + fp + fn)}


def model_matrix(references, observed):
    """Model x data-source table. Every model is fitted on normal windows only, per source subset."""
    rows = {THRESHOLD_ROW: {}}
    for source, label in MATRIX_COLUMNS.items():
        key = "Fused" if source == "All" else source
        rows[THRESHOLD_ROW][label] = detection_summary(observed, [w["scores"].get(key) for w in observed])
    for kind in (MODEL_NAME, *EXTRA_MODELS):
        rows[kind] = {}
        for source, label in MATRIX_COLUMNS.items():
            if source == "All":
                scores = [w["scores"].get(kind) for w in observed]
            else:
                fitted = fit_models(references, model_signals, kind=kind, sources={source}, min_sources=1)
                scores = [fitted[w["service"]].score(model_signals(w)) if w["service"] in fitted else None for w in observed]
            rows[kind][label] = detection_summary(observed, scores)
    return {"columns": list(MATRIX_COLUMNS.values()), "rows": rows}


def analyze(rows, labels, normal, target, bucket_seconds, *, timing=None):
    """Deterministic for the same input. Pass a dict as `timing` to receive stage durations (ms)."""
    clock = time.perf_counter
    timing = {} if timing is None else timing
    started = clock()
    samples, spans = telemetry_features(rows, normal, target, bucket_seconds)
    windows, _ = preprocess(samples, bucket_seconds)
    timing["features_ms"] = (clock() - started) * 1000
    references, observations = [], []
    for window in windows:
        start, end = parse_time(window["window_start"]), parse_time(window["window_end"])
        if normal[0] <= start and end <= normal[1]:
            references.append(window)
        elif target[0] <= start and end <= target[1]:
            observations.append(window)

    indexed_labels = defaultdict(list)
    for item in labels:
        start, end = parse_time(item["start_at"]), parse_time(item["end_at"])
        if start is not None and end is not None and start < end:
            indexed_labels[normalize_service(item["service"])].append((start, end, item))

    step = clock()
    limits = fit_reference(references)
    presence = expected_presence(references)
    timing["threshold_fit_ms"] = (clock() - step) * 1000
    step = clock()
    models = fit_models(references, model_signals)
    timing["svm_fit_ms"] = (clock() - step) * 1000
    step = clock()
    extra = {kind: fit_models(references, model_signals, kind=kind) for kind in EXTRA_MODELS}
    timing["extra_fit_ms"] = (clock() - step) * 1000
    by_bucket = defaultdict(list)
    scored = []
    threshold_ms = svm_ms = 0.0
    for window in observations:
        step = clock()
        result = score_window(window, limits, presence)
        threshold_ms += clock() - step
        step = clock()
        model = models.get(window["service"])
        svm = model.score(model_signals(window)) if model else None
        if model and svm is None and any(item.get("signal") == ABSENCE_SIGNAL and source in model.sources
                                         for source, item in result["evidence"].items()):
            svm = 4.0  # an input source of the model vanished for a service that always had it
        result["scores"][MODEL_NAME] = svm
        absent = any(item.get("signal") == ABSENCE_SIGNAL for item in result["evidence"].values())
        for kind, kind_models in extra.items():
            other = kind_models.get(window["service"])
            value = other.score(model_signals(window)) if other else None
            if other and value is None and any(item.get("signal") == ABSENCE_SIGNAL and source in other.sources
                                               for source, item in result["evidence"].items()):
                value = 4.0
            result["scores"][kind] = value
            if kind == EXPLAINED_MODEL and other:
                explanation = other.explain(model_signals(window))
                if explanation:
                    result.setdefault("explain", {})[kind] = explanation
        svm_ms += clock() - step
        result["expected"], result["expected_root"] = label_window(window, indexed_labels)
        by_bucket[int(parse_time(result["window_start"]).timestamp())].append(result)
        scored.append(result)

    timing["threshold_score_ms"], timing["svm_score_ms"] = threshold_ms * 1000, svm_ms * 1000
    step = clock()
    edges_by_bucket = dependencies(spans)
    time_buckets = []
    for key, group in by_bucket.items():
        edges = edges_by_bucket[key]
        edge_counts = Counter((caller, callee) for caller, callee, _ in edges)
        roots = {
            normalize_service(window["expected_root"]) for window in group
            if window["expected"] == "anomaly" and window["expected_root"]
        }
        time_buckets.append({
            "window_start": group[0]["window_start"],
            "window_end": group[0]["window_end"],
            "rankings": {method: rank_services(group, method, edges) for method in ALL_METHODS},
            "assessed": {method: any(window["scores"][method] is not None
                                     and (not roots or normalize_service(window["service"]) in roots)
                                     for window in group) for method in ALL_METHODS},
            "expected_root": next(iter(roots)) if len(roots) == 1 else None,
            "edges": [
                {"caller": caller, "callee": callee, "traces": count}
                for (caller, callee), count in sorted(edge_counts.items())
            ],
        })
    timing["ranking_ms"] = (clock() - step) * 1000
    step = clock()
    evaluation = evaluate(scored, time_buckets)
    # Ablation compares source combinations only where all three sources were measured,
    # so a missing source can never make a combination look better or worse.
    complete = [window for window in scored if all(window["scores"][source] is not None for source in SOURCES)]
    ablation = evaluate(complete, time_buckets, methods=ABLATION_METHODS)
    timing["evaluation_ms"] = (clock() - step) * 1000
    step = clock()
    matrix = model_matrix(references, scored)
    timing["matrix_ms"] = (clock() - step) * 1000
    timing["total_ms"] = (clock() - started) * 1000
    for key in timing:
        timing[key] = round(timing[key], 2)
    return {
        "analysis_version": ANALYSIS_VERSION,
        "bucket_seconds": bucket_seconds,
        "minimum_reference_windows": MIN_REFERENCE_WINDOWS,
        "reference_windows": len(references),
        "services": sorted({window["service"] for window in references + observations}),
        "model": {"name": MODEL_NAME, "minimum_reference_windows": MIN_MODEL_WINDOWS,
                  "services": {service: model.describe() for service, model in models.items()}},
        "windows": scored,
        "time_buckets": time_buckets,
        "evaluation": evaluation,
        "ablation": ablation,
        "model_matrix": matrix,
    }
