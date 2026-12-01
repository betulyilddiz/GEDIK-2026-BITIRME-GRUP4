"""Persistent, time-aligned Astronomy Shop experiments over real source APIs."""

import asyncio
import json
import logging
import math
from collections import Counter
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from analysis import ALL_METHODS, ANALYSIS_VERSION, analyze
from evidence import safe_span_metadata, operation_audit
from logbrowser import clean_document
import late_arrivals
from week6 import get_event_time, normalize_service

WINDOW = timedelta(minutes=1)
REFERENCE_WINDOWS = 6
FAULT_WINDOWS = 3
INGESTION_GRACE = timedelta(seconds=20)
WASHOUT = timedelta(minutes=2)  # Prometheus rate() looks back two minutes.
ACTIVE = ("baseline", "ready", "fault")
SCENARIOS = {"payment": ("paymentFailure", "checkout"), "cart": ("cartFailure", "cart"),
             "ad": ("adFailure", "ad"), "shipping": ("intlShippingSlowdown", "checkout"),
             "normal": (None, "checkout")}
# Variants the operator applies outside Astronomy's feature flags (then marks them in RootLens).
MANUAL_VARIANTS = {"latency"}
# Variants that use a different built-in Astronomy flag than the scenario's default: (flag, value).
VARIANT_FLAGS = {"unreachable": ("paymentUnreachable", "on"), "highcpu": ("adHighCpu", "on")}
NO_FAULT = "normal"
SCENARIO_OPTIONS = {
    "payment": {"title": "Ödeme", "variants": {"25%": "4 ödemeden 1'i reddedilir", "50%": "Ödemelerin yarısı reddedilir", "100%": "Hiçbir ödeme yapılamaz", "latency": "Ödeme çok yavaşlar (elle)", "unreachable": "Ödeme servisi çöker"}, "default": "100%", "description": "Ödeme çağrılarında kontrollü hata, yavaşlatma veya erişilemezlik.", "variant_notes": {"unreachable": "Astronomy paymentUnreachable=on: checkout ödeme servisine ulaşamaz; ödeme servisine istek gelmez (çökmüş servis gibi). Kapatmak için paymentUnreachable=off.","latency": "Ödeme konteynerinden çıkan paketlere tc netem ile 500 ms ağ gecikmesi eklenir (ODEME-YAVASLAT.cmd). Bayrak değişmez; ODEME-NORMAL.cmd gecikmeyi kaldırır."}},
    "cart": {"title": "Sepet", "variants": {"25%": "Sepet boşaltma 4'te 1 başarısız", "50%": "Sepet boşaltmanın yarısı başarısız", "100%": "Sepet hiç boşaltılamaz"}, "default": "100%", "description": "Arıza yalnız EmptyCart (sepeti boşaltma) işlemine uygulanır. Sepeti görüntüleme ve ürün ekleme aynı arıza kapsamına girmez."},
    "ad": {"title": "Reklam", "variants": {"on": "Reklam arada hata verir (~%10)", "highcpu": "Reklam servisi aşırı yüklenir (CPU)"}, "default": "on", "description": "Reklam servisinde kontrollü hata veya CPU darboğazı.", "variant_notes": {"on": "Astronomy adFailure=on: çağrıların yaklaşık %10'u hata verir; her aralıkta hata garantisi yoktur.", "highcpu": "Astronomy adHighCpu=on: reklam servisi yoğun CPU kullanır, yanıtlar yavaşlar. Kapatmak için adHighCpu=off."}},
    "normal": {"title": "Normal çalışma", "variants": {"none": "Arıza uygulanmaz"}, "default": "none", "description": "Aynı ölçüm akışı arıza açılmadan izlenir. Tüm servisler normal kabul edilir; yanlış alarm oranını ölçer."},
    "shipping": {"title": "Kargo", "variants": {"5sec": "Kargo 5 saniye gecikir", "10sec": "Kargo 10 saniye gecikir"}, "default": "5sec", "description": "Yalnız ABD dışı adreslere gönderimde gecikme uygulanır. Yük üretecinde bu trafik yoksa arıza gözlenmeyebilir."},
}
LOGGER = logging.getLogger(__name__)
COLLECTION_POLICY = "spanmetrics_empty_trace_aware_v6"
LABEL_PROTOCOL = "control_all_services_normal_fault_target_only_v2"
MAX_READY_AGE = timedelta(minutes=15)
MAX_ACTIVE_AGE = timedelta(hours=1)


def utc_now():
    return datetime.now(timezone.utc)


def next_minute(moment):
    return datetime.fromtimestamp(math.ceil(moment.timestamp() / 60) * 60, tz=timezone.utc)


def create_study_tables(db):
    late_arrivals.create_tables(db)
    db.executescript("""
        CREATE TABLE IF NOT EXISTS study_runs (
            id TEXT PRIMARY KEY, service TEXT NOT NULL, started_at TEXT NOT NULL,
            reference_start TEXT NOT NULL, phase TEXT NOT NULL,
            fault_marked_at TEXT, fault_start TEXT, completed_at TEXT,
            result TEXT, detection TEXT NOT NULL DEFAULT '{}'
        );
        CREATE UNIQUE INDEX IF NOT EXISTS study_one_active ON study_runs ((1))
            WHERE phase IN ('baseline', 'ready', 'fault');
        CREATE TABLE IF NOT EXISTS study_controls (
            run_id TEXT PRIMARY KEY, flag TEXT NOT NULL, original_variant TEXT NOT NULL,
            applied_variant TEXT NOT NULL, state TEXT NOT NULL, last_error TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS study_windows (
            run_id TEXT NOT NULL, window_start TEXT NOT NULL, snapshot TEXT NOT NULL,
            PRIMARY KEY (run_id, window_start)
        );
        CREATE TABLE IF NOT EXISTS trace_store (
            trace_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, saved_at TEXT NOT NULL, trace TEXT NOT NULL
        );
    """)
    columns = {row[1] for row in db.execute("PRAGMA table_info(study_runs)")}
    if "configuration" not in columns:
        db.execute("ALTER TABLE study_runs ADD COLUMN configuration TEXT NOT NULL DEFAULT '{}'")


def schedule(run):
    reference = datetime.fromisoformat(run["reference_start"])
    normal_end = reference + REFERENCE_WINDOWS * WINDOW
    fault = datetime.fromisoformat(run["fault_start"]) if run["fault_start"] else None
    windows = [(reference + i * WINDOW, "reference") for i in range(REFERENCE_WINDOWS)]
    windows.append((normal_end, "control"))
    if fault:
        windows.extend((fault + i * WINDOW, "fault") for i in range(FAULT_WINDOWS))
    return windows


def run_flag(service, variant):
    """Astronomy flag and the value written for this variant."""
    if variant in VARIANT_FLAGS:
        return VARIANT_FLAGS[variant]
    return SCENARIOS[service][0], variant


def read_run(run, snapshots, now=None):
    _, trace_service = SCENARIOS[run["service"]]
    windows = [{
        "start": start.isoformat(), "stage": stage,
        "collection": snapshots.get(start.isoformat()),
    } for start, stage in schedule(run)]
    configuration = json.loads(run["configuration"]) if "configuration" in run.keys() else {}
    now = now or utc_now()
    policies = {snapshot.get("policy", "legacy") for snapshot in snapshots.values()}
    reference_end = datetime.fromisoformat(run["reference_start"]) + (REFERENCE_WINDOWS + 1) * WINDOW
    expired = run["phase"] in ACTIVE and (
        (run["phase"] == "ready" and now - reference_end > MAX_READY_AGE)
        or (run["phase"] in ("baseline", "fault") and now - datetime.fromisoformat(run["started_at"]) > MAX_ACTIVE_AGE)
        or bool(policies - {COLLECTION_POLICY}))
    return {
        "scenario": SCENARIO_OPTIONS[run["service"]],
        "integrity": {"expired": expired, "reason": "Bu deneyin referansı eski veya farklı sürümle toplanmış. Kaydı koruyarak kapatıp yeni ölçüm başlat." if expired else "", "policies": sorted(policies)},
        "configuration": {"fault_variant": "100%", "load_profile": "normal", "operator_note": "", **configuration},
        "id": run["id"], "service": run["service"], "trace_service": trace_service,
        "flag": run_flag(run["service"], {"fault_variant": "100%", **configuration}["fault_variant"])[0],
        "flag_value": run_flag(run["service"], {"fault_variant": "100%", **configuration}["fault_variant"])[1],
        "phase": run["phase"], "started_at": run["started_at"],
        "fault_marked_at": run["fault_marked_at"], "fault_start": run["fault_start"],
        "completed_at": run["completed_at"], "window_seconds": int(WINDOW.total_seconds()),
        "ingestion_grace_seconds": int(INGESTION_GRACE.total_seconds()),
        "washout_seconds": int(WASHOUT.total_seconds()),
        "windows": windows, "result": json.loads(run["result"]) if run["result"] else None,
        "detection_seconds": json.loads(run["detection"]),
    }


def window_rows(snapshot, start):
    rows = []
    for sample in snapshot["samples"]:
        row = {**sample, "collected_at": snapshot["collected_at"]}
        stamp = get_event_time(row)
        if stamp is not None and start <= stamp < start + WINDOW:
            payload = row["payload"]
            if row["source"] == "OpenSearch":
                # Keep the severity (used by the analysis) plus the log text and a few safe fields (shown to people).
                payload = {"index": payload.get("index"), "id": payload.get("id"),
                           "document": clean_document(payload["document"])}
            elif row["source"] == "Jaeger":
                keys = ("trace_id", "span_id", "parent_span_id", "start_time_unix_nano")
                status = payload.get("status")
                payload = {**{key: payload.get(key) for key in keys}, **safe_span_metadata(payload)}
                if isinstance(status, dict):
                    payload["status"] = {"code": status.get("code")}
            else:
                # The query and series labels explain where a number came from (shown on the raw-data pages).
                payload = {"sample_timestamp": stamp.timestamp(), "promql": payload.get("promql"),
                           "labels": {key: value for key, value in (payload.get("labels") or {}).items() if isinstance(value, (str, int, float))}}
            rows.append({**row, "payload": json.dumps(payload, ensure_ascii=False)})
    return rows


def known_labels(run, windows):
    """Control window: no fault is active, so every service is normal ("*").

    Fault windows: only the operator's target is labelled; other services may be
    legitimately affected by propagation, so they stay unlabelled. In the normal
    scenario no fault is applied at all, so every window and service is normal.
    """
    if run["service"] == NO_FAULT:
        return [{"start_at": window.isoformat(), "end_at": (window + WINDOW).isoformat(), "service": "*",
                 "label": "normal", "root_cause_service": None}
                for window, stage in schedule(run) if stage != "reference" and window in windows]
    return [
        {"start_at": window.isoformat(), "end_at": (window + WINDOW).isoformat(),
         "service": "*" if stage == "control" else run["service"],
         "label": "normal" if stage == "control" else "anomaly",
         "root_cause_service": run["service"] if stage == "fault" else None}
        for window, stage in schedule(run) if stage != "reference" and window in windows
    ]


def evaluate_run(run, windows):
    """Analyse stored windows with the current analysis code.

    Detection delay is deterministic: end of the first alarmed fault window plus the
    ingestion wait, minus the operator's fault confirmation. It no longer depends on
    when the collector happened to process the window.
    """
    reference = datetime.fromisoformat(run["reference_start"])
    control = reference + REFERENCE_WINDOWS * WINDOW
    end = windows[-1][0] + WINDOW
    labels = known_labels(run, {start for start, _ in windows})
    timing = {}
    result = analyze([row for _, rows in windows for row in rows], labels,
                     (reference, control), (control, end), int(WINDOW.total_seconds()), timing=timing)
    result["timing_ms"] = timing  # measured run cost; not part of the reproducible analysis
    detection = {}
    if run["fault_marked_at"] and run["service"] != NO_FAULT:
        marked = datetime.fromisoformat(run["fault_marked_at"])
        for window in sorted(result["windows"], key=lambda item: item["window_start"]):
            if normalize_service(window["service"]) != run["service"] or window["expected"] != "anomaly":
                continue
            seen = datetime.fromisoformat(window["window_start"]) + WINDOW + INGESTION_GRACE
            for method in ALL_METHODS:
                if (window["scores"].get(method) or 0) > 1:
                    detection.setdefault(method, round((seen - marked).total_seconds(), 2))
    return result, detection


def merge_detection(stored, computed):
    """Keep delays already observed in real time; estimate only methods that newly detect.

    A method that no longer raises an alarm under the current analysis is dropped.
    """
    return {method: stored.get(method, seconds) for method, seconds in computed.items()}


def stored_windows(db, run_id):
    return [(datetime.fromisoformat(row["window_start"]), json.loads(row["snapshot"])["rows"])
            for row in db.execute("SELECT window_start, snapshot FROM study_windows WHERE run_id=? ORDER BY window_start", (run_id,))]


class Study:
    def __init__(self, connection, collect, clock=utc_now, *, late_collect=None, fetch_trace=None):
        self.connection = connection
        self.collect = collect
        self.clock = clock
        self.late_collect = late_collect
        self.fetch_trace = fetch_trace  # async (trace_id) -> full trace or None; Jaeger forgets old traces, we keep these

    async def store_traces(self, run_id, rows):
        """Keep the full step-by-step trace of a few failed and a few normal requests of this window.

        Never raises: a missing trace must not disturb the experiment. Nothing is invented when Jaeger has none.
        """
        if self.fetch_trace is None:
            return
        failed, normal = [], []
        for row in rows:
            if row["source"] != "Jaeger":
                continue
            payload = json.loads(row["payload"])
            trace_id = payload.get("trace_id")
            if not trace_id or trace_id in failed or trace_id in normal:
                continue
            code = (payload.get("status") or {}).get("code")
            (failed if code in (2, "2", "STATUS_CODE_ERROR") else normal).append(trace_id)
        for trace_id in failed[:8] + normal[:4]:
            try:
                trace = await self.fetch_trace(trace_id)
            except Exception:
                continue
            if not trace:
                continue
            with self.connection() as db:
                db.execute("INSERT OR IGNORE INTO trace_store VALUES (?, ?, ?, ?)",
                           (trace_id, run_id, self.clock().isoformat(), json.dumps(trace, ensure_ascii=False)))

    def partial_trace(self, trace_id):
        """Steps of this trace that RootLens recorded while the experiment ran (target-service spans only).

        Older experiments saved no full trace; their window snapshots still hold the target service's spans.
        Returns None when nothing was recorded. Nothing is reconstructed or guessed.
        """
        steps = []
        with self.connection() as db:
            for row in db.execute("SELECT run_id, snapshot FROM study_windows WHERE snapshot LIKE ?", (f"%{trace_id}%",)):
                for item in json.loads(row["snapshot"])["rows"]:
                    if item.get("source") != "Jaeger":
                        continue
                    payload = json.loads(item["payload"])
                    if payload.get("trace_id") != trace_id:
                        continue
                    code = (payload.get("status") or {}).get("code")
                    steps.append({"run_id": row["run_id"], "service": item.get("service"), "operation": payload.get("operation") or item.get("name"),
                                  "duration_ms": item.get("value"), "failed": code in (2, "2", "STATUS_CODE_ERROR"),
                                  "span_id": payload.get("span_id"), "parent_id": payload.get("parent_span_id") or None,
                                  "start_ns": int(payload.get("start_time_unix_nano") or 0)})
        steps.sort(key=lambda step: step["start_ns"])
        return steps or None

    def saved_trace(self, trace_id):
        with self.connection() as db:
            row = db.execute("SELECT trace, saved_at FROM trace_store WHERE trace_id=?", (trace_id,)).fetchone()
        return {**json.loads(row["trace"]), "saved_at": row["saved_at"]} if row else None

    def start(self, service, *, fault_variant=None, load_profile="normal", operator_note=""):
        if service not in SCENARIOS:
            raise ValueError("Geçersiz servis.")
        fault_variant = fault_variant or SCENARIO_OPTIONS[service]["default"]
        if fault_variant not in SCENARIO_OPTIONS[service]["variants"] or load_profile not in ("normal", "high"):
            raise ValueError("Geçersiz deney ayarı.")
        started = self.clock()
        run_id = uuid4().hex
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT id FROM study_runs WHERE phase IN ('baseline','ready','fault')").fetchone():
                return None
            db.execute("INSERT INTO study_runs (id, service, started_at, reference_start, phase, configuration) VALUES (?, ?, ?, ?, 'baseline', ?)",
                       (run_id, service, started.isoformat(), next_minute(started).isoformat(),
                        json.dumps({"fault_variant": fault_variant, "load_profile": load_profile, "operator_note": operator_note}, ensure_ascii=False)))
        return self.get(run_id)

    def fault(self, run_id):
        current = self.get(run_id)
        if current is None or current["integrity"]["expired"]:
            return None
        marked = self.clock()
        with self.connection() as db:
            changed = db.execute(
                """UPDATE study_runs SET phase='fault', fault_marked_at=?, fault_start=?
                   WHERE id=? AND phase='ready'""",
                (marked.isoformat(), next_minute(marked + WASHOUT).isoformat(), run_id),
            ).rowcount
        return self.get(run_id) if changed else None

    def cancel(self, run_id):
        with self.connection() as db:
            changed = db.execute(
                """UPDATE study_runs SET phase='cancelled', completed_at=?
                   WHERE id=? AND phase IN ('baseline','ready','fault')""",
                (self.clock().isoformat(), run_id),
            ).rowcount
        return self.get(run_id) if changed else None

    def fingerprint(self):
        """Cheap value that changes whenever a run, its result or its late-arrival checks change."""
        with self.connection() as db:
            runs = db.execute(
                "SELECT group_concat(id || '|' || phase || '|' || ifnull(completed_at, '') || '|' || length(ifnull(result, ''))"
                " || '|' || ifnull(substr(result, -48), ''), ';') FROM (SELECT * FROM study_runs ORDER BY id)"
            ).fetchone()[0]
            checks = db.execute(
                "SELECT count(*), sum(state = 'pending'), sum(state = 'failed'), sum(added), max(checked_at) FROM study_late_checks"
            ).fetchone()
        return (runs, tuple(checks))

    def list(self, limit=1000):  # every experiment stays visible; the dashboard used to see only the newest 30
        with self.connection() as db:
            rows = [dict(row) for row in db.execute(
                "SELECT id, service, phase, started_at, completed_at, configuration FROM study_runs ORDER BY CASE WHEN phase IN ('baseline','ready','fault') THEN 0 ELSE 1 END, started_at DESC LIMIT ?", (limit,)
            )]
        for row in rows:
            try:
                configuration = json.loads(row.pop("configuration") or "{}")
            except ValueError:
                configuration = {}
            row["fault_variant"] = configuration.get("fault_variant")
            row["load_profile"] = configuration.get("load_profile", "normal")
        return rows

    def _read(self, db, run, snapshots):
        result = read_run(run, snapshots, self.clock())
        control = db.execute("SELECT flag, state, last_error FROM study_controls WHERE run_id=?", (run["id"],)).fetchone()
        result["control"] = dict(control) if control else None
        result["late_arrivals"] = late_arrivals.status(db, run["id"])
        return result

    def get(self, run_id):
        with self.connection() as db:
            db.execute("BEGIN")
            run = db.execute("SELECT * FROM study_runs WHERE id=?", (run_id,)).fetchone()
            if run is None:
                return None
            snapshots = {row["window_start"]: json.loads(row["snapshot"])["summary"]
                         for row in db.execute("SELECT window_start,snapshot FROM study_windows WHERE run_id=?", (run_id,))}
            return self._read(db, run, snapshots)

    def export(self, run_id):
        with self.connection() as db:
            db.execute("BEGIN")
            run = db.execute("SELECT * FROM study_runs WHERE id=? AND phase IN ('complete', 'cancelled')", (run_id,)).fetchone()
            if run is None:
                return None
            snapshots = {row["window_start"]: json.loads(row["snapshot"])
                         for row in db.execute("SELECT window_start,snapshot FROM study_windows WHERE run_id=? ORDER BY window_start", (run_id,))}
            revisions = [{**dict(row), "evaluation": json.loads(row["evaluation"])}
                         for row in db.execute("SELECT checked_at,window_start,added,evaluation FROM study_late_revisions WHERE run_id=? ORDER BY id", (run_id,))]
            checks = [dict(row) for row in db.execute("SELECT window_start,attempts,state,checked_at,error,added FROM study_late_checks WHERE run_id=? ORDER BY window_start", (run_id,))]
            return {
                "schema": "rootlens-astronomy-study-v1",
                "label_protocol": LABEL_PROTOCOL,
                "run": self._read(db, run, {start: item["summary"] for start, item in snapshots.items()}),
                "labels": known_labels(run, {datetime.fromisoformat(start) for start in snapshots}),
                "samples_by_window": {start: snapshot["rows"] for start, snapshot in snapshots.items()},
                "late_trace_checks": checks, "late_trace_revisions": revisions,
            }

    async def advance(self):
        with self.connection() as db:
            run = db.execute("SELECT * FROM study_runs WHERE phase IN ('baseline','fault')").fetchone()
            if run is None:
                return
            saved = {row[0] for row in db.execute("SELECT window_start FROM study_windows WHERE run_id=?", (run["id"],))}
        current = self.clock()
        summaries = self.get(run["id"])
        if summaries["integrity"]["expired"]:
            return
        due = next(((start, stage) for start, stage in schedule(run)
                    if start.isoformat() not in saved and start + WINDOW + INGESTION_GRACE <= current), None)
        if due is None:
            return
        start, stage = due
        try:
            snapshot = await asyncio.wait_for(self.collect(start, start + WINDOW, SCENARIOS[run["service"]][1]), timeout=65)
        except TimeoutError:
            snapshot = {
                "collected_at": self.clock().isoformat(), "sources": {}, "samples": [],
                "issues": ["Kaynak sorguları zaman aşımına uğradı."], "sample_limits_reached": [],
            }
        await asyncio.to_thread(self.save_window, run, start, stage, snapshot)
        await self.store_traces(run["id"], window_rows(snapshot, start))

    def save_window(self, run, start, stage, snapshot):
        rows = window_rows(snapshot, start)
        counts = Counter(row["source"] for row in rows)
        target_counts = Counter(row["source"] for row in rows if normalize_service(row["service"]) == run["service"])
        summary = {
            "collected_at": snapshot["collected_at"], "sources": snapshot["sources"],
            "counts": dict(counts), "issues": snapshot["issues"],
            "target_counts": dict(target_counts), "policy": COLLECTION_POLICY,
            "operation_audit": operation_audit(rows, run["service"]),
            "sample_limits_reached": snapshot.get("sample_limits_reached", []),
        }
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            latest = db.execute("SELECT * FROM study_runs WHERE id=?", (run["id"],)).fetchone()
            if latest["phase"] != run["phase"]:
                return  # A stop or another collector may have advanced this run.
            saved = db.execute("INSERT OR IGNORE INTO study_windows VALUES (?, ?, ?)",
                               (run["id"], start.isoformat(), json.dumps({"summary": summary, "rows": rows})))
            if not saved.rowcount or stage == "reference":
                return
            end = start + WINDOW
            result, computed = evaluate_run(latest, stored_windows(db, run["id"]))
            detection = merge_detection(json.loads(latest["detection"]), computed)
            phase = "ready" if stage == "control" else "fault"
            completed = None
            if stage == "fault":
                measured = self.clock()
                if end == datetime.fromisoformat(run["fault_start"]) + FAULT_WINDOWS * WINDOW:
                    phase, completed = "complete", measured.isoformat()
                    if self.late_collect is not None:
                        late_arrivals.enqueue(db, run["id"], schedule(run), measured)
                        db.execute("INSERT INTO study_late_revisions(run_id,checked_at,window_start,added,evaluation) VALUES(?,?,?,?,?)",
                                   (run["id"], measured.isoformat(), "initial", 0, json.dumps(result["evaluation"])))
            db.execute("UPDATE study_runs SET phase=?, completed_at=?, result=?, detection=? WHERE id=?",
                       (phase, completed, json.dumps(result, ensure_ascii=False), json.dumps(detection), run["id"]))

    def reanalyze_all(self):
        """Bring finished runs to the current analysis version; raw windows are never changed."""
        updated = 0
        with self.connection() as db:
            runs = db.execute("SELECT * FROM study_runs WHERE phase IN ('complete','cancelled') AND result IS NOT NULL").fetchall()
        for run in runs:
            if json.loads(run["result"]).get("analysis_version") == ANALYSIS_VERSION:
                continue
            with self.connection() as db:
                windows = stored_windows(db, run["id"])
                if not windows or not any(datetime.fromisoformat(run["reference_start"]) + REFERENCE_WINDOWS * WINDOW <= start for start, _ in windows):
                    continue
                try:
                    result, computed = evaluate_run(run, windows)
                    detection = merge_detection(json.loads(run["detection"]), computed)
                except Exception:
                    LOGGER.exception("Deney yeniden analiz edilemedi: %s", run["id"])
                    continue
                db.execute("UPDATE study_runs SET result=?, detection=? WHERE id=?",
                           (json.dumps(result, ensure_ascii=False), json.dumps(detection), run["id"]))
                updated += 1
        return updated

    async def watch(self):
        while True:
            try:
                await self.advance()
            except Exception:
                LOGGER.exception("Astronomy Shop deney penceresi işlenemedi")
            await asyncio.sleep(3)

    async def watch_late(self):
        while True:
            try:
                await late_arrivals.reconcile_one(self)
            except Exception:
                LOGGER.exception("Geç trace kontrolü tamamlanamadı")
            await asyncio.sleep(3)
