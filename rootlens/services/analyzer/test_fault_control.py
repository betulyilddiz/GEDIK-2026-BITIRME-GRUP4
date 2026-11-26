import asyncio
import copy
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

import fault_control
import main
from fault_control import FaultControl
from study import Study, SCENARIO_OPTIONS


def ready_study(monkeypatch, tmp_path, service="payment"):
    monkeypatch.setattr(main,"DB_PATH",str(tmp_path/"control.db"));main.initialise()
    clock=[datetime(2026,11,12,10,tzinfo=timezone.utc)]
    study=Study(main.connection,None,lambda:clock[0])
    run=study.start(service)
    clock[0]+=timedelta(minutes=8)
    result={"model":{"services":{service:{"training_windows":6}}},"evaluation":{"common_windows":1}}
    with main.connection() as db:
        db.execute("UPDATE study_runs SET phase='ready', result=? WHERE id=?",(json.dumps(result),run["id"]))
    monkeypatch.setattr(main,"study",study)
    control=FaultControl(main.connection,study.get)
    monkeypatch.setattr(main,"fault_controls",control)
    return study,control,run["id"],clock


def feature_transport(monkeypatch, *, reject_write=False):
    flags={"paymentFailure":{"defaultVariant":"off","state":"ENABLED","variants":{"off":0,"25%":.25,"50%":.5,"100%":1}},
           "cartFailure":{"defaultVariant":"off","state":"ENABLED","variants":{"off":0,"100%":1}},
           "unrelated":{"defaultVariant":"off","state":"ENABLED","variants":{"off":0,"on":1}}}
    writes=[]
    def provider(request):
        if request.method=="GET": return httpx.Response(200,json={"flags":copy.deepcopy(flags)})
        if reject_write: return httpx.Response(503)
        payload=json.loads(request.content)["data"]
        writes.append(copy.deepcopy(payload));flags.clear();flags.update(payload["flags"])
        return httpx.Response(200,json={})
    factory=httpx.AsyncClient
    monkeypatch.setattr(fault_control.httpx,"AsyncClient",lambda **kw:factory(transport=httpx.MockTransport(provider),**kw))
    return flags,writes


def test_automatic_fault_is_verified_and_restored_on_stop(monkeypatch,tmp_path):
    study,control,run_id,clock=ready_study(monkeypatch,tmp_path)
    flags,writes=feature_transport(monkeypatch)
    flags["unrelated"]["description"]="preserve me"
    client=TestClient(main.app)
    response=client.post(f"/study/runs/{run_id}/apply-fault")
    assert response.status_code==200
    assert response.json()["phase"]=="fault"
    assert response.json()["control"]["state"]=="applied"
    assert flags["paymentFailure"]["defaultVariant"]=="100%"
    assert client.post(f"/study/runs/{run_id}/apply-fault").status_code==409
    stopped=client.post(f"/study/runs/{run_id}/stop")
    assert stopped.status_code==200
    assert stopped.json()["control"]["state"]=="restored"
    assert flags["paymentFailure"]["defaultVariant"]=="off"
    assert flags["unrelated"]["description"]=="preserve me"
    assert len(writes)==2


def test_expired_reference_cannot_enable_fault(monkeypatch,tmp_path):
    study,control,run_id,clock=ready_study(monkeypatch,tmp_path)
    flags,writes=feature_transport(monkeypatch)
    clock[0]+=timedelta(days=2)
    client=TestClient(main.app)
    assert client.get(f"/study/runs/{run_id}").json()["integrity"]["expired"] is True
    assert client.post(f"/study/runs/{run_id}/fault").status_code==409
    assert client.post(f"/study/runs/{run_id}/apply-fault").status_code==409
    assert writes==[]
    assert client.post(f"/study/runs/{run_id}/stop").status_code==200
    assert client.post("/study/runs",json={"service":"cart"}).status_code==201


def test_outside_flag_change_is_not_overwritten_on_restore(monkeypatch,tmp_path):
    study,control,run_id,_=ready_study(monkeypatch,tmp_path)
    flags,writes=feature_transport(monkeypatch)
    asyncio.run(control.apply(run_id,study.fault))
    flags["paymentFailure"]["defaultVariant"]="25%"
    study.cancel(run_id)
    asyncio.run(control.cleanup())
    assert flags["paymentFailure"]["defaultVariant"]=="25%"
    assert study.get(run_id)["control"]["state"]=="conflict"
    assert len(writes)==1


def test_failed_flag_write_does_not_mark_fault(monkeypatch,tmp_path):
    study,control,run_id,_=ready_study(monkeypatch,tmp_path)
    flags,writes=feature_transport(monkeypatch,reject_write=True)
    response=TestClient(main.app).post(f"/study/runs/{run_id}/apply-fault")
    assert response.status_code==502
    assert study.get(run_id)["phase"]=="ready"
    assert flags["paymentFailure"]["defaultVariant"]=="off"


def test_cleanup_resumes_after_process_restart(monkeypatch,tmp_path):
    study,control,run_id,_=ready_study(monkeypatch,tmp_path)
    flags,writes=feature_transport(monkeypatch)
    asyncio.run(control.apply(run_id,study.fault))
    with main.connection() as db: db.execute("UPDATE study_runs SET phase='complete' WHERE id=?",(run_id,))
    restarted=FaultControl(main.connection,study.get)
    asyncio.run(restarted.cleanup())
    assert flags["paymentFailure"]["defaultVariant"]=="off"
    assert study.get(run_id)["control"]["state"]=="restored"


@pytest.mark.parametrize("service,variant",[("payment","100%"),("cart","50%"),("ad","on"),("shipping","5sec"),("shipping","10sec")])
def test_four_native_targets_are_validated(monkeypatch,tmp_path,service,variant):
    monkeypatch.setattr(main,"DB_PATH",str(tmp_path/"targets.db"));main.initialise()
    monkeypatch.setattr(main,"study",Study(main.connection,None))
    client=TestClient(main.app)
    assert set(client.get("/study/options").json())==set(SCENARIO_OPTIONS)
    response=client.post("/study/runs",json={"service":service,"fault_variant":variant})
    assert response.status_code==201
    assert response.json()["configuration"]["fault_variant"]==variant
    assert client.post("/study/runs",json={"service":"shipping","fault_variant":"100%"}).status_code==422
