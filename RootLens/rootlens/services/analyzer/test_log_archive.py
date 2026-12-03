import asyncio
import io
import json
import zipfile
from datetime import datetime, timezone

import log_archive
from log_archive import LogArchiver, classify, export_zip, group, run_periods, write_files


def doc(service, severity, body, stamp="2026-12-02T10:00:05Z", trace="abc"):
    return {"@timestamp": stamp, "severityNumber": severity, "severityText": "ERROR" if severity >= 17 else "INFO",
            "body": body, "traceId": trace, "resource": {"service.name": service}}


def test_payment_and_app_lines_split_by_health():
    assert classify(doc("payment", 9, "Transaction complete.")) == ("odeme", "saglikli", "payment", "info")
    assert classify(doc("payment", 17, "Payment request failed. Invalid token."))[:2] == ("odeme", "sagliksiz")
    assert classify(doc("cart", 13, "slow"))[:2] == ("uygulama", "sagliksiz")
    assert classify(doc("frontend", 9, "GET /"))[:2] == ("uygulama", "saglikli")
    assert classify(doc("otelcol-contrib", 17, "collector noise")) is None


def test_files_keep_the_original_message_and_document(tmp_path):
    original = doc("payment", 17, "Payment request failed. Invalid token. demo.user_context.loyalty_level=gold")
    added = write_files(tmp_path, group([("id-1", original), ("id-2", doc("checkout", 9, "order placed"))]))
    assert added == {"odeme/2026-12-02_sagliksiz.log": 1, "uygulama/checkout/2026-12-02_saglikli.log": 1}   # every service its own folder
    line = (tmp_path / "odeme" / "2026-12-02_sagliksiz.log").read_text(encoding="utf-8")
    assert "| ERROR | payment | Payment request failed. Invalid token. demo.user_context.loyalty_level=gold | trace=abc" in line
    raw = json.loads((tmp_path / "odeme" / "2026-12-02_sagliksiz.jsonl").read_text(encoding="utf-8"))
    assert raw == {"_id": "id-1", "_source": original}   # unchanged
    assert not (tmp_path / "uygulama" / "checkout" / "2026-12-02_saglikli.jsonl").exists()   # healthy app lines: text only


def test_old_daily_files_are_removed(tmp_path):
    (tmp_path / "odeme").mkdir()
    old, new = tmp_path / "odeme" / "2026-11-20_saglikli.log", tmp_path / "odeme" / "2026-12-02_saglikli.log"
    old.write_text("x")
    new.write_text("y")
    LogArchiver(lambda: {}, root=tmp_path).prune(datetime(2026, 12, 2, tzinfo=timezone.utc))
    assert not old.exists() and new.exists()


def test_archiver_continues_from_where_it_left_off(tmp_path, monkeypatch):
    calls = []

    async def fake_fetch(cfg, start, end):
        calls.append((start, end))
        return [("x", doc("payment", 9, "ok", stamp=start.isoformat().replace("+00:00", "Z")))]

    monkeypatch.setattr(log_archive, "fetch", fake_fetch)
    archiver = LogArchiver(lambda: {"logs_url": "http://opensearch"}, root=tmp_path)
    now = datetime(2026, 12, 2, 10, 30, 30, tzinfo=timezone.utc)
    asyncio.run(archiver.step(now))
    asyncio.run(archiver.step(datetime(2026, 12, 2, 10, 32, 30, tzinfo=timezone.utc)))
    assert calls[1][0] == calls[0][1]          # no gap, no overlap
    assert archiver.status()["files"] == ["odeme/2026-12-02_saglikli.log"]


def test_experiment_export_has_normal_and_fault_period(monkeypatch):
    async def fake_fetch(cfg, start, end):
        return [("a", doc("payment", 17 if start.minute >= 5 else 9, "msg", stamp=start.isoformat()))]

    monkeypatch.setattr(log_archive, "fetch", fake_fetch)
    run = {"window_seconds": 60, "windows": [
        {"start": "2026-12-02T10:00:00+00:00", "stage": "control"}, {"start": "2026-12-02T10:01:00+00:00", "stage": "control"},
        {"start": "2026-12-02T10:05:00+00:00", "stage": "fault"}]}
    periods = run_periods(run)
    assert list(periods) == ["normal_donem", "ariza_donemi"]
    data, counts = asyncio.run(export_zip({}, periods, "test"))
    names = zipfile.ZipFile(io.BytesIO(data)).namelist()
    assert "normal_donem/odeme/saglikli.jsonl" in names and "normal_donem/uygulama/checkout/saglikli.jsonl" not in names
    assert "normal_donem/odeme/saglikli.log" in names and "ariza_donemi/odeme/sagliksiz.log" in names and "BENIOKU.txt" in names
    assert counts["normal_donem/odeme/saglikli.log"] == 1 and counts["ariza_donemi/odeme/sagliksiz.log"] == 1


def test_file_list_and_tail_read_the_files_back(tmp_path):
    rows = [("a", doc("payment", 9, f"line {i}", stamp=f"2026-12-02T10:00:{i:02d}Z")) for i in range(30)] + [("b", doc("cart", 17, "cart broke"))]
    write_files(tmp_path, group(rows))
    files = {f["path"]: f for f in log_archive.list_files(tmp_path)}
    assert files["odeme/2026-12-02_saglikli.log"]["service"] == "payment" and files["odeme/2026-12-02_saglikli.log"]["raw"]
    assert files["uygulama/cart/2026-12-02_sagliksiz.log"]["service"] == "cart" and files["uygulama/cart/2026-12-02_sagliksiz.log"]["health"] == "sagliksiz"
    view = log_archive.tail(tmp_path, "odeme/2026-12-02_saglikli.log", limit=5)
    assert [line.split(" | ")[3] for line in view["lines"]] == [f"line {i}" for i in range(25, 30)]   # newest five, oldest first
    assert log_archive.tail(tmp_path, "odeme/2026-12-02_saglikli.log", limit=50, text="line 7")["lines"][0].endswith("trace=abc")
    assert log_archive.tail(tmp_path, "../secret.log") is None


def test_every_finished_experiment_gets_its_own_log_folder(tmp_path, monkeypatch):
    async def fake_fetch(cfg, start, end):
        return [] if start.minute < 5 else [("a", doc("payment", 17, "Payment request failed.", stamp=start.isoformat()))]

    monkeypatch.setattr(log_archive, "fetch", fake_fetch)
    run = {"id": "r1", "service": "payment", "fault_variant": "100%", "started_at": "2026-12-01T10:00:00+00:00",
           "completed_at": "2026-12-01T10:10:00+00:00", "phase": "complete", "window_seconds": 60, "windows": [
               {"start": "2026-12-01T10:00:00+00:00", "stage": "control"}, {"start": "2026-12-01T10:05:00+00:00", "stage": "fault"}]}
    stored = [("cart", {"@timestamp": "2026-12-01T10:00:20Z", "severityNumber": 9, "body": "stored line", "_id": "s1"})]
    archiver = LogArchiver(lambda: {}, root=tmp_path, runs=lambda: [run], get_run=lambda _id: run, stored=lambda _id: stored)
    assert asyncio.run(archiver.sync_runs()) == ["r1"]
    assert asyncio.run(archiver.sync_runs()) == []                       # written once
    folder = tmp_path / "deneyler" / "2026-12-01_1000_payment_100"
    assert (folder / "ariza_donemi" / "odeme" / "sagliksiz.log").read_text(encoding="utf-8").count("Payment request failed.") == 1
    assert "stored line" in (folder / "normal_donem" / "uygulama" / "cart" / "saglikli.log").read_text(encoding="utf-8")   # OpenSearch empty: stored copy
    meta = log_archive.list_runs(tmp_path)[0]
    assert meta["id"] == "r1" and meta["counts"]["ariza_donemi/odeme/sagliksiz.log"] == 1
    assert all(not f["path"].startswith("deneyler") for f in log_archive.list_files(tmp_path))   # daily list stays apart
    LogArchiver(lambda: {}, root=tmp_path).prune(datetime(2027, 1, 1, tzinfo=timezone.utc))
    assert folder.exists() and (folder / "deney.json").exists()                                   # never pruned


def test_summary_groups_identical_messages(tmp_path):
    rows = [("a", doc("payment", 17, f"Payment request failed. Invalid token. id={i}abcdef12", stamp=f"2026-12-02T10:00:{i:02d}Z")) for i in range(5)]
    rows += [("b", doc("payment", 9, "Charge request received."))]
    write_files(tmp_path, group(rows))
    s = log_archive.summarize(tmp_path, "odeme/2026-12-02_sagliksiz.log")
    assert s["lines"] == 5 and len(s["messages"]) == 1 and s["messages"][0]["count"] == 5
    assert s["messages"][0]["example"].startswith("Payment request failed. Invalid token.")


def test_the_cause_of_a_failure_is_shown_from_the_original_attributes(tmp_path):
    failed = doc("frontend", 17, "API request failed")
    failed["attributes"] = {"exception.message": "9 FAILED_PRECONDITION: Can't access cart storage.", "http.response.status_code": 500,
                            "http.request.method": "POST", "url.path": "/api/cart"}
    line = log_archive.text_line(failed, "frontend", "error")
    assert "| API request failed | http=500 POST /api/cart | exception=9 FAILED_PRECONDITION: Can't access cart storage. | trace=abc" in line
    assert "(metin saklanmamış)" in log_archive.text_line({"@timestamp": "t"}, "cart", "error")
