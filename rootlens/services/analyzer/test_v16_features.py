"""V16: ablation, AUROC/AUPRC, root vs. affected roles, normal and manual scenarios, re-analysis."""
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import analysis
import main
import study as study_module
from preview import preset
from test_analysis import example_client

BASE = datetime(2026, 11, 14, 10, tzinfo=timezone.utc)


def test_ranking_quality_matches_hand_computed_values():
    auroc, auprc = analysis.ranking_quality([4.0, 2.0], [0.5, 2.0])
    # pairs: (4>0.5)=1, (4>2)=1, (2>0.5)=1, (2==2)=0.5 -> 3.5/4
    assert auroc == pytest.approx(0.875)
    # order: 4.0(+) | 2.0(+,-) tie block | 0.5(-): AP = (1*1/1 + 1*2/3) / 2
    assert auprc == pytest.approx((1 + 2 / 3) / 2)
    assert analysis.ranking_quality([1.0], []) == (None, None)


def test_api_reports_ablation_auroc_and_pairs_without_changing_main_methods(monkeypatch, tmp_path):
    client = example_client(monkeypatch, tmp_path)
    result = client.get("/analysis/run", params=preset()).json()
    assert result["analysis_version"] == analysis.ANALYSIS_VERSION
    assert set(result["evaluation"]["methods"]) == {"Prometheus", "OpenSearch", "Jaeger", "Fused"}
    assert set(result["ablation"]["methods"]) == set(analysis.ABLATION_METHODS)
    fused = result["evaluation"]["methods"]["Fused"]
    assert fused["auroc"] is not None and 0 <= fused["auroc"] <= 1
    window = result["windows"][0]
    for pair, (first, second) in analysis.PAIRS.items():
        if window["scores"][first] is not None and window["scores"][second] is not None:
            assert window["scores"][pair] == pytest.approx((window["scores"][first] + window["scores"][second]) / 2)


def scored(service, score):
    return {"service": service, "features": {"jaeger__span_error": {"mean": 1.0}}, "scores": {"Jaeger": score},
            "evidence": {"Jaeger": {"score": score, "raw_score": score}}}


def test_caller_of_failing_service_is_marked_affected_not_root():
    edges = {("checkout", "payment", "t1"), ("frontend", "checkout", "t1")}
    ranked = analysis.rank_services([scored("frontend", 2.0), scored("checkout", 4.0), scored("payment", 4.0)], "Jaeger", edges)
    roles = {item["service"]: item["role"] for item in ranked}
    assert ranked[0]["service"] == "payment" and roles["payment"] == "root_candidate"
    assert roles["checkout"] == "affected" and roles["frontend"] == "affected"
    assert ranked[0]["caller_services"] == ["checkout"]


def run_row(service, variant="100%", marked=True):
    return {"id": "r", "service": service, "reference_start": BASE.isoformat(),
            "fault_start": (BASE + timedelta(minutes=10)).isoformat(),
            "fault_marked_at": (BASE + timedelta(minutes=7, seconds=30)).isoformat() if marked else None,
            "configuration": json.dumps({"fault_variant": variant})}


def test_normal_scenario_labels_every_window_normal_and_has_no_root():
    windows = {BASE + timedelta(minutes=6), BASE + timedelta(minutes=10), BASE + timedelta(minutes=11)}
    labels = study_module.known_labels(run_row("normal"), windows)
    assert {item["service"] for item in labels} == {"*"}
    assert {item["label"] for item in labels} == {"normal"}
    assert all(item["root_cause_service"] is None for item in labels)


def rows_for(minutes, failing):
    rows = []
    for minute in minutes:
        start = BASE + timedelta(minutes=minute)
        for second in (5, 25, 45):
            stamp = start + timedelta(seconds=second)
            bad = minute in failing
            rows.append({"source": "Prometheus", "service": "payment", "metric": "error_rate", "value": 1.0 if bad else 0.0,
                         "collected_at": stamp.isoformat(), "payload": json.dumps({"sample_timestamp": stamp.timestamp()})})
            rows.append({"source": "Jaeger", "service": "payment", "metric": "span_duration_ms", "value": 900.0 if bad else 10.0 + second / 10,
                         "collected_at": stamp.isoformat(), "payload": json.dumps({
                             "trace_id": f"t{minute}{second}", "span_id": f"s{minute}{second}", "kind": 2,
                             "status": {"code": 2} if bad else {}, "start_time_unix_nano": str(int(stamp.timestamp() * 1e9))})})
    return rows


def test_detection_delay_is_deterministic_from_the_alarmed_window():
    minutes = [*range(7), 10, 11, 12]
    windows = [(BASE + timedelta(minutes=m), [r for r in rows_for(minutes, {10, 11, 12})
                                             if datetime.fromisoformat(r["collected_at"]).minute == (BASE + timedelta(minutes=m)).minute])
               for m in minutes]
    run = run_row("payment")
    result, detection = study_module.evaluate_run(run, windows)
    assert result["timing_ms"]["total_ms"] > 0
    # first fault window 10:10-10:11 + 20 s ingestion wait - confirmation at 10:07:30 = 230 s
    assert detection["Prometheus"] == pytest.approx(230.0)
    assert study_module.merge_detection({"Prometheus": 241.0}, detection)["Prometheus"] == 241.0


def test_manual_latency_variant_is_never_applied_through_feature_flags(monkeypatch):
    import asyncio
    import fault_control
    run = {"phase": "ready", "integrity": {"expired": False}, "service": "payment", "flag": "paymentFailure",
           "configuration": {"fault_variant": "latency"},
           "result": {"model": {"services": {"payment": {"training_windows": 6}}}, "evaluation": {"common_windows": 3}}}
    control = fault_control.FaultControl(lambda: None, lambda run_id: run)
    with pytest.raises(HTTPException) as error:
        asyncio.run(control.apply("r", lambda run_id: None))
    assert error.value.status_code == 409 and "ODEME-YAVASLAT" in error.value.detail


def test_normal_scenario_advances_without_touching_flags(monkeypatch):
    import asyncio
    import fault_control
    run = {"phase": "ready", "integrity": {"expired": False}, "service": "normal", "flag": None,
           "configuration": {"fault_variant": "none"},
           "result": {"model": {"services": {}}, "evaluation": {"common_windows": 5}}}
    marked = []
    control = fault_control.FaultControl(lambda: None, lambda run_id: run)
    monkeypatch.setattr(fault_control.httpx, "AsyncClient", lambda **kw: (_ for _ in ()).throw(AssertionError("flag API used")))
    assert asyncio.run(control.apply("r", lambda run_id: marked.append(run_id) or {"phase": "fault"})) == {"phase": "fault"}
    assert marked == ["r"]


def test_api_accepts_normal_scenario_and_latency_variant(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "DB_PATH", str(tmp_path / "s.db"))
    main.initialise()
    client = TestClient(main.app)
    options = client.get("/study/options").json()
    assert "normal" in options and "latency" in options["payment"]["variants"]
    started = client.post("/study/runs", json={"service": "normal"})
    assert started.status_code == 201 and started.json()["flag"] is None
    client.post(f"/study/runs/{started.json()['id']}/stop")
    assert client.post("/study/runs", json={"service": "payment", "fault_variant": "latency"}).status_code == 201


def test_ai_evidence_names_algorithms_roles_and_scenario(monkeypatch, tmp_path):
    from assistant import summarize_analysis
    client = example_client(monkeypatch, tmp_path)
    result = client.get("/analysis/run", params=preset()).json()
    summary = summarize_analysis(result, "Fused", result["time_buckets"][2]["window_start"])
    assert set(summary["pipeline"]) == {"anomaly_detection", "root_cause_ranking", "ai"}
    assert all("role" in candidate for candidate in summary["selected_window"]["candidates"])
    scores = [item["score"] or 0 for item in summary["selected_window"]["services"]]
    assert scores == sorted(scores, reverse=True)


def test_ai_scenario_names_only_the_mechanism_of_this_variant():
    flagged = main.scenario_evidence({"service": "payment", "flag": "paymentFailure", "configuration": {"fault_variant": "100%"},
                                      "scenario": main.SCENARIO_OPTIONS["payment"]})
    assert flagged["flag"] == "paymentFailure" and "ODEME" not in json.dumps(flagged, ensure_ascii=False)
    latency = main.scenario_evidence({"service": "payment", "flag": "paymentFailure", "configuration": {"fault_variant": "latency"},
                                      "scenario": main.SCENARIO_OPTIONS["payment"]})
    assert latency["flag"] is None and "ODEME-NORMAL" in latency["mechanism"]
    normal = main.scenario_evidence({"service": "normal", "flag": None, "configuration": {"fault_variant": "none"},
                                     "scenario": main.SCENARIO_OPTIONS["normal"]})
    assert normal["controlled"] is False and normal["flag"] is None


def test_variant_specific_flags_for_crash_and_cpu_scenarios():
    assert study_module.run_flag("payment", "unreachable") == ("paymentUnreachable", "on")
    assert study_module.run_flag("ad", "highcpu") == ("adHighCpu", "on")
    assert study_module.run_flag("payment", "50%") == ("paymentFailure", "50%")


def test_apply_writes_the_variant_flag_and_value(monkeypatch, tmp_path):
    import asyncio
    import httpx
    import fault_control
    flags = {"paymentFailure": {"state": "ENABLED", "defaultVariant": "off", "variants": {"off": 0, "100%": 1}},
             "paymentUnreachable": {"state": "ENABLED", "defaultVariant": "off", "variants": {"off": False, "on": True}}}
    writes = []

    def handler(request):
        if request.url.path.endswith("/api/write"):
            data = json.loads(request.content)["data"]
            writes.append({k: v["defaultVariant"] for k, v in data["flags"].items()})
            flags.update(data["flags"])
            return httpx.Response(200, json={})
        return httpx.Response(200, json={"flags": flags})
    factory = httpx.AsyncClient
    monkeypatch.setattr(fault_control.httpx, "AsyncClient", lambda **kw: factory(transport=httpx.MockTransport(handler), **kw))
    monkeypatch.setattr(main, "DB_PATH", str(tmp_path / "f.db"))
    main.initialise()
    run = {"id": "r", "phase": "ready", "integrity": {"expired": False}, "service": "payment",
           "flag": "paymentUnreachable", "flag_value": "on", "configuration": {"fault_variant": "unreachable"},
           "result": {"model": {"services": {"payment": {"training_windows": 6}}}, "evaluation": {"common_windows": 3}}}
    control = fault_control.FaultControl(main.connection, lambda run_id: run)
    asyncio.run(control.apply("r", lambda run_id: {"phase": "fault"}))
    assert writes[-1] == {"paymentFailure": "off", "paymentUnreachable": "on"}


def test_normal_scenario_windows_are_saved_and_analysed(monkeypatch, tmp_path):
    """Regression: saving a normal-scenario window crashed with KeyError('normal') in the audit."""
    import asyncio
    monkeypatch.setattr(main, "DB_PATH", str(tmp_path / "n.db"))
    main.initialise()
    clock = [BASE]

    async def collect(start, end, trace_service):
        rows = [r for r in rows_for([start.minute], set()) if True]
        samples = [{**r, "payload": json.loads(r["payload"])} for r in rows]
        for sample in samples:
            stamp = datetime.fromisoformat(sample.pop("collected_at"))
            sample["payload"]["sample_timestamp"] = stamp.timestamp()
        return {"collected_at": end.isoformat(), "sources": {"Prometheus": "ok", "Jaeger": "ok"},
                "samples": samples, "issues": [], "sample_limits_reached": []}
    study = study_module.Study(main.connection, collect, clock=lambda: clock[0])
    run = study.start("normal")
    assert run["flag"] is None
    for minute in range(1, 9):
        clock[0] = BASE + timedelta(minutes=minute, seconds=25)
        asyncio.run(study.advance())
    saved = study.get(run["id"])
    assert sum(bool(w["collection"]) for w in saved["windows"]) == 7
    assert saved["phase"] == "ready"
    assert saved["windows"][0]["collection"]["operation_audit"]["state"] == "not_applicable"
