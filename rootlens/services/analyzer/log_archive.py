"""Log files on disk: every log line OpenSearch receives, copied unchanged into plain files.

Layout (one folder per category, one file per day and health):
    log_kayitlari/odeme/2026-12-02_saglikli.log      payment service, INFO lines
    log_kayitlari/odeme/2026-12-02_sagliksiz.log     payment service, WARN / ERROR lines
    log_kayitlari/uygulama/2026-12-02_saglikli.log   every other shop service
    log_kayitlari/uygulama/2026-12-02_sagliksiz.log
Payment files and every unhealthy file have a twin .jsonl holding the original OpenSearch document of every line, untouched.
Healthy lines of the other services are kept as .log text only: their raw documents are about 9x larger (~3 GB a day).
Daily files older than LOG_ARCHIVE_DAYS (default 3) are removed so the disk does not fill up.

"Sağlıklı" / "sağlıksız" is the record's own severity (INFO vs WARN/ERROR), the same thresholds as the analysis.
The archiver only reads OpenSearch; it never changes or deletes a log there.
"""
import asyncio
import io
import json
import logging
import os
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx

from logbrowser import _parse, _stamp, level_of
from week5 import _log_service

LOGGER = logging.getLogger(__name__)
ARCHIVE_DIR = Path(os.environ.get("LOG_ARCHIVE_DIR", "/app/log_kayitlari"))
PAYMENT_SERVICES = {"payment"}
SKIP_SERVICES = ("otelcol", "opentelemetry-collector")   # the collector's own logs are not shop activity
LAG = timedelta(seconds=45)       # logs arrive in OpenSearch a little late; wait before copying a minute
STEP = timedelta(minutes=1)
PAGE = 5000
KEEP_DAYS = int(os.environ.get("LOG_ARCHIVE_DAYS", "3"))
CATEGORY_NAMES = {"odeme": "Ödeme hareketleri", "uygulama": "Uygulama içi hareketler"}
HEALTH_NAMES = {"saglikli": "Sağlıklı (INFO)", "sagliksiz": "Sağlıksız (WARN / ERROR)"}


def classify(document):
    """(category, health, service, level) of one original log document, or None for the collector's own lines."""
    service = str(_log_service(document) or "bilinmiyor")
    if service.startswith(SKIP_SERVICES):
        return None
    level, _ = level_of(document)
    category = "odeme" if service in PAYMENT_SERVICES else "uygulama"
    health = "saglikli" if level == "info" else "sagliksiz"
    return category, health, service, level


def text_line(document, service, level):
    """One readable line; the message is the original body, not rewritten."""
    body = document.get("body")
    body = body if isinstance(body, str) else json.dumps(body, ensure_ascii=False) if body is not None else ""
    trace = document.get("traceId") or document.get("trace_id") or ""
    stamp = document.get("@timestamp", "")
    return f"{stamp} | {level.upper():5s} | {service} | {body.replace(chr(10), ' ')}" + (f" | trace={trace}" if trace else "")


async def fetch(cfg, start, end):
    """Every original log document in [start, end), oldest first, read minute by minute (no 10 000-hit limit)."""
    url = cfg["logs_url"].rstrip("/") + "/otel-logs*,ss4o_logs-*/_search"
    out = []
    async with httpx.AsyncClient(timeout=30) as client:
        moment = start
        while moment < end:
            stop = min(moment + STEP, end)
            offset = 0
            while True:
                response = await client.post(url, params={"ignore_unavailable": "true", "allow_no_indices": "true"}, json={
                    "size": PAGE, "from": offset, "query": {"range": {"@timestamp": {"gte": _stamp(moment), "lt": _stamp(stop)}}},
                    "sort": [{"@timestamp": {"order": "asc", "unmapped_type": "date"}}]})
                response.raise_for_status()
                hits = response.json()["hits"]["hits"]
                out.extend((hit.get("_id"), hit.get("_source", {})) for hit in hits)
                if len(hits) < PAGE or offset + PAGE >= 10000:
                    break
                offset += PAGE
            moment = stop
    return out


def keeps_raw(category, health):
    """Raw documents are kept for every payment line and every warning or error."""
    return category == "odeme" or health == "sagliksiz"


def group(documents):
    """{(category, health): [(day, text line, original json)]}"""
    groups = {}
    for _id, document in documents:
        kind = classify(document)
        if kind is None:
            continue
        category, health, service, level = kind
        stamp = _parse(document.get("@timestamp"))
        day = (stamp or datetime.now(timezone.utc)).strftime("%Y-%m-%d")
        original = json.dumps({"_id": _id, "_source": document}, ensure_ascii=False)
        groups.setdefault((category, health), []).append((day, text_line(document, service, level), original))
    return groups


def write_files(root, groups):
    """Append to the daily files; returns {file name: lines added}."""
    added = {}
    for (category, health), rows in groups.items():
        folder = root / category
        folder.mkdir(parents=True, exist_ok=True)
        by_day = {}
        for day, line, original in rows:
            by_day.setdefault(day, []).append((line, original))
        for day, items in by_day.items():
            base = folder / f"{day}_{health}"
            with open(base.with_suffix(".log"), "a", encoding="utf-8") as text:
                text.writelines(line + "\n" for line, _ in items)
            if keeps_raw(category, health):
                with open(base.with_suffix(".jsonl"), "a", encoding="utf-8") as raw:
                    raw.writelines(original + "\n" for _, original in items)
            added[f"{category}/{base.name}.log"] = len(items)
    return added


def readme(title, rows):
    lines = [title, "", "Klasörler:", "  odeme/     Ödeme servisinin (payment) logları: ödeme hareketleri",
             "  uygulama/  Mağazanın diğer servislerinin logları: uygulama içi hareketler", "",
             "Dosyalar:", "  *_saglikli.log    seviyesi INFO olan kayıtlar", "  *_sagliksiz.log   seviyesi WARN veya ERROR olan kayıtlar",
             "  *.jsonl           aynı kayıtların OpenSearch'teki orijinal belgesi (hiç değiştirilmeden);",
             "                    ödeme kayıtlarının hepsi ve tüm sağlıksız kayıtlar için", "",
             "Satır biçimi: zaman | seviye | servis | orijinal log mesajı | trace=iz kimliği", ""]
    lines += [f"  {name}: {count} satır" for name, count in sorted(rows.items())]
    return "\n".join(lines) + "\n"


class LogArchiver:
    """Copies new log lines to the daily files every minute, from where it left off."""

    def __init__(self, settings, root=ARCHIVE_DIR):
        self.settings = settings
        self.root = Path(root)
        self.state = self.root / ".kaldigi_yer"
        self.last = {}

    def checkpoint(self):
        try:
            return datetime.fromisoformat(self.state.read_text().strip())
        except (OSError, ValueError):
            return None

    async def step(self, now=None):
        now = now or datetime.now(timezone.utc)
        end = (now - LAG).replace(second=0, microsecond=0)
        start = self.checkpoint() or end - timedelta(minutes=15)   # first start: the last quarter hour
        start = max(start, end - timedelta(hours=6))                 # after a long pause, do not replay days
        if start >= end:
            return {}
        documents = await fetch(self.settings(), start, end)
        added = write_files(self.root, group(documents))
        self.prune(now)
        self.root.mkdir(parents=True, exist_ok=True)
        self.state.write_text(end.isoformat())
        self.last = {"until": end.isoformat(), "added": added}
        return added

    def prune(self, now):
        """Remove daily files older than KEEP_DAYS days."""
        limit = (now - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
        for path in self.root.glob("*/*_*.*"):
            if path.name[:10] < limit:
                path.unlink(missing_ok=True)

    async def watch(self, every=60):
        while True:
            try:
                await self.step()
            except Exception as error:   # OpenSearch down or disk full must not stop the analyzer
                LOGGER.warning("Log arşivi bu turda yazılamadı: %s", error)
            await asyncio.sleep(every)

    def status(self):
        files = sorted(str(path.relative_to(self.root)).replace("\\", "/") for path in self.root.glob("*/*.log")) if self.root.exists() else []
        return {"folder": str(self.root), "keep_days": KEEP_DAYS, "until": self.checkpoint().isoformat() if self.checkpoint() else None,
                "files": files, "last_round": self.last}


async def export_zip(cfg, periods, title):
    """A zip of the log lines of the given periods: {period folder: (start, end)}. Same layout as the daily files."""
    buffer = io.BytesIO()
    counts = {}
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for period, (start, end) in periods.items():
            groups = group(await fetch(cfg, start, end))
            for category in CATEGORY_NAMES:
                for health in HEALTH_NAMES:
                    rows = groups.get((category, health), [])
                    prefix = f"{period}/" if period else ""
                    name = f"{prefix}{category}/{health}"
                    archive.writestr(name + ".log", "".join(line + "\n" for _, line, _ in rows))
                    if keeps_raw(category, health):
                        archive.writestr(name + ".jsonl", "".join(original + "\n" for _, _, original in rows))
                    counts[name + ".log"] = len(rows)
        archive.writestr("BENIOKU.txt", readme(title, counts))
    return buffer.getvalue(), counts


def run_periods(run):
    """Normal period and fault period of an experiment as (start, end) pairs, from its measured minutes."""
    width = timedelta(seconds=run.get("window_seconds") or 60)
    spans = {}
    for window in run.get("windows", []):
        start = _parse(window.get("start"))
        if not start:
            continue
        key = "ariza_donemi" if window.get("stage") == "fault" else "normal_donem"
        low, high = spans.get(key, (start, start + width))
        spans[key] = (min(low, start), max(high, start + width))
    return {key: spans[key] for key in ("normal_donem", "ariza_donemi") if key in spans}
