"""Bounded, persistent trace reconciliation after native faults are restored."""
import asyncio
import json
from collections import Counter
from datetime import datetime, timedelta

from analysis import analyze, RANKING_METHODS
from evidence import operation_audit
from week6 import normalize_service

HORIZON = timedelta(minutes=6)


def create_tables(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS study_late_checks (
            run_id TEXT NOT NULL, window_start TEXT NOT NULL, due_at TEXT NOT NULL,
            deadline TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
            state TEXT NOT NULL DEFAULT 'pending', added INTEGER NOT NULL DEFAULT 0,
            checked_at TEXT, error TEXT NOT NULL DEFAULT '',
            PRIMARY KEY(run_id, window_start)
        );
        CREATE TABLE IF NOT EXISTS study_late_revisions (
            id INTEGER PRIMARY KEY, run_id TEXT NOT NULL, checked_at TEXT NOT NULL,
            window_start TEXT NOT NULL, added INTEGER NOT NULL, evaluation TEXT NOT NULL
        );
    """)


def enqueue(db, run_id, windows, now):
    for start, _ in windows:
        deadline = max(start + timedelta(minutes=1) + HORIZON, now + timedelta(seconds=5))
        db.execute("INSERT OR IGNORE INTO study_late_checks(run_id,window_start,due_at,deadline) VALUES(?,?,?,?)",
                   (run_id, start.isoformat(), (now + timedelta(seconds=5)).isoformat(), deadline.isoformat()))


def status(db, run_id):
    rows = db.execute("SELECT * FROM study_late_checks WHERE run_id=?", (run_id,)).fetchall()
    if not rows:
        return None
    pending = sum(r["state"] == "pending" for r in rows)
    failed = sum(r["state"] == "failed" for r in rows)
    return {"state": "pending" if pending else "partial" if failed else "checked",
            "pending_windows": pending, "failed_windows": failed, "total_windows": len(rows),
            "added_spans": sum(r["added"] for r in rows), "horizon_seconds": int(HORIZON.total_seconds()),
            "last_checked_at": max((r["checked_at"] for r in rows if r["checked_at"]), default=None),
            "note": "Örneklenmiş trace kayıtları en fazla iki kez yeniden okunur. Kontrolün bitmesi tüm çağrıların eksiksiz olduğu garantisi değildir."}


def _identity(row):
    payload = json.loads(row["payload"])
    return (payload.get("trace_id"), payload.get("span_id"))


async def reconcile_one(study):
    if study.late_collect is None:
        return False
    now = study.clock()
    with study.connection() as db:
        job = db.execute("""SELECT j.* FROM study_late_checks j JOIN study_runs r ON r.id=j.run_id
            LEFT JOIN study_controls c ON c.run_id=r.id
            WHERE j.state='pending' AND j.due_at<=? AND r.phase='complete'
              AND (c.state IS NULL OR c.state='restored')
            ORDER BY j.due_at,j.window_start LIMIT 1""", (now.isoformat(),)).fetchone()
        if job is None:
            return False
        run = db.execute("SELECT * FROM study_runs WHERE id=?", (job["run_id"],)).fetchone()
    start = datetime.fromisoformat(job["window_start"])
    error, snapshot = "", None
    try:
        snapshot = await asyncio.wait_for(study.late_collect(start, start + timedelta(minutes=1), run["service"]), 65)
        if snapshot["sources"].get("Jaeger") not in ("ok", "empty"):
            statuses = snapshot.get("trace_query_statuses", {})
            error = "Geç trace kontrolünde kaynak yanıtı eksik." + (" " + ", ".join(f"{key}: {value}" for key, value in statuses.items()) if statuses else "")
    except Exception:
        error = "Geç trace kontrolü tamamlanamadı."
    await asyncio.to_thread(_commit, study, dict(job), snapshot, error)
    return True


def _commit(study, job, snapshot, error):
    from study import window_rows, evaluate_run, stored_windows
    checked = study.clock()
    start = datetime.fromisoformat(job["window_start"])
    with study.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        current = db.execute("SELECT * FROM study_late_checks WHERE run_id=? AND window_start=?", (job["run_id"], job["window_start"])).fetchone()
        if current["state"] != "pending" or current["attempts"] != job["attempts"]:
            return
        terminal = checked >= datetime.fromisoformat(job["deadline"]) or current["attempts"] >= 1
        state = ("failed" if error else "checked") if terminal else "pending"
        added = 0
        # Preserve valid observations even when another query failed.
        # The job still remains incomplete/failed and cannot enter the pooled report.
        if snapshot and isinstance(snapshot.get("samples"), list):
            saved = db.execute("SELECT snapshot FROM study_windows WHERE run_id=? AND window_start=?", (job["run_id"], job["window_start"])).fetchone()
            archive = json.loads(saved["snapshot"])
            identities = {_identity(r) for r in archive["rows"] if r["source"] == "Jaeger"}
            for row in window_rows(snapshot, start):
                if row["source"] != "Jaeger":
                    continue
                key = _identity(row)
                if all(key) and key not in identities:
                    archive["rows"].append(row)
                    identities.add(key)
                    added += 1
            if added:
                run = db.execute("SELECT * FROM study_runs WHERE id=?", (job["run_id"],)).fetchone()
                summary = archive["summary"]
                summary["counts"] = dict(Counter(r["source"] for r in archive["rows"]))
                summary["target_counts"] = dict(Counter(r["source"] for r in archive["rows"] if normalize_service(r["service"]) == run["service"]))
                summary["operation_audit"] = operation_audit(archive["rows"], run["service"])
                summary["late_updated_at"] = checked.isoformat()
                summary["reconciled_trace_status"] = snapshot["sources"]["Jaeger"]
                summary["late_trace_limits"] = snapshot.get("sample_limits_reached", [])
                summary["late_reader_policy"] = "streamed_envelopes_v1"
                db.execute("UPDATE study_windows SET snapshot=? WHERE run_id=? AND window_start=?",
                           (json.dumps(archive, ensure_ascii=False), job["run_id"], job["window_start"]))
                # Late spans can change scores; detection stays tied to the window, not the check time.
                result, computed = evaluate_run(run, stored_windows(db, job["run_id"]))
                detection = json.loads(run["detection"])
                # An alarm that needed late spans was only possible now: never backdate it.
                elapsed = round((checked - datetime.fromisoformat(run["fault_marked_at"])).total_seconds(), 2)
                for method in computed:
                    detection.setdefault(method, elapsed)
                db.execute("UPDATE study_runs SET result=?,detection=? WHERE id=?", (json.dumps(result, ensure_ascii=False), json.dumps(detection), run["id"]))
                db.execute("INSERT INTO study_late_revisions(run_id,checked_at,window_start,added,evaluation) VALUES(?,?,?,?,?)",
                           (run["id"], checked.isoformat(), start.isoformat(), added, json.dumps(result["evaluation"])))
        db.execute("UPDATE study_late_checks SET attempts=attempts+1,state=?,due_at=deadline,checked_at=?,error=?,added=added+? WHERE run_id=? AND window_start=?",
                   (state, checked.isoformat(), error, added, job["run_id"], job["window_start"]))
