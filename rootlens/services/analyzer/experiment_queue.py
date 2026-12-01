"""Persistent, unattended experiment queue that runs inside the analyzer (no browser needed).

One experiment at a time (a single Astronomy Shop cannot carry two independent faults without mixing their
effects). For every queued item the runner: checks the system, starts the experiment, lets the existing
collector measure the normal part, applies the fault through the verified flag API, waits for the fault part,
confirms the fault was removed, waits for the metric windows to clear, then moves on. All state lives in
SQLite, so a restart resumes exactly where it stopped; a leftover fault is always removed by FaultControl.
"""
import asyncio
import logging
import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import httpx
from fastapi import HTTPException

from study import ACTIVE, MANUAL_VARIANTS, SCENARIO_OPTIONS
from telemetry import entry_traffic

LOGGER = logging.getLogger(__name__)
COOLDOWN = timedelta(seconds=150)      # the previous fault must leave Prometheus' 2-minute rate window
TYPICAL_MINUTES = 17                   # used for the estimate until real durations exist
IGNORED_FLAGS = {"loadGeneratorFloodHomepage", "emitRawPii"}
MAX_TRIES = 3
ORDER_FLOW = {"payment", "cart", "shipping"}  # faults that only show up when checkout processes orders
MAX_PREFLIGHT_FAILURES = 12            # about one hour of retries before an item is marked failed
NORMAL_USERS, HIGH_USERS = 20, 40
FINAL = ("done", "failed", "cancelled")


def utc_now():
    return datetime.now(timezone.utc)


def create_tables(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS experiment_queue (
            id TEXT PRIMARY KEY, batch_id TEXT NOT NULL, seq INTEGER NOT NULL,
            service TEXT NOT NULL, fault_variant TEXT NOT NULL, load_profile TEXT NOT NULL DEFAULT 'normal',
            status TEXT NOT NULL DEFAULT 'pending', stage TEXT NOT NULL DEFAULT '',
            run_id TEXT, error TEXT NOT NULL DEFAULT '', tries INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT
        );
        CREATE TABLE IF NOT EXISTS queue_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    """)


def supported_variants():
    """Every (service, variant) the shop supports, split into automatic and manual (needs a host helper)."""
    automatic, manual = [], []
    for service, option in SCENARIO_OPTIONS.items():
        for variant in option["variants"]:
            (manual if variant in MANUAL_VARIANTS else automatic).append((service, variant))
    return automatic, manual


class ExperimentQueue:
    def __init__(self, connection, study, fault_controls, settings, check_system, *, set_users=None):
        self.connection, self.study, self.faults = connection, study, fault_controls
        self.settings, self.check_system = settings, check_system
        self.set_users = set_users or self._set_users

    # --- state helpers -------------------------------------------------------------------------
    def get_state(self, key, default=""):
        with self.connection() as db:
            row = db.execute("SELECT value FROM queue_state WHERE key=?", (key,)).fetchone()
        return row[0] if row else default

    def set_state(self, key, value):
        with self.connection() as db:
            db.execute("INSERT INTO queue_state VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, value))

    def update(self, item_id, **fields):
        names = ", ".join(f"{name}=?" for name in fields)
        with self.connection() as db:
            db.execute(f"UPDATE experiment_queue SET {names} WHERE id=?", (*fields.values(), item_id))

    def items(self):
        with self.connection() as db:
            return [dict(row) for row in db.execute("SELECT * FROM experiment_queue ORDER BY created_at, seq")]

    # --- public actions ------------------------------------------------------------------------
    def add(self, specs):
        """specs: [{service, fault_variant, repeats, load_profile}] -> batch id. Invalid specs are rejected whole."""
        batch, seq, rows = uuid4().hex[:8], 0, []
        for spec in specs:
            service, variant = spec["service"], spec["fault_variant"]
            load = spec.get("load_profile", "normal")
            option = SCENARIO_OPTIONS.get(service)
            if not option or variant not in option["variants"] or load not in ("normal", "high"):
                raise ValueError(f"Geçersiz senaryo: {service} / {variant}")
            if variant in MANUAL_VARIANTS:
                raise ValueError(f"{service} / {variant} elle uygulanır; otomatik kuyruğa alınamaz.")
            for _ in range(max(1, min(int(spec.get("repeats", 1)), 20))):
                seq += 1
                rows.append((uuid4().hex, batch, seq, service, variant, load, utc_now().isoformat()))
        with self.connection() as db:
            db.executemany("INSERT INTO experiment_queue (id, batch_id, seq, service, fault_variant, load_profile, created_at) VALUES (?,?,?,?,?,?,?)", rows)
        self.set_state("paused", "0")
        return batch

    def pause(self):
        self.set_state("paused", "1")

    def resume(self):
        self.set_state("paused", "0")

    async def stop(self):
        """Safe stop: nothing new starts, the running experiment is cancelled and its fault removed."""
        self.set_state("paused", "1")
        for item in self.items():
            if item["status"] == "pending":
                self.update(item["id"], status="cancelled", finished_at=utc_now().isoformat(), error="Kuyruk durduruldu.")
            elif item["status"] == "running":
                if item["run_id"]:
                    self.study.cancel(item["run_id"])
                self.update(item["id"], status="cancelled", finished_at=utc_now().isoformat(), error="Kuyruk durduruldu.")
        await self.faults.cleanup()
        await self._restore_load()

    def summary(self):
        items = self.items()
        count = {name: sum(item["status"] == name for item in items) for name in ("pending", "running", "done", "failed", "cancelled")}
        total = len(items)
        durations = []
        for item in items:
            if item["status"] == "done" and item["started_at"] and item["finished_at"]:
                minutes = (datetime.fromisoformat(item["finished_at"]) - datetime.fromisoformat(item["started_at"])).total_seconds() / 60
                if minutes <= 60:  # an overnight stop must not inflate the estimate
                    durations.append(minutes)
        average = sum(durations) / len(durations) if durations else TYPICAL_MINUTES
        running = next((item for item in items if item["status"] == "running"), None)
        current = 0.0
        if running and running["run_id"]:
            run = self.study.get(running["run_id"])
            if run and run["windows"]:
                current = sum(1 for w in run["windows"] if w["collection"]) / len(run["windows"])
        active = [item for item in items if item["status"] in ("pending", "running")]
        remaining = max(0.0, count["pending"] + (1 - current if running else 0)) * (average + COOLDOWN.total_seconds() / 60)
        finished = count["done"] + count["failed"] + count["cancelled"]
        return {
            "paused": self.get_state("paused") == "1", "total": total, **count,
            "progress": (finished + current) / total if total else 0.0,
            "average_minutes": round(average, 1), "remaining_minutes": round(remaining, 1) if active else 0,
            "current": running, "cooldown_until": self.get_state("cooldown_until") or None,
            "last_error": self.get_state("last_error") or None, "items": items,
        }

    # --- load generator ------------------------------------------------------------------------
    @staticmethod
    async def _set_users(count):
        base = os.getenv("LOADGEN_URL", "http://frontend-proxy:8080/loadgen").rstrip("/")
        async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
            response = await client.post(base + "/swarm", data={"user_count": count, "spawn_rate": 5})
            response.raise_for_status()

    async def _restore_load(self):
        if self.get_state("load") == "high":
            try:
                await self.set_users(NORMAL_USERS)
                self.set_state("load", "normal")
            except (httpx.HTTPError, OSError):
                LOGGER.warning("Yük üreteci normal kullanıcı sayısına döndürülemedi")

    # --- the loop ------------------------------------------------------------------------------
    async def active_flags(self):
        base = os.getenv("FEATURE_URL", "http://frontend-proxy:8080/feature")
        async with httpx.AsyncClient(timeout=8, trust_env=False) as client:
            data = await self.faults.read(client)
        return [name for name, flag in data["flags"].items()
                if name not in IGNORED_FLAGS and flag.get("state") == "ENABLED" and flag.get("variants", {}).get(flag.get("defaultVariant"))]

    def _active_run(self):
        with self.connection() as db:
            return db.execute("SELECT id FROM study_runs WHERE phase IN ('baseline','ready','fault')").fetchone()

    async def tick(self):
        running = next((item for item in self.items() if item["status"] == "running"), None)
        if running:
            await self.manage(running)
            return
        if self.get_state("paused") == "1":
            return
        until = self.get_state("cooldown_until")
        if until and utc_now() < datetime.fromisoformat(until):
            return
        pending = next((item for item in self.items() if item["status"] == "pending"), None)
        if pending and not self._active_run():
            await self.begin(pending)

    async def begin(self, item):
        feature = os.getenv("FEATURE_URL", "http://frontend-proxy:8080/feature")
        try:
            check = await self.check_system(self.settings(), feature, service=item["service"])
            target = check["targets"][item["service"]]
            flags = [f["flag"] for f in check["features"]["active_flags"] if f["flag"] not in IGNORED_FLAGS]
            names = {"Prometheus": "metrik", "OpenSearch": "log", "Jaeger": "çağrı izi"}
            problem = ("Hedef servisten şu veriler gelmiyor: " + ", ".join(names.get(k, k) for k in target["missing_sources"])) if not target["all_sources_observed"] \
                else ("Açık arıza ayarı var: " + ", ".join(flags)) if flags else ""
            if not problem and item["service"] in ORDER_FLOW:
                # The fault is only exercised if checkout really processes orders; a hung checkout made four cart runs worthless.
                try:
                    rate = await entry_traffic(self.settings(), "checkout", 3)
                except Exception:
                    rate = None  # cannot tell: the validity rule on the finished run still protects the results
                if rate is not None and rate <= 0:
                    problem = "Sipariş akışı (checkout) son 3 dakikada hiç istek almadı; bu arıza sınanamaz, deney başlatılmadı."
        except Exception as error:  # a probe failure is a failed health check, not a crash
            problem = f"Sistem sağlığı kontrol edilemedi: {type(error).__name__}"
        if problem:
            tries = item["tries"] + 1
            if tries >= MAX_PREFLIGHT_FAILURES:
                self.update(item["id"], status="failed", error=problem, finished_at=utc_now().isoformat())
            else:
                self.update(item["id"], tries=tries, error=problem)
            self.set_state("last_error", problem)
            self.set_state("cooldown_until", (utc_now() + timedelta(seconds=300)).isoformat())
            return
        if item["load_profile"] == "high" and item["stage"] != "load_ready":
            await self.set_users(HIGH_USERS)
            self.set_state("load", "high")
            self.update(item["id"], stage="load_ready")
            self.set_state("cooldown_until", (utc_now() + COOLDOWN).isoformat())
            return
        run = self.study.start(item["service"], fault_variant=item["fault_variant"], load_profile=item["load_profile"],
                               operator_note=f"Kuyruk {item['batch_id']} #{item['seq']}")
        if run is None:
            return
        self.set_state("last_error", "")
        self.update(item["id"], status="running", run_id=run["id"], started_at=utc_now().isoformat(), error="", tries=0)

    async def manage(self, item):
        run = self.study.get(item["run_id"]) if item["run_id"] else None
        if run is None:
            return await self.finish(item, "failed", "Deney kaydı bulunamadı.")
        phase = run["phase"]
        if phase in ("baseline", "fault"):
            return
        if phase == "ready":
            if run["integrity"]["expired"]:
                self.study.cancel(run["id"])
                return await self.finish(item, "failed", "Normal ölçüm bayatladı; deney geçersiz.")
            try:
                await self.faults.apply(run["id"], self.study.fault)
                self.update(item["id"], error="")
            except HTTPException as error:
                tries = item["tries"] + 1
                self.update(item["id"], tries=tries, error=str(error.detail))
                if tries >= MAX_TRIES:
                    self.study.cancel(run["id"])
                    await self.faults.cleanup()
                    return await self.finish(item, "failed", f"Arıza uygulanamadı: {error.detail}")
            return
        if phase == "cancelled":
            return await self.finish(item, "failed", "Deney durduruldu.")
        if phase == "complete":
            control = run.get("control")
            if control and control["state"] in ("applied", "pending", "retry"):
                return  # FaultControl restores it within seconds; wait for the confirmation
            if control and control["state"] == "conflict":
                self.set_state("paused", "1")
                self.set_state("last_error", "Arıza ayarı dışarıdan değiştirilmiş; kuyruk güvenlik için duraklatıldı.")
                return await self.finish(item, "done", "Arıza geri alınamadı (çakışma); elle kontrol et.", cooldown=False)
            try:
                leftover = await self.active_flags()
            except (httpx.HTTPError, ValueError, KeyError, TypeError):
                leftover = []
            if leftover:
                self.set_state("paused", "1")
                self.set_state("last_error", "Deney sonrası açık arıza ayarı: " + ", ".join(leftover) + ". Kuyruk duraklatıldı.")
                return await self.finish(item, "done", "Sistem normale dönmedi: " + ", ".join(leftover), cooldown=False)
            await self.finish(item, "done", "")

    async def finish(self, item, status, error, cooldown=True):
        self.update(item["id"], status=status, error=error, finished_at=utc_now().isoformat())
        if item["load_profile"] == "high":
            await self._restore_load()
        if cooldown:
            self.set_state("cooldown_until", (utc_now() + COOLDOWN).isoformat())

    async def watch(self):
        while True:
            try:
                await self.tick()
            except Exception:
                LOGGER.exception("Deney kuyruğu adımı tamamlanamadı")
            await asyncio.sleep(5)
