"""Export the analysed windows of every valid experiment for the per-source model study.

Runs inside the analyzer container. Observed windows, labels and existing model scores come from the
stored analysis result (exactly what the dashboard shows); normal-period windows are rebuilt with the
analyzer's own feature code:

    docker cp rootlens/tools/model_veri_aktar.py rootlens-analyzer:/app/model_veri_aktar.py
    MSYS_NO_PATHCONV=1 docker exec rootlens-analyzer python model_veri_aktar.py /app/data/model_veri.json

Nothing is changed in the database; the output is a plain JSON file.
"""
import json
import sqlite3
import sys
import urllib.request
from collections import defaultdict
from datetime import datetime

from analysis import RANKING_METHODS, SOURCES, model_signals, normalize_service, parse_time, telemetry_features
from study import REFERENCE_WINDOWS, WINDOW, stored_windows
from week6 import get_event_time, preprocess

DB = "/app/data/rootlens.db"


def log_texts(rows):
    """(service, window_start iso) -> list of (severity text, body) of the experiment's stored logs."""
    found = defaultdict(list)
    for row in rows:
        if row.get("source") != "OpenSearch":
            continue
        payload = row.get("payload")
        payload = json.loads(payload) if isinstance(payload, str) else payload or {}
        document = payload.get("document") or {}
        body = document.get("body") or document.get("message")
        if isinstance(body, dict):
            body = body.get("stringValue") or json.dumps(body, ensure_ascii=False)
        if not body:
            continue
        stamp = get_event_time({**row, "payload": payload})
        if stamp is None:
            continue
        start = datetime.fromtimestamp(int(stamp.timestamp()) // 60 * 60, tz=stamp.tzinfo)
        level = str(document.get("severityText") or document.get("severity_text") or "")
        found[normalize_service(row["service"]), start.isoformat()].append((level, str(body)[:500]))
    return found


def variant(db, run_id):
    row = db.execute("SELECT applied_variant FROM study_controls WHERE run_id=?", (run_id,)).fetchone()
    return row[0] if row else None


def export_run(db, run):
    windows = stored_windows(db, run["id"])
    rows = [row for _, rs in windows for row in rs]
    reference = datetime.fromisoformat(run["reference_start"])
    control = reference + REFERENCE_WINDOWS * WINDOW
    end = windows[-1][0] + WINDOW
    # The stored result is exactly what the dashboard shows (same windows, labels and scores).
    result = json.loads(run["result"])
    samples, _ = telemetry_features(rows, (reference, control), (control, end), int(WINDOW.total_seconds()))
    all_windows, _ = preprocess(samples, int(WINDOW.total_seconds()))
    texts = log_texts(rows)

    def signal_block(window):
        return {name: [source, value] for name, (source, value, _) in model_signals(window).items()}

    references = []
    for window in all_windows:
        start, stop = parse_time(window["window_start"]), parse_time(window["window_end"])
        if reference <= start and stop <= control:
            references.append({"service": window["service"], "window_start": start.isoformat(),
                               "signals": signal_block(window),
                               "logs": texts.get((window["service"], start.isoformat()), [])})
    observed = []
    for window in result["windows"]:
        start = parse_time(window["window_start"])
        observed.append({
            "service": window["service"], "window_start": start.isoformat(),
            "stage": "control" if start < control + WINDOW else "fault",
            "expected": window["expected"], "expected_root": window["expected_root"],
            "signals": signal_block(window),
            "absent": sorted(source for source, item in window["evidence"].items() if item.get("signal") == "Telemetri kesildi"),
            "scores": {method: window["scores"].get(method) for method in (*RANKING_METHODS, *SOURCES, "IsolationForest")},
            "logs": texts.get((window["service"], start.isoformat()), []),
        })
    buckets = [{"window_start": parse_time(b["window_start"]).isoformat(), "expected_root": b["expected_root"],
                "edges": b["edges"], "assessed": b["assessed"]} for b in result["time_buckets"]]
    return {"id": run["id"], "service": run["service"], "started_at": run["started_at"],
            "variant": variant(db, run["id"]),
            "has_log_text": any(w["logs"] for w in observed + references),
            "references": references, "observed": observed, "buckets": buckets,
            "evaluation": {m: {k: v for k, v in r.items() if k in ("tp", "fp", "fn", "tn", "top1")}
                           for m, r in result["evaluation"]["methods"].items()}}


def main(out):
    valid = [item["id"] for item in json.load(urllib.request.urlopen("http://localhost:8002/study/sources"))["by_run"]]
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    runs = []
    for run_id in valid:
        run = db.execute("SELECT * FROM study_runs WHERE id=?", (run_id,)).fetchone()
        runs.append(export_run(db, run))
        print(run["service"], run_id[:8], "pencere", len(runs[-1]["observed"]), "log metni", runs[-1]["has_log_text"], flush=True)
    with open(out, "w", encoding="utf-8") as handle:
        json.dump({"exported_at": datetime.now().isoformat(), "runs": runs}, handle, ensure_ascii=False)
    print("yazıldı:", out, len(runs), "deney")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/app/data/model_veri.json")
