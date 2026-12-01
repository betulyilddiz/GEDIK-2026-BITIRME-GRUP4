import asyncio
import sqlite3
from datetime import datetime, timedelta, timezone

import pytest

import experiment_queue as eq
from study import create_study_tables


class FakeStudy:
    def __init__(self):
        self.runs = {}

    def start(self, service, *, fault_variant, load_profile, operator_note):
        run_id = f"r{len(self.runs) + 1}"
        self.runs[run_id] = {"id": run_id, "service": service, "phase": "baseline", "integrity": {"expired": False},
                             "windows": [{"collection": {}}, {"collection": None}], "control": None}
        return self.runs[run_id]

    def get(self, run_id):
        return self.runs.get(run_id)

    def cancel(self, run_id):
        self.runs[run_id]["phase"] = "cancelled"

    def fault(self, run_id):
        self.runs[run_id]["phase"] = "fault"


class FakeFaults:
    def __init__(self, study):
        self.study, self.flags, self.cleaned = study, {}, 0

    async def apply(self, run_id, mark):
        mark(run_id)
        self.study.runs[run_id]["control"] = {"state": "applied"}

    async def cleanup(self):
        self.cleaned += 1

    async def read(self, client):
        return {"flags": self.flags}


def build(tmp_path, healthy=True):
    db = sqlite3.connect(":memory:", check_same_thread=False)
    db.row_factory = sqlite3.Row
    create_study_tables(db)
    eq.create_tables(db)
    study = FakeStudy()
    faults = FakeFaults(study)
    users = []

    async def check(cfg, feature, service):
        return {"targets": {service: {"all_sources_observed": healthy, "missing_sources": [] if healthy else ["Jaeger"]}},
                "features": {"active_flags": []}}

    async def set_users(count):
        users.append(count)

    queue = eq.ExperimentQueue(lambda: db, study, faults, lambda: {}, check, set_users=set_users)
    return queue, study, faults, db, users


def run(coro):
    return asyncio.run(coro)


def test_add_rejects_manual_and_unknown_scenarios(tmp_path):
    queue, *_ = build(tmp_path)
    with pytest.raises(ValueError):
        queue.add([{"service": "payment", "fault_variant": "latency"}])
    with pytest.raises(ValueError):
        queue.add([{"service": "payment", "fault_variant": "7%"}])
    queue.add([{"service": "payment", "fault_variant": "25%", "repeats": 3}, {"service": "normal", "fault_variant": "none"}])
    summary = queue.summary()
    assert summary["total"] == 4 and summary["pending"] == 4 and summary["progress"] == 0


def test_full_lifecycle_runs_one_experiment_at_a_time_with_cooldown(tmp_path):
    queue, study, faults, db, _ = build(tmp_path)
    queue.add([{"service": "payment", "fault_variant": "25%", "repeats": 2}])
    run(queue.tick())                                        # starts the first item
    assert study.runs["r1"]["phase"] == "baseline" and queue.summary()["running"] == 1
    run(queue.tick())                                        # still measuring the normal part
    assert faults.cleaned == 0 and len(study.runs) == 1
    study.runs["r1"]["phase"] = "ready"
    run(queue.tick())                                        # applies the verified fault by itself
    assert study.runs["r1"]["phase"] == "fault"
    study.runs["r1"].update(phase="complete", control={"state": "restored"})
    run(queue.tick())                                        # confirms the system is normal again
    summary = queue.summary()
    assert summary["done"] == 1 and summary["pending"] == 1 and summary["cooldown_until"]
    run(queue.tick())                                        # cooldown: nothing new starts
    assert len(study.runs) == 1
    queue.set_state("cooldown_until", (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat())
    run(queue.tick())
    assert len(study.runs) == 2 and queue.summary()["running"] == 1


def test_resumes_after_restart_and_waits_for_fault_restore(tmp_path):
    queue, study, faults, db, _ = build(tmp_path)
    queue.add([{"service": "cart", "fault_variant": "100%"}])
    run(queue.tick())
    study.runs["r1"]["phase"] = "fault"
    restarted = eq.ExperimentQueue(lambda: db, study, faults, lambda: {}, queue.check_system, set_users=queue.set_users)
    study.runs["r1"].update(phase="complete", control={"state": "retry"})
    run(restarted.tick())
    assert restarted.summary()["running"] == 1               # the fault is not confirmed removed yet
    study.runs["r1"]["control"] = {"state": "restored"}
    run(restarted.tick())
    assert restarted.summary()["done"] == 1


def test_leftover_fault_flag_pauses_the_queue(tmp_path):
    queue, study, faults, db, _ = build(tmp_path)
    queue.add([{"service": "payment", "fault_variant": "50%", "repeats": 2}])
    run(queue.tick())
    study.runs["r1"].update(phase="complete", control={"state": "restored"})
    faults.flags = {"paymentFailure": {"state": "ENABLED", "defaultVariant": "50%", "variants": {"50%": 0.5, "off": 0}}}
    run(queue.tick())
    summary = queue.summary()
    assert summary["paused"] and "paymentFailure" in summary["last_error"]


def test_unhealthy_system_blocks_start_and_records_why(tmp_path):
    queue, study, *_ = build(tmp_path, healthy=False)
    queue.add([{"service": "payment", "fault_variant": "25%"}])
    run(queue.tick())
    assert not study.runs and "çağrı izi" in queue.summary()["last_error"]
    assert queue.summary()["pending"] == 1


def test_stop_cancels_running_and_pending_and_cleans_up(tmp_path):
    queue, study, faults, db, _ = build(tmp_path)
    queue.add([{"service": "payment", "fault_variant": "25%", "repeats": 3}])
    run(queue.tick())
    run(queue.stop())
    summary = queue.summary()
    assert summary["cancelled"] == 3 and summary["paused"] and study.runs["r1"]["phase"] == "cancelled" and faults.cleaned == 1


def test_high_load_is_raised_for_the_run_and_restored_afterwards(tmp_path):
    queue, study, faults, db, users = build(tmp_path)
    queue.add([{"service": "payment", "fault_variant": "100%", "load_profile": "high"}])
    run(queue.tick())                                        # raises the load, waits for it to settle
    assert users == [eq.HIGH_USERS] and not study.runs
    queue.set_state("cooldown_until", (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat())
    run(queue.tick())
    assert study.runs
    study.runs["r1"].update(phase="complete", control={"state": "restored"})
    run(queue.tick())
    assert users == [eq.HIGH_USERS, eq.NORMAL_USERS]


def test_an_order_flow_fault_does_not_start_while_checkout_gets_no_orders(tmp_path, monkeypatch):
    queue, study, *_ = build(tmp_path)

    async def silent(cfg, service, minutes):
        return 0.0
    monkeypatch.setattr(eq, "entry_traffic", silent)
    queue.add([{"service": "cart", "fault_variant": "100%"}])
    run(queue.tick())
    assert not study.runs and "checkout" in queue.summary()["last_error"]
    assert queue.summary()["pending"] == 1  # waits, is not thrown away
