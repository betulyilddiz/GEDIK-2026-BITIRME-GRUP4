import asyncio
import copy
import json
import os
import re
import sqlite3
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator
from starlette.concurrency import run_in_threadpool
from analysis import analyze
from assistant import selected_model, MODEL, AssistantQuestion, configured_key, generate_answer, summarize_analysis, provider_name, model_name
from fault_control import FaultControl
from logbrowser import run_logs, run_samples, search_logs, service_counts
from log_archive import ARCHIVE_DIR, LogArchiver, _inside, export_zip, list_files, list_runs, run_periods, summarize, tail
from logbrowser import _stored as stored_log_rows
from study import Study, create_study_tables, COLLECTION_POLICY, SCENARIO_OPTIONS, SCENARIOS, NO_FAULT, MANUAL_VARIANTS
from diagnostics import check_system
import telemetry
from experiment_queue import ExperimentQueue, create_tables as create_queue_tables, supported_variants
from report_studies import build_report, write_csv
from week5 import create_tables, fetch_snapshot, persist_snapshot, anomaly_rule
from week6 import create_week6_tables, preprocess, apply_labels, parse_time
from week7 import detect_latency_anomalies


DB_PATH = os.getenv("ROOTLENS_DB_PATH", "data/rootlens.db")
DEFAULT_TARGET = "Astronomy Shop Demo"
DEFAULT_JAEGER_URL = "http://jaeger:16686/jaeger/ui"
SOURCE_NAMES = ("Prometheus", "Jaeger", "OpenSearch")


def now():
    return datetime.now(timezone.utc).isoformat()


def connection():
    os.makedirs(os.path.dirname(DB_PATH) or ".", exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=30)
    db.row_factory = sqlite3.Row
    return db


def initialise():
    with connection() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS connections (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            name TEXT NOT NULL,
            prometheus_url TEXT NOT NULL,
            jaeger_url TEXT NOT NULL,
            logs_url TEXT NOT NULL,
            poll_seconds INTEGER NOT NULL DEFAULT 30,
            updated_at TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS observations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at TEXT NOT NULL,
            source TEXT NOT NULL,
            status TEXT NOT NULL,
            detail TEXT NOT NULL
            )"""
        )
        db.execute(
            """CREATE TABLE IF NOT EXISTS incidents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at TEXT NOT NULL,
            severity TEXT NOT NULL,
            service TEXT NOT NULL,
            title TEXT NOT NULL,
            evidence TEXT NOT NULL,
            confidence INTEGER NOT NULL
            )"""
        )
        db.execute(
            """INSERT OR IGNORE INTO connections
            (id, name, prometheus_url, jaeger_url, logs_url, poll_seconds, updated_at)
            VALUES (1, ?, ?, ?, ?, 30, ?)""",
            (
                DEFAULT_TARGET,
                os.getenv("PROMETHEUS_URL", "http://prometheus:9090"),
                os.getenv("JAEGER_URL", DEFAULT_JAEGER_URL),
                os.getenv("OPENSEARCH_URL", "http://opensearch:9200"),
                now(),
            ),
        )

        create_tables(db)
        create_week6_tables(db)
        create_study_tables(db)
        create_queue_tables(db)

        # v4 used Jaeger's root route, although Astronomy Shop serves the UI below /jaeger/ui.
        legacy = db.execute("SELECT jaeger_url FROM connections WHERE id = 1").fetchone()
        if legacy and legacy["jaeger_url"].rstrip("/") == "http://jaeger:16686":
            db.execute(
                "UPDATE connections SET jaeger_url=?, updated_at=? WHERE id=1",
                (DEFAULT_JAEGER_URL, now()),
            )


def settings():
    with connection() as db:
        return dict(db.execute("SELECT * FROM connections WHERE id = 1").fetchone())


def record(source, status, detail):
    with connection() as db:
        db.execute(
            "INSERT INTO observations (created_at, source, status, detail) VALUES (?, ?, ?, ?)",
            (now(), source, status, detail),
        )


def url(base, suffix):
    return f"{base.rstrip('/')}{suffix}"


async def collect():
    cfg = settings()
    result = {"prometheus": False, "jaeger": False, "logs": False}

    async with httpx.AsyncClient(timeout=6) as client:
        try:
            response = await client.get(
                url(cfg["prometheus_url"], "/api/v1/query"),
                params={"query": "up"},
            )
            response.raise_for_status()
            targets = len(response.json().get("data", {}).get("result", []))
            record("Prometheus", "connected", f"Metrik kaynağı erişilebilir; {targets} hedef sorgulandı.")
            result["prometheus"] = True
        except (httpx.HTTPError, ValueError) as exc:
            record("Prometheus", "unavailable", f"Metrikler sorgulanamadı: {exc}")

        try:
            response = await client.get(url(cfg["jaeger_url"], "/"))
            response.raise_for_status()
            record("Jaeger", "connected", "Trace kaynağı erişilebilir.")
            result["jaeger"] = True
        except httpx.HTTPError as exc:
            record("Jaeger", "unavailable", f"Trace kaynağına ulaşılamadı: {exc}")

        try:
            response = await client.get(url(cfg["logs_url"], "/_cat/indices"), params={"format": "json"})
            response.raise_for_status()
            record("OpenSearch", "connected", f"Log kaynağı erişilebilir; {len(response.json())} indeks bulundu.")
            result["logs"] = True
        except (httpx.HTTPError, ValueError) as exc:
            record("OpenSearch", "unavailable", f"Loglar sorgulanamadı: {exc}")

    return result


async def watcher():
    while True:
        try:
            await collect()
        except Exception:
            pass
        await asyncio.sleep(max(10, settings()["poll_seconds"]))


async def collect_study_window(start, end, trace_service):
    return await fetch_snapshot(settings(), window=(start, end), trace_service=trace_service)


async def collect_late_traces(start, end, service):
    base = await fetch_snapshot(settings(), window=(start, end), trace_service=SCENARIOS[service][1], trace_only=True)
    base["trace_query_statuses"] = {"general": base["sources"].get("Jaeger", "error")}
    if service == "cart":
        targeted = await fetch_snapshot(settings(), window=(start, end), trace_service="cart", trace_only=True,
                                        trace_operation="POST /oteldemo.CartService/EmptyCart")
        base["trace_query_statuses"]["operation"] = targeted["sources"].get("Jaeger", "error")
        base["samples"].extend(targeted["samples"])
        base["sample_limits_reached"] = sorted(set(base["sample_limits_reached"] + targeted["sample_limits_reached"]))
        if targeted["sources"].get("Jaeger") not in ("ok", "empty"):
            base["sources"]["Jaeger"] = "partial"
    return base


async def fetch_trace(trace_id):
    return await telemetry.trace_by_id(settings(), trace_id)


study = Study(connection, collect_study_window, late_collect=collect_late_traces, fetch_trace=fetch_trace)
fault_controls = FaultControl(connection, lambda run_id: study.get(run_id))
experiment_queue = ExperimentQueue(connection, study, fault_controls, settings, check_system)
log_archiver = LogArchiver(settings, runs=lambda: study.list(), get_run=study.get, stored=lambda run_id: stored_log_rows(connection, run_id))


@asynccontextmanager
async def lifespan(app):
    initialise()
    # Finished runs follow the current analysis code; collected windows stay untouched.
    reanalysis = asyncio.create_task(asyncio.to_thread(reanalyze_then_warm))
    tasks = [reanalysis, asyncio.create_task(watcher()), asyncio.create_task(study.watch()), asyncio.create_task(study.watch_late()), asyncio.create_task(fault_controls.watch()), asyncio.create_task(experiment_queue.watch()), asyncio.create_task(log_archiver.watch())]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(title="RootLens", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class ConnectionForm(BaseModel):
    name: str
    prometheus_url: str
    jaeger_url: str
    logs_url: str
    poll_seconds: int = 30


@app.get("/health")
def health():
    return {"status": "ok", "mode": "analysis-ready"}


@app.get("/connection")
def get_connection():
    return settings()


@app.put("/connection")
def update_connection(form: ConnectionForm):
    with connection() as db:
        db.execute(
            """UPDATE connections
            SET name=?, prometheus_url=?, jaeger_url=?, logs_url=?, poll_seconds=?, updated_at=?
            WHERE id=1""",
            (
                form.name.strip(),
                form.prometheus_url.strip(),
                form.jaeger_url.strip(),
                form.logs_url.strip(),
                max(10, form.poll_seconds),
                now(),
            ),
        )
    return settings()


@app.post("/collect/now")
async def collect_now():
    return await collect()


@app.get("/dashboard")
def dashboard():
    cfg = settings()
    with connection() as db:
        observations = [
            dict(row)
            for row in db.execute("SELECT * FROM observations ORDER BY id DESC LIMIT 18").fetchall()
        ]
        incidents = [
            dict(row)
            for row in db.execute("SELECT * FROM incidents ORDER BY id DESC LIMIT 20").fetchall()
        ]

    latest = {}
    for row in observations:
        latest.setdefault(row["source"], row)
    sources = [
        {
            "name": name,
            "status": latest.get(name, {}).get("status", "waiting"),
            "detail": latest.get(name, {}).get("detail", "Henüz kontrol edilmedi."),
        }
        for name in SOURCE_NAMES
    ]
    connected = sum(item["status"] == "connected" for item in sources)
    state = "healthy" if connected == len(SOURCE_NAMES) else "attention" if connected else "waiting"

    return {
        "target": cfg["name"],
        "poll_seconds": cfg["poll_seconds"],
        "state": state,
        "sources": sources,
        "incidents": incidents,
        "last_checked": observations[0]["created_at"] if observations else None,
        "mode": "analysis-ready",
        "ai": {
            "status": "available",
            "label": "Analiz yöntemi",
            "description": "One-Class SVM, normal servis pencerelerinden öğrenir ve yeni telemetrideki sapmaları işaretler.",
            "next_steps": [
                "Kural tabanlı anomali eşikleri",
                "One-Class SVM ile anomali tespiti",
                "Trace ilişkileriyle kök neden sıralaması",
            ],
        },
    }


# Week 5: live, persisted baseline dataset (independent of the dashboard UI).
@app.post("/week5/collect")
async def week5_collect():
    snapshot = await fetch_snapshot(settings())
    with connection() as db:
        run_id = persist_snapshot(db, snapshot)
    return {"run_id": run_id, **snapshot}


@app.get("/week5/samples")
def week5_samples(limit: int = 100):
    limit = min(max(limit, 1), 1000)
    with connection() as db:
        rows = db.execute("SELECT * FROM telemetry_samples ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [{**dict(r), "payload": __import__("json").loads(r["payload"])} for r in rows]


@app.get("/week5/quality")
def week5_quality():
    with connection() as db:
        total = db.execute("SELECT COUNT(*) FROM telemetry_samples").fetchone()[0]
        missing = db.execute("SELECT COUNT(*) FROM telemetry_samples WHERE service='' OR metric='' OR collected_at='' OR value IS NULL").fetchone()[0]
        by_source = [dict(r) for r in db.execute("SELECT source, COUNT(*) AS count FROM telemetry_samples GROUP BY source")]
        last_run = db.execute("SELECT * FROM collection_runs ORDER BY id DESC LIMIT 1").fetchone()
    return {"total_samples": total, "missing_required_fields": missing,
            "by_source": by_source, "last_run": dict(last_run) if last_run else None,
            "note": "Kaynak erişimi ile gerçek log/trace içeriği doğrulaması farklıdır."}


@app.get("/week5/baseline")
def week5_baseline(metric: str = "request_rate", threshold: float = 10.0, limit: int = 100):
    # Explicit threshold; demonstration only, not a trained anomaly model.
    limit = min(max(limit, 1), 1000)
    with connection() as db:
        rows = db.execute("SELECT * FROM telemetry_samples WHERE metric=? ORDER BY id DESC LIMIT ?", (metric, limit)).fetchall()
    return {"metric": metric, "threshold": threshold, "method": "fixed-threshold",
            "results": [{"service": r["service"], "collected_at": r["collected_at"],
                         "value": r["value"], **anomaly_rule(metric, r["value"], threshold)} for r in rows]}


# Week 6: cleaning, service/time alignment, explicit experiment labels.
class ExperimentLabel(BaseModel):
    start_at: str
    end_at: str
    service: str
    label: Literal['normal', 'anomaly']
    root_cause_service: Optional[str] = None
    scenario: str


@app.post('/week6/labels')
def week6_add_label(item: ExperimentLabel):
    start, end = parse_time(item.start_at), parse_time(item.end_at)
    if not start or not end or start >= end:
        raise HTTPException(422, 'Geçerli saat dilimli start_at ve end_at girin; start_at < end_at olmalı')
    if not item.service.strip() or not item.scenario.strip():
        raise HTTPException(422, 'service ve scenario boş olamaz')
    if item.label == 'normal' and item.root_cause_service:
        raise HTTPException(422, 'Normal senaryoda root_cause_service girilmemeli')
    with connection() as db:
        cursor = db.execute("""INSERT INTO experiment_labels
          (start_at, end_at, service, label, root_cause_service, scenario, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)""",
          (start.isoformat(), end.isoformat(), item.service.strip(), item.label,
           (item.root_cause_service or '').strip() or None, item.scenario.strip(), now()))
        return {'id': cursor.lastrowid, 'status': 'saved', 'note': 'Etiket deney kaydıdır; model tahmini değildir.'}


@app.get('/week6/labels')
def week6_labels():
    with connection() as db:
        return [dict(r) for r in db.execute('SELECT * FROM experiment_labels ORDER BY id DESC LIMIT 500')]


@app.get('/week6/dataset')
def week6_dataset(bucket_seconds: int = 60, limit: int = 5000):
    if not 10 <= bucket_seconds <= 3600:
        raise HTTPException(422, 'bucket_seconds 10-3600 arasında olmalı')
    if not 1 <= limit <= 20000:
        raise HTTPException(422, 'limit 1-20000 arasında olmalı')
    with connection() as db:
        # Latest observations; bounded for reproducible, responsive demo.
        rows = [dict(r) for r in db.execute('SELECT * FROM telemetry_samples ORDER BY id DESC LIMIT ?', (limit,))]
        labels = [dict(r) for r in db.execute('SELECT * FROM experiment_labels')]
    windows, stats = preprocess(rows, bucket_seconds)
    apply_labels(windows, labels)
    return {'method': 'service-and-UTC-time-window-alignment', 'bucket_seconds': bucket_seconds,
            'statistics': stats, 'windows': windows,
            'note': 'Sadece kaydedilmiş gerçek örnekler. all/unknown servisleri eşleştirmeye alınmaz. '
                    'Eksik kaynaklar açıkça belirtilir; üretilmez. Etiketler yalnızca manuel deney kayıtlarından gelir.'}


@app.get('/week6/quality')
def week6_quality(bucket_seconds: int = 60):
    data = week6_dataset(bucket_seconds=bucket_seconds)
    windows = data['windows']
    return {'statistics': data['statistics'], 'total_windows': len(windows),
            'three_source_windows': sum(len(w['sources_present']) == 3 for w in windows),
            'single_source_windows': sum(len(w['sources_present']) == 1 for w in windows),
            'unlabeled_windows': sum(w['label'] == 'unlabeled' for w in windows),
            'conflicting_label_windows': sum(w['label'] == 'conflict' for w in windows),
            'warning': 'Kaynak erişimi, gerçek log/trace olaylarının toplandığını kanıtlamaz.'}


@app.get('/week7/anomalies', summary='Compare Jaeger span latency against a normal interval')
def week7_anomalies(normal_start: str, normal_end: str, target_start: str, target_end: str):
    """Compare saved spans in two UTC-converted intervals with exclusive end times."""
    normal, target = analysis_intervals(normal_start, normal_end, target_start, target_end)
    with connection() as db:
        rows = db.execute(
            """SELECT source, service, value, payload FROM telemetry_samples
               WHERE source = 'Jaeger' AND metric = 'span_duration_ms'
               ORDER BY id DESC LIMIT 20000"""
        )
        return detect_latency_anomalies(rows, normal, target)


def analysis_intervals(normal_start, normal_end, target_start, target_end):
    reference_start, reference_end = parse_time(normal_start), parse_time(normal_end)
    analysis_start, analysis_end = parse_time(target_start), parse_time(target_end)
    if None in (reference_start, reference_end, analysis_start, analysis_end):
        raise HTTPException(422, 'Saat dilimi içeren ISO 8601 tarihleri girin.')
    if not reference_start < reference_end <= analysis_start < analysis_end:
        raise HTTPException(422, 'Normal aralık analizden önce gelmeli ve aralıklar çakışmamalı.')
    return (reference_start, reference_end), (analysis_start, analysis_end)


@app.get('/analysis/run', summary='Compare single-source and fused anomaly detection')
def run_analysis(normal_start: str, normal_end: str, target_start: str, target_end: str,
                 bucket_seconds: int = Query(60, ge=10, le=3600)):
    normal, target = analysis_intervals(normal_start, normal_end, target_start, target_end)
    with connection() as db:
        rows = [dict(row) for row in db.execute(
            """SELECT source, service, metric, value, payload, collected_at FROM telemetry_samples
               ORDER BY id DESC LIMIT 30000"""
        )]
        labels = [dict(row) for row in db.execute("SELECT * FROM experiment_labels")]
    return analyze(rows, labels, normal, target, bucket_seconds)


@app.get("/assistant/status")
def assistant_status():
    return {"configured": bool(configured_key()), "provider": provider_name(), "model": model_name()}


@app.post("/assistant/chat")
async def assistant_chat(question: AssistantQuestion):
    key = configured_key()
    if not key:
        raise HTTPException(503, "AI bağlantısı için sunucuda GEMINI_API_KEY veya OPENAI_API_KEY ayarlanmalı.")
    if question.purpose == "connection":
        return answer_payload(question, *await generate_answer(key, question, None))
    if question.study_id:
        run = await run_in_threadpool(study.get, question.study_id)
        if run is None:
            raise HTTPException(404, "Deney bulunamadı.")
        run = with_source_models(run)
        result = run["result"]
        selected = question.window_start or (result["time_buckets"][-1]["window_start"] if result and result["time_buckets"] else None)
        evidence = {
            "measurements": summarize_analysis(result, question.method, selected),
            "phase": run["phase"],
            "late_arrivals": run.get("late_arrivals"),
            "collected_windows": sum(bool(w["collection"]) for w in run["windows"]),
            "planned_windows": len(run["windows"]),
            "controlled_test": True,
            "scenario": scenario_evidence(run),
            "operation_coverage": [{"window_start": w.get("start"), "stage": w.get("stage"),
                                    "audit": (w.get("collection") or {}).get("operation_audit")}
                                   for w in run["windows"] if w.get("stage") in ("control", "fault")],
            "explanation": "Arıza operatör onayıyla kontrollü uygulanır. Etiket, ölçüm tabanlı tahmini değerlendirmek içindir; model girdisi değildir.",
        }
    else:
        result = await run_in_threadpool(run_analysis, **question.analysis.model_dump()) if question.analysis else None
        evidence = summarize_analysis(result, question.method, question.window_start)
    return answer_payload(question, *await generate_answer(key, question, evidence))


def scenario_evidence(run):
    """What was injected and how it is undone, specific to the variant (never another variant's tool)."""
    options = run.get("scenario") or {}
    variant = (run.get("configuration") or {}).get("fault_variant")
    note = (options.get("variant_notes") or {}).get(variant)
    manual = variant in MANUAL_VARIANTS
    return {"target_service": run.get("service"), "variant": variant,
            "controlled": run.get("service") != NO_FAULT,
            "flag": None if manual else run.get("flag"),
            "mechanism": note or (f"Astronomy feature flag {run.get('flag')} = {run.get('flag_value', variant)}" if run.get("flag") else "Arıza uygulanmadı"),
            "description": options.get("description")}


def answer_payload(question, text, used_model):
    payload = {"text": text, "model": used_model}
    requested = selected_model(question)
    if requested != used_model:
        payload["requested_model"] = requested
    return payload



class StudyExperiment(BaseModel):
    service: Literal["payment", "cart", "ad", "shipping", "normal"]
    fault_variant: str | None = None
    load_profile: Literal["normal", "high"] = "normal"
    operator_note: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def validate_variant(self):
        self.fault_variant = self.fault_variant or SCENARIO_OPTIONS[self.service]["default"]
        if self.fault_variant not in SCENARIO_OPTIONS[self.service]["variants"]:
            raise ValueError("Seçilen servis bu arıza ayarını desteklemiyor.")
        return self


@app.get("/study/options")
def study_options():
    return SCENARIO_OPTIONS


# The operation each rate fault acts on, and the share of its requests that fail.
FAULT_TARGETS = {
    "payment": ("oteldemo.PaymentService/Charge", "ödeme isteği"),
    "cart": ("POST /oteldemo.CartService/EmptyCart", "sepet boşaltma isteği"),
    "ad": ("oteldemo.AdService/GetAds", "reklam isteği"),
}
FAULT_SHARE = {("payment", "unreachable"): 1.0, ("ad", "on"): .10}


@app.get("/study/fault-impact")
async def study_fault_impact(service: str, variant: str):
    """How many real requests the chosen fault touches: measured request rate of the target operation x fault duration x failing share."""
    from study import FAULT_WINDOWS, WINDOW
    target = FAULT_TARGETS.get(service)
    share = FAULT_SHARE.get((service, variant), RATE_VARIANTS.get(variant) if service in ("payment", "cart") else None)
    if not target or share is None:
        return {"countable": False}
    rate = await telemetry.operation_rate(settings(), service, target[0])
    minutes = FAULT_WINDOWS * WINDOW.total_seconds() / 60
    if rate is None:
        return {"countable": False}
    requests = rate * minutes * 60
    return {"countable": True, "noun": target[1], "operation": target[0], "per_minute": rate * 60, "fault_minutes": minutes,
            "requests": requests, "share": share, "affected": requests * share}


@app.get("/system/check")
async def system_check(service: Literal["payment", "cart", "ad", "shipping", "normal"] = "payment"):
    return await check_system(settings(), os.getenv("FEATURE_URL", "http://frontend-proxy:8080/feature"), service=service)


_pooled_cache = {}


def reanalyze_then_warm():
    """Startup: bring finished runs up to the current analysis, then pre-build the pooled tables."""
    study.reanalyze_all()
    for name, build in (("report", _study_report), ("sources", _study_sources)):
        try:
            cached(name, build)
        except HTTPException:
            pass  # no finished runs yet


def cached(name, build):
    """Pooled tables re-read every run; reuse the last answer until the stored data changes."""
    key = study.fingerprint()
    hit = _pooled_cache.get(name)
    if hit and hit[0] == key:
        return hit[1]
    value = build()
    _pooled_cache[name] = (key, value)
    return value


@app.get("/study/sources")
def study_sources():
    return cached("sources", _study_sources)


SOURCE_MODELS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kaynak_modelleri.json")


_source_models_cache = {"mtime": None, "data": None}


def load_source_models():
    """The study file, re-read only when it changes on disk."""
    if not os.path.exists(SOURCE_MODELS_FILE):
        return None
    mtime = os.path.getmtime(SOURCE_MODELS_FILE)
    if _source_models_cache["mtime"] != mtime:
        with open(SOURCE_MODELS_FILE, encoding="utf-8") as handle:
            _source_models_cache.update(mtime=mtime, data=json.load(handle))
    return _source_models_cache["data"]


@app.get("/study/source-models")
def study_source_models():
    """Five methods (SVM, Random Forest, XGBoost, LSTM, Ensemble), each on metric, log, trace and all three, evaluated offline with
    leave-one-experiment-out by rootlens/tools/model_karsilastirma.py on the valid experiments."""
    data = load_source_models()
    if data is None:
        return {"available": False}
    return {"available": True, **{k: v for k, v in data.items() if k != "per_run"},
            "per_run": {run_id: {model: {k: v for k, v in item.items() if k != "scores"} for model, item in models.items()}
                        for run_id, models in (data.get("per_run") or {}).items()}}


SUMMARY_KEYS = ("windows", "tp", "fp", "fn", "tn", "precision", "recall", "f1", "false_alarm_rate", "accuracy", "top1", "root_minutes", "top1_hits", "top3_hits")


def with_source_models(run):
    """Adds the per-source models' minute scores to a run's result, in the same shape as the analyzer's own
    models: window score > 1 = alarm, one ranking per minute (all scored services, highest root-cause score first),
    and the run's confusion counts. Runs that were not part of the study are returned unchanged."""
    data = load_source_models()
    result = run.get("result") if run else None
    mine = ((data or {}).get("per_run") or {}).get(run.get("id")) if result else None
    if not mine:
        return run
    result = copy.deepcopy(result)
    evaluation = result.setdefault("evaluation", {}).setdefault("methods", {})
    for model in data.get("models", {}):
        item = mine.get(model) or {}
        if not item.get("scores"):
            continue
        lookup = {(service, start): (alarm, rank) for service, start, alarm, rank in item["scores"]}
        for window in result.get("windows", []):
            hit = lookup.get((window["service"], window["window_start"]))
            if hit:
                window.setdefault("scores", {})[model] = hit[0] * 2  # unrounded: alarm when > 1
        by_minute = defaultdict(list)
        for (service, start), (alarm, rank) in lookup.items():
            by_minute[start].append({"service": service, "score": alarm * 2, "rank_score": rank, "tie_strength": 0.0})
        for bucket in result.get("time_buckets", []):
            ranked = sorted(by_minute.get(bucket["window_start"], []), key=lambda c: (-c["rank_score"], c["service"]))
            for index, candidate in enumerate(ranked):
                candidate["role"] = "root_candidate" if index == 0 else ("anomalous" if candidate["score"] > 1 else None)
            bucket.setdefault("rankings", {})[model] = ranked
            bucket.setdefault("assessed", {})[model] = bool(ranked)
        summary = {key: item.get(key) for key in SUMMARY_KEYS}
        summary["top3"] = item["top3_hits"] / item["root_minutes"] if item.get("root_minutes") else None
        evaluation[model] = summary
    return {**run, "result": result}


def pool_exclusion(run):
    """Why a finished experiment does not enter the pooled numbers, or None. One rule for every number on the success page."""
    if (run.get("late_arrivals") or {}).get("state") in ("pending", "partial"):
        return "Geç trace kontrolü bekliyor veya eksik"
    if {(w["collection"] or {}).get("policy", "legacy") for w in run["windows"]} != {COLLECTION_POLICY}:
        return "Farklı veri toplama politikası"
    if run["service"] != NO_FAULT:
        validity = fault_stats(run)
        if validity["effective"] is False:
            return validity["invalid_reason"]
    return None


def _study_sources():
    """Pooled over all finished fault experiments: how well each data source works alone and combined."""
    pooled, runs, by_run, excluded = {}, 0, [], []
    for entry in study.list(limit=201)[:200]:
        if entry["phase"] != "complete" or entry["service"] == NO_FAULT:
            continue
        full = study.get(entry["id"])
        matrix = ((full.get("result") or {}).get("model_matrix"))
        if not matrix:
            continue
        reason = pool_exclusion(full)
        if reason:
            excluded.append({"id": entry["id"], "service": entry["service"], "fault_variant": entry.get("fault_variant"),
                             "started_at": entry.get("started_at"), "reason": reason})
            continue
        runs += 1
        # Every pooled number can be traced back to these per-experiment counts.
        by_run.append({"id": entry["id"], "service": entry["service"], "fault_variant": entry.get("fault_variant"),
                       "started_at": entry.get("started_at"), "rows": matrix["rows"],
                       "methods": {name: {k: v for k, v in item.items() if k in ("tp", "fp", "fn", "tn", "top1", "top3", "detection_seconds", "mrr")}
                                   for name, item in ((full["result"].get("evaluation") or {}).get("methods") or {}).items() if isinstance(item, dict)}})
        for model, columns in matrix["rows"].items():
            for column, value in columns.items():
                cell = pooled.setdefault(model, {}).setdefault(column, {"tp": 0, "fp": 0, "fn": 0, "tn": 0})
                for key in cell:
                    cell[key] += value[key]
    def share(a, b):
        return a / b if b else None
    rows = {model: {column: {**cell, "recall": share(cell["tp"], cell["tp"] + cell["fn"]),
                              "false_alarm_rate": share(cell["fp"], cell["fp"] + cell["tn"]),
                              "precision": share(cell["tp"], cell["tp"] + cell["fp"]),
                              "accuracy": share(cell["tp"] + cell["tn"], sum(cell.values())),
                              "f1": share(2 * cell["tp"], 2 * cell["tp"] + cell["fp"] + cell["fn"])}
                    for column, cell in columns.items()} for model, columns in pooled.items()}
    return {"runs": runs, "columns": ["Metrik", "Log", "Trace", "Hepsi"], "rows": rows, "by_run": by_run, "excluded_runs": excluded}


@app.get("/study/report")
def study_report(format: Literal["json", "csv"] = "json"):
    report = cached("report", _study_report)
    if format == "csv":
        import tempfile
        from pathlib import Path
        from fastapi.responses import Response
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "report.csv"
            write_csv(path, report)
            content = path.read_bytes()
        return Response(content, media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="rootlens-comparison.csv"'})
    return JSONResponse(report, headers={"Content-Disposition": 'attachment; filename="rootlens-report.json"'})


def _study_report():
    entries = study.list(limit=201)
    included, excluded = [], []
    for entry in entries[:200]:
        if entry["phase"] != "complete":
            continue
        run = study.get(entry["id"])
        reason = pool_exclusion(run)
        if reason:
            excluded.append({"id": run["id"], "reason": reason})
        else:
            included.append(run)
    if not included:
        raise HTTPException(422, "Bu sürümde rapora uygun deney yok. Deneyin ve geç kayıt kontrolünün tamamlanması gerekiyor.")
    try:
        report = build_report(included)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    report["excluded_runs"] = excluded
    report["history_limit"] = 200
    report["history_truncated"] = len(entries) > 200
    return report


@app.get("/study/runs")
def study_runs():
    return study.list()


@app.post("/study/runs", status_code=201)
def start_study(item: StudyExperiment):
    run = study.start(**item.model_dump())
    if run is None:
        raise HTTPException(409, "Önce açık deneyi tamamlayın veya durdurun.")
    return run


@app.get("/study/runs/{run_id}")
def get_study(run_id: str):
    run = study.get(run_id)
    if run is None:
        raise HTTPException(404, "Deney bulunamadı.")
    return with_source_models(run)


@app.post("/study/runs/{run_id}/fault")
def mark_study_fault(run_id: str):
    current = study.get(run_id)
    if current is None or current["phase"] != "ready":
        raise HTTPException(409, "Arıza kaydı için normal çalışma ölçümü tamamlanmalı.")
    if current.get("integrity", {}).get("expired"):
        raise HTTPException(409, current["integrity"]["reason"])
    result = current.get("result") or {}
    has_model = current["service"] == NO_FAULT or result.get("model", {}).get("services", {}).get(current["service"])
    if not has_model or not result.get("evaluation", {}).get("common_windows"):
        raise HTTPException(422, "Normal ölçümde karşılaştırmaya yeterli ortak veri yok. Arızayı açmadan veri kontrolünü inceleyip yeni deney başlatın.")
    run = study.fault(run_id)
    if run is None:
        raise HTTPException(409, "Arıza kaydı için normal çalışma ölçümü tamamlanmalı.")
    return run


@app.post("/study/runs/{run_id}/apply-fault")
async def apply_study_fault(run_id: str):
    return await fault_controls.apply(run_id, study.fault)


@app.post("/study/runs/{run_id}/stop")
async def stop_study(run_id: str):
    run = study.cancel(run_id)
    if run is None:
        raise HTTPException(409, "Durdurulabilecek açık deney bulunamadı.")
    await fault_controls.cleanup()
    return study.get(run_id)


class QueueSpec(BaseModel):
    service: str
    fault_variant: str
    repeats: int = Field(1, ge=1, le=20)
    load_profile: Literal["normal", "high"] = "normal"


class QueueRequest(BaseModel):
    scope: Literal["selected", "all"] = "selected"
    items: list[QueueSpec] = []
    repeats: int = Field(3, ge=1, le=20)  # used when scope == "all"


@app.get("/queue")
def queue_status():
    """Queue items, counters, progress and the estimated remaining time."""
    automatic, manual = supported_variants()
    return {**experiment_queue.summary(), "supported": [{"service": s, "fault_variant": v} for s, v in automatic],
            "manual_only": [{"service": s, "fault_variant": v} for s, v in manual]}


@app.post("/queue", status_code=201)
def queue_add(request: QueueRequest):
    if request.scope == "all":
        automatic, _ = supported_variants()
        specs = [{"service": s, "fault_variant": v, "repeats": request.repeats} for s, v in automatic]
    else:
        specs = [item.model_dump() for item in request.items]
    if not specs:
        raise HTTPException(422, "Kuyruğa eklenecek deney seçilmedi.")
    try:
        return {"batch_id": experiment_queue.add(specs)}
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@app.post("/queue/pause")
def queue_pause():
    experiment_queue.pause()
    return experiment_queue.summary()


@app.post("/queue/resume")
def queue_resume():
    experiment_queue.resume()
    return experiment_queue.summary()


@app.post("/queue/stop")
async def queue_stop():
    await experiment_queue.stop()
    return experiment_queue.summary()


@app.get("/study/runs/{run_id}/logs")
async def study_logs(run_id: str, service: str = "", group: Literal["all", "healthy", "fault"] = "all",
                     minute: str = "", problems: bool = False, limit: int = Query(200, ge=1, le=1000)):
    """Real log lines of one experiment: stored with it, or read live from OpenSearch for older runs."""
    run = study.get(run_id)
    if run is None:
        raise HTTPException(404, "Deney bulunamadı.")
    return await run_logs(run, connection, settings(), service=service, group=group, minute=minute,
                          problems=problems, limit=limit)


def _range(start, end, minutes):
    """Time range of a log query: explicit ISO times, otherwise the last N minutes."""
    stop = parse_time(end) if end else datetime.now(timezone.utc) + timedelta(minutes=1)
    begin = parse_time(start) if start else stop - timedelta(minutes=minutes)
    if stop is None or begin is None or begin >= stop:
        raise HTTPException(422, "Başlangıç ve bitiş saatini ISO 8601 biçiminde, başlangıç bitişten önce olacak şekilde girin.")
    if stop - begin > timedelta(days=31):
        raise HTTPException(422, "En fazla 31 günlük aralık sorgulanabilir.")
    return begin, stop


@app.get("/logs")
async def logs_search(service: str = "", level: Literal["all", "problems", "error", "warn", "info"] = "all", q: str = "",
                      start: str = "", end: str = "", minutes: int = Query(15, ge=1, le=44640),
                      limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0, le=9999)):
    """Search the log lines OpenSearch holds (all services, any time range, newest first)."""
    begin, stop = _range(start, end, minutes)
    try:
        return await search_logs(settings(), start=begin, end=stop, service=service, level=level, text=q, limit=limit, offset=offset)
    except (httpx.HTTPError, ValueError, KeyError) as error:
        raise HTTPException(502, f"OpenSearch'e ulaşılamadı: {error}") from error


@app.get("/logs/archive")
def logs_archive():
    """Where the continuous log files are written and how far they reach."""
    return log_archiver.status()


@app.get("/logs/files")
def logs_files():
    """The daily log files on disk, for the dashboard's file list."""
    return {"folder": "rootlens/log_kayitlari", "keep_days": log_archiver.status()["keep_days"], "until": log_archiver.status()["until"],
            "files": list_files(log_archiver.root)}


@app.get("/logs/runs")
def logs_runs():
    """Experiment log folders: one per finished experiment, normal and fault period apart."""
    return {"runs": list_runs(log_archiver.root)}


@app.get("/logs/files/view")
def logs_file_view(path: str, limit: int = Query(200, ge=1, le=2000), q: str = ""):
    """The newest lines of one log file, unchanged."""
    data = tail(log_archiver.root, path, limit, q)
    if data is None:
        raise HTTPException(404, "Log dosyası bulunamadı.")
    return data


@app.get("/logs/files/summary")
def logs_file_summary(path: str):
    """Distinct messages of one log file with their counts; the original text of each is kept as an example."""
    data = summarize(log_archiver.root, path)
    if data is None:
        raise HTTPException(404, "Log dosyası bulunamadı.")
    return data


@app.get("/logs/files/download")
def logs_file_download(path: str):
    target = _inside(log_archiver.root, path)
    if target is None:
        raise HTTPException(404, "Log dosyası bulunamadı.")
    from fastapi.responses import FileResponse
    return FileResponse(target, media_type="text/plain; charset=utf-8", filename=path.replace("/", "_"))


@app.get("/logs/export")
async def logs_export(run_id: str = "", start: str = "", end: str = "", minutes: int = Query(60, ge=1, le=1440)):
    """Original log lines as a zip: payment vs other services, healthy (INFO) vs unhealthy (WARN/ERROR).

    With run_id the zip has a folder for the experiment's normal period and one for its fault period.
    """
    if run_id:
        run = study.get(run_id)
        if run is None:
            raise HTTPException(404, "Deney bulunamadı.")
        periods = run_periods(run)
        if not periods:
            raise HTTPException(422, "Bu deneyde ölçülmüş dakika yok.")
        title = f"RootLens log dışa aktarımı · deney {run_id} ({run['service']} · {run.get('fault_variant') or ''})"
        name = f"rootlens-loglar-deney-{run_id[:8]}.zip"
    else:
        begin, stop = _range(start, end, minutes)
        if stop - begin > timedelta(days=1):
            raise HTTPException(422, "Dışa aktarma için en fazla 1 günlük aralık seçin.")
        periods = {"": (begin, stop)}
        title = f"RootLens log dışa aktarımı · {begin.isoformat()} – {stop.isoformat()}"
        name = f"rootlens-loglar-{begin.strftime('%Y%m%d-%H%M')}.zip"
    try:
        data, _counts = await export_zip(settings(), periods, title)
    except (httpx.HTTPError, ValueError, KeyError) as error:
        raise HTTPException(502, f"OpenSearch'e ulaşılamadı: {error}") from error
    from fastapi.responses import Response
    return Response(data, media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.get("/telemetry/overview")
async def telemetry_overview():
    """Real services, real dependency edges and live request/error rates; unreachable sources are reported."""
    cfg = settings()

    async def log_counts():
        end = datetime.now(timezone.utc)
        counts = await service_counts(cfg, start=end - timedelta(minutes=15), end=end)
        return {name: value["total"] for name, value in counts["services"].items()}

    return await telemetry.overview(cfg, log_counts)


@app.get("/telemetry/service/{service}/metrics")
async def telemetry_metrics(service: str, minutes: int = Query(30, ge=5, le=360)):
    try:
        return await telemetry.service_metrics(settings(), service, minutes)
    except httpx.HTTPError as error:
        raise HTTPException(502, f"Prometheus'a ulaşılamadı: {error}") from error


@app.get("/telemetry/trace/{trace_id}")
async def telemetry_trace(trace_id: str):
    """One real trace with its steps; 404 with a plain reason when Jaeger no longer has it."""
    if not re.fullmatch(r"[0-9a-fA-F]{16,32}", trace_id):
        raise HTTPException(422, "İz numarası 16-32 haneli onaltılık sayı olmalı.")
    try:
        trace = await telemetry.trace_by_id(settings(), trace_id.lower())
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(502, f"Jaeger'a ulaşılamadı: {error}") from error
    if trace is not None:
        return {**trace, "found": True, "source": "jaeger"}
    saved = study.saved_trace(trace_id.lower())
    if saved is not None:
        return {**saved, "found": True, "source": "saved"}
    partial = study.partial_trace(trace_id.lower())
    if partial:
        recorded = telemetry.trace_from_steps(trace_id.lower(), partial)
        if recorded:
            return {**recorded, "found": True, "source": "recorded"}
    # A trace that is gone is an ordinary answer, not an error: 200 with found=false.
    return {"found": False, "trace_id": trace_id.lower(),
            "message": "Bu iz Jaeger'da artık yok ve RootLens da saklamamış. Jaeger izleri yalnız bellekte tutar ve eski izleri siler; RootLens yeni deneylerde izleri saklıyor."}


@app.get("/telemetry/service/{service}/traces")
async def telemetry_traces(service: str, minutes: int = Query(15, ge=1, le=120), limit: int = Query(15, ge=1, le=50),
                           only_failed: bool = False):
    try:
        return await telemetry.service_traces(settings(), service, minutes, limit, only_failed)
    except (httpx.HTTPError, ValueError) as error:
        raise HTTPException(502, f"Jaeger'a ulaşılamadı: {error}") from error


@app.get("/logs/services")
async def logs_services(start: str = "", end: str = "", minutes: int = Query(15, ge=1, le=44640)):
    """How many log lines (and warnings/errors) each service wrote in the range."""
    begin, stop = _range(start, end, minutes)
    try:
        return await service_counts(settings(), start=begin, end=stop)
    except (httpx.HTTPError, ValueError, KeyError) as error:
        raise HTTPException(502, f"OpenSearch'e ulaşılamadı: {error}") from error


RATE_VARIANTS = {"1%": .01, "5%": .05, "10%": .10, "25%": .25, "50%": .50, "75%": .75, "90%": .90, "100%": 1.0}
MIN_REQUESTS_TO_JUDGE = 20


def fault_stats(run):
    """Configured vs observed fault rate (target-operation spans and their errors per minute, from the stored audit).

    `effective` is a label-validity rule fixed in advance, never looked at with model scores: a rate fault of 25% or more
    that produced no failed request at all among at least 20 observed requests was not actually active, so its fault
    minutes are not real fault minutes. None means the audit cannot tell.
    """
    configured = RATE_VARIANTS.get((run.get("configuration") or {}).get("fault_variant"))
    minutes, totals = [], {"fault": [0, 0], "control": [0, 0]}
    for window in run["windows"]:
        audit = (window.get("collection") or {}).get("operation_audit") or {}
        if window.get("stage") not in totals or audit.get("state") != "observed":
            continue
        calls, errors = audit["observed_server_spans"], audit["error_server_spans"]
        totals[window["stage"]][0] += calls
        totals[window["stage"]][1] += errors
        minutes.append({"start": window.get("start"), "stage": window["stage"], "requests": calls, "failed": errors,
                        "success": calls - errors, "observed_rate": errors / calls if calls else None})

    def rate(pair):
        return pair[1] / pair[0] if pair[0] else None
    effective, reason = None, ""
    fault_states = [((window.get("collection") or {}).get("operation_audit") or {}).get("state") for window in run["windows"] if window.get("stage") == "fault"]
    if configured is not None and configured >= .25 and totals["fault"][0] >= MIN_REQUESTS_TO_JUDGE:
        effective = totals["fault"][1] > 0
        if not effective:
            reason = f"Ayarlanan hata oranı %{round(configured * 100)} ama {totals['fault'][0]} istekte hiç hata görülmedi; arıza etkili olmadı."
    elif configured is not None and configured >= .25 and fault_states and all(state == "not_observed" for state in fault_states):
        # The target operation never appeared during the fault minutes, so the fault was never exercised (for example no orders at all).
        effective = False
        reason = f"Ayarlanan hata oranı %{round(configured * 100)} ama hedef işlem arıza döneminde hiç gözlenmedi; arızanın uygulandığı doğrulanamadı."
    return {"service": run["service"], "operation": next((((w.get("collection") or {}).get("operation_audit") or {}).get("expected_operation") for w in run["windows"] if (w.get("collection") or {}).get("operation_audit")), None),
            "configured_rate": configured, "observed_rate": rate(totals["fault"]), "control_rate": rate(totals["control"]),
            "requests": totals["fault"][0], "failed": totals["fault"][1], "success": totals["fault"][0] - totals["fault"][1],
            "effective": effective, "invalid_reason": reason, "minutes": minutes,
            "note": "Gözlenen oran, Jaeger'a ulaşan hedef işlem izlerinden hesaplanır; örnekleme yüzünden toplam istek sayısından küçük olabilir."}


@app.get("/study/runs/{run_id}/fault-stats")
def study_fault_stats(run_id: str):
    run = study.get(run_id)
    if run is None:
        raise HTTPException(404, "Deney bulunamadı.")
    return fault_stats(run)


@app.get("/study/runs/{run_id}/samples")
def study_samples(run_id: str, source: Literal["Jaeger", "Prometheus"], service: str = "",
                  group: Literal["all", "healthy", "fault"] = "all", limit: int = Query(100, ge=1, le=500)):
    """Traces or metrics saved with an experiment, split into healthy and fault minutes."""
    run = study.get(run_id)
    if run is None:
        raise HTTPException(404, "Deney bulunamadı.")
    return run_samples(run, connection, source=source, service=service, group=group, limit=limit)


@app.get("/study/runs/{run_id}/export")
def export_study(run_id: str):
    data = study.export(run_id)
    if data is None:
        raise HTTPException(404, "Tamamlanmış veya durdurulmuş deney bulunamadı.")
    return JSONResponse(data, headers={"Content-Disposition": f'attachment; filename="rootlens-{run_id}.json"'})
