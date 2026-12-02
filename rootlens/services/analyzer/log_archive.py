"""Log files on disk: every log line OpenSearch receives, copied unchanged into plain files.

Layout (one folder per category, one file per day and health):
    log_kayitlari/odeme/2026-12-02_saglikli.log      payment service, INFO lines
    log_kayitlari/odeme/2026-12-02_sagliksiz.log     payment service, WARN / ERROR lines
    log_kayitlari/uygulama/cart/2026-12-02_saglikli.log       every other shop service, one folder each
    log_kayitlari/uygulama/cart/2026-12-02_sagliksiz.log      (cart, checkout, shipping, ad, frontend, ...)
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
import re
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
NL = chr(10)
RUNS_DIR = "deneyler"   # one folder per experiment, never pruned
# Daily files of all traffic are off by default: only the experiments' logs are needed. LOG_ARCHIVE_DAILY=1 turns them on.
DAILY = os.environ.get("LOG_ARCHIVE_DAILY", "0") == "1"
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
    # The cause of a failure is often not in the body but in the original exception / HTTP attributes: show those too, unchanged.
    attributes = document.get("attributes") if isinstance(document.get("attributes"), dict) else {}
    extra = []
    status, path = attributes.get("http.response.status_code"), attributes.get("url.path")
    if status or path:
        extra.append(f"http={status or ''} {attributes.get('http.request.method', '')} {path or ''}".replace("  ", " ").strip())
    cause = attributes.get("exception.message")
    if isinstance(cause, str) and cause.strip() and cause.strip() != body.strip():
        extra.append("exception=" + cause.strip().replace(chr(10), " ")[:500])
    text = body.replace(chr(10), " ") if body else ("(metin saklanmamış)" if not extra else "")
    return f"{stamp} | {level.upper():5s} | {service} | {text}" + "".join(f" | {item}" for item in extra) + (f" | trace={trace}" if trace else "")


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


def safe_name(service):
    """A folder name from a service name (letters, digits, dash, underscore)."""
    return "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in service) or "bilinmiyor"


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
        folder = category if category == "odeme" else f"uygulama/{safe_name(service)}"
        groups.setdefault((folder, health), []).append((day, text_line(document, service, level), original))
    return groups


def write_files(root, groups):
    """Append to the daily files; returns {file name: lines added}."""
    added = {}
    for (category, health), rows in groups.items():
        folder = root / category              # "odeme" or "uygulama/<service>"
        folder.mkdir(parents=True, exist_ok=True)
        by_day = {}
        for day, line, original in rows:
            by_day.setdefault(day, []).append((line, original))
        for day, items in by_day.items():
            base = folder / f"{day}_{health}"
            with open(base.with_suffix(".log"), "a", encoding="utf-8") as text:
                text.writelines(line + "\n" for line, _ in items)
            if keeps_raw(category.split("/")[0], health):
                with open(base.with_suffix(".jsonl"), "a", encoding="utf-8") as raw:
                    raw.writelines(original + "\n" for _, original in items)
            added[f"{category}/{base.name}.log"] = len(items)
    return added


def readme(title, rows):
    lines = [title, "", "Klasörler:", "  odeme/     Ödeme servisinin (payment) logları: ödeme hareketleri",
             "  uygulama/  Mağazanın diğer servislerinin logları (uygulama içi hareketler), her servis ayrı klasörde:",
             "             uygulama/cart, uygulama/checkout, uygulama/shipping, uygulama/ad, uygulama/frontend ...", "",
             "Dosyalar:", "  *_saglikli.log    seviyesi INFO olan kayıtlar", "  *_sagliksiz.log   seviyesi WARN veya ERROR olan kayıtlar",
             "  *.jsonl           aynı kayıtların OpenSearch'teki orijinal belgesi (hiç değiştirilmeden);",
             "                    ödeme kayıtlarının hepsi ve tüm sağlıksız kayıtlar için", "",
             "Satır biçimi: zaman | seviye | servis | orijinal log mesajı | trace=iz kimliği", ""]
    lines += [f"  {name}: {count} satır" for name, count in sorted(rows.items())]
    return "\n".join(lines) + "\n"


class LogArchiver:
    """Copies new log lines to the daily files every minute, from where it left off."""

    def __init__(self, settings, root=ARCHIVE_DIR, runs=None, get_run=None, stored=None):
        self.settings = settings
        self.runs, self.get_run, self.stored = runs, get_run, stored   # experiment list, full experiment, its stored log rows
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
        for path in daily_paths(self.root, "*_*.*"):    # experiment logs are kept
            if path.name[:10] < limit:
                path.unlink(missing_ok=True)

    async def sync_runs(self, limit=10, settle=timedelta(minutes=3)):
        """Write the log folder of finished experiments that have none yet (a few per round, oldest first)."""
        if not self.runs or not self.get_run:
            return []
        done = {meta["id"] for meta in list_runs(self.root)}
        now = datetime.now(timezone.utc)
        waiting = [entry for entry in self.runs() if entry.get("phase") == "complete" and entry["id"] not in done
                   and (_parse(entry.get("completed_at")) or now) <= now - settle]
        written = []
        for entry in sorted(waiting, key=lambda e: e.get("started_at") or "")[:limit]:
            run = self.get_run(entry["id"])
            if run:
                meta = await write_run_logs(self.settings(), run, self.root, self.stored(run["id"]) if self.stored else None)
                if meta:
                    written.append(meta["id"])
        return written

    async def watch(self, every=60):
        while True:
            if DAILY:
                try:
                    await self.step()
                except Exception as error:   # OpenSearch down or disk full must not stop the analyzer
                    LOGGER.warning("Log arşivi bu turda yazılamadı: %s", error)
            try:
                await self.sync_runs()
            except Exception as error:
                LOGGER.warning("Deney logları bu turda yazılamadı: %s", error)
            await asyncio.sleep(every)

    def status(self):
        files = sorted(path.relative_to(self.root).as_posix() for path in daily_paths(self.root)) if self.root.exists() else []
        return {"folder": str(self.root), "keep_days": KEEP_DAYS, "until": self.checkpoint().isoformat() if self.checkpoint() else None,
                "files": files, "last_round": self.last}


async def export_zip(cfg, periods, title):
    """A zip of the log lines of the given periods: {period folder: (start, end)}. Same layout as the daily files."""
    buffer = io.BytesIO()
    counts = {}
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for period, (start, end) in periods.items():
            groups = group(await fetch(cfg, start, end))
            for folder in sorted({"odeme", *(key for key, _ in groups)}):
                for health in HEALTH_NAMES:
                    rows = groups.get((folder, health), [])
                    prefix = f"{period}/" if period else ""
                    name = f"{prefix}{folder}/{health}"
                    archive.writestr(name + ".log", "".join(line + "\n" for _, line, _ in rows))
                    if keeps_raw(folder.split("/")[0], health):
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


# --- reading the files back for the dashboard ------------------------------------------------------

def _inside(root, relative):
    """The file under root named by `relative`, or None (no path escapes, only .log / .jsonl)."""
    root = Path(root).resolve()
    path = (root / relative).resolve()
    if root not in path.parents or path.suffix not in (".log", ".jsonl") or not path.is_file():
        return None
    return path


def daily_paths(root, pattern="*.log"):
    """Only the daily folders (odeme/, uygulama/<service>/): the experiment folders are never walked (slow on a shared disk)."""
    root = Path(root)
    return [*root.glob(f"odeme/{pattern}"), *root.glob(f"uygulama/*/{pattern}")]


def list_files(root=ARCHIVE_DIR):
    """Every daily .log file: which category / service, which day, healthy or not, size and whether a raw .jsonl twin exists."""
    root = Path(root)
    out = []
    if not root.exists():
        return out
    for path in sorted(daily_paths(root)):
        relative = path.relative_to(root).as_posix()
        parts = relative.split("/")
        if parts[0] == RUNS_DIR:
            continue
        day, _, health = path.stem.partition("_")
        out.append({"path": relative, "category": parts[0], "service": "payment" if parts[0] == "odeme" else parts[1] if len(parts) > 2 else "",
                    "day": day, "health": health, "bytes": path.stat().st_size, "raw": path.with_suffix(".jsonl").exists()})
    return out


def tail(root, relative, limit=200, text=""):
    """The newest `limit` lines of one file (optionally only lines containing `text`), newest last; reads from the end."""
    path = _inside(root, relative)
    if path is None:
        return None
    wanted = text.strip().lower()
    lines, block, size = [], 64 * 1024, path.stat().st_size
    with open(path, "rb") as handle:
        position, rest = size, b""
        while position > 0 and len(lines) < limit:
            step = min(block, position)
            position -= step
            handle.seek(position)
            chunk = handle.read(step) + rest
            pieces = chunk.split(b"\n")
            rest = pieces.pop(0)
            for piece in reversed(pieces):
                line = piece.decode("utf-8", "replace").rstrip(chr(13))
                if line and (not wanted or wanted in line.lower()):
                    lines.append(line)
                    if len(lines) >= limit:
                        break
        if position == 0 and rest and len(lines) < limit:
            line = rest.decode("utf-8", "replace").rstrip(chr(13))
            if not wanted or wanted in line.lower():
                lines.append(line)
    return {"path": relative, "bytes": size, "lines": list(reversed(lines)), "limit": limit, "filter": text}


# --- experiment logs: every finished experiment gets its own folder ----------------------------------

def fault_variant(run):
    return run.get("fault_variant") or (run.get("configuration") or {}).get("fault_variant")


def run_folder_name(run):
    """2026-12-01_1732_cart_100 — start time (UTC), service, fault variant."""
    stamp = _parse(run.get("started_at")) or datetime.now(timezone.utc)
    variant = safe_name(str(fault_variant(run) or "yok").replace("%", ""))
    return f"{stamp.strftime('%Y-%m-%d_%H%M')}_{safe_name(run['service'])}_{variant}"


def stored_documents(rows):
    """Log documents saved with the experiment (used when OpenSearch no longer holds those days)."""
    out = []
    for service, document in rows:
        document = dict(document)
        _id = document.pop("_id", None)
        document.setdefault("resource", {"service.name": service})
        out.append((_id, document))
    return out


async def write_run_logs(cfg, run, root, stored=None):
    """Write one experiment's logs: <root>/deneyler/<run>/{normal_donem,ariza_donemi}/{odeme,uygulama/<servis>}/{saglikli,sagliksiz}.log"""
    periods = run_periods(run)
    if not periods:
        return None
    folder = Path(root) / RUNS_DIR / run_folder_name(run)
    counts, source = {}, "opensearch"
    for period, (start, end) in periods.items():
        documents = await fetch(cfg, start, end)
        if not documents and stored is not None:
            # OpenSearch lost these days: fall back to the log lines stored with the experiment for this period
            documents = [(i, d) for i, d in stored_documents(stored) if (t := _parse(d.get("@timestamp"))) and start <= t < end]
            source = "deney_kaydi" if documents else source
        groups = group(documents)
        for key in sorted({"odeme", *(k for k, _ in groups)}):
            for health in HEALTH_NAMES:
                rows = groups.get((key, health), [])
                base = folder / period / key / health
                base.parent.mkdir(parents=True, exist_ok=True)
                base.with_suffix(".log").write_text("".join(line + NL for _, line, _ in rows), encoding="utf-8")
                if keeps_raw(key.split("/")[0], health):
                    base.with_suffix(".jsonl").write_text("".join(original + NL for _, _, original in rows), encoding="utf-8")
                counts[f"{period}/{key}/{health}.log"] = len(rows)
    meta = {"id": run["id"], "service": run["service"], "fault_variant": fault_variant(run), "started_at": run.get("started_at"),
            "periods": {name: [a.isoformat(), b.isoformat()] for name, (a, b) in periods.items()}, "source": source, "counts": counts}
    (folder / "deney.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    (folder / "BENIOKU.txt").write_text(readme(f"RootLens deney logları · {run['service']} · {fault_variant(run) or ''} · {run.get('started_at')}", counts), encoding="utf-8")
    return meta


def list_runs(root=ARCHIVE_DIR):
    """Every experiment folder with its description and line counts."""
    out = []
    base = Path(root) / RUNS_DIR
    for meta_file in sorted(base.glob("*/deney.json"), reverse=True) if base.exists() else []:
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        meta["folder"] = f"{RUNS_DIR}/{meta_file.parent.name}"
        out.append(meta)
    return out


def _pattern(message):
    """The message with its changing parts (ids, numbers) replaced, so identical events group together."""
    text = re.sub(r"\b[0-9a-fA-F]{8,}\b", "…", message)
    text = re.sub(r"\d+(?:[.,]\d+)?", "#", text)
    return text.strip()


def summarize(root, relative, limit=50000):
    """Every distinct message of one log file: how many times, first and last time, one original example."""
    path = _inside(root, relative)
    if path is None:
        return None
    groups, total = {}, 0
    with open(path, encoding="utf-8", errors="replace") as handle:
        for line in handle:
            parts = line.rstrip(chr(13) + chr(10)).split(" | ")
            if len(parts) < 4:
                continue
            total += 1
            if total > limit:
                break
            stamp, level, service, message = parts[0], parts[1].strip(), parts[2].strip(), " | ".join(parts[3:])
            if message.startswith("trace="):
                message = ""
            message = message.rsplit(" | trace=", 1)[0]
            key = (level, _pattern(message))
            group = groups.setdefault(key, {"level": level, "service": service, "pattern": key[1], "example": message,
                                            "count": 0, "first": stamp, "last": stamp})
            group["count"] += 1
            group["last"] = stamp
    order = {"ERROR": 0, "WARN": 1}
    rows = sorted(groups.values(), key=lambda g: (order.get(g["level"], 2), -g["count"]))
    return {"path": relative, "lines": total, "messages": rows[:30], "distinct": len(rows)}
