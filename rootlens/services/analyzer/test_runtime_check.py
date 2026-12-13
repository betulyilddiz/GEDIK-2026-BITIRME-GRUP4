import pytest
import check_runtime


@pytest.mark.parametrize("configured, run_ai, exit_code", [(False,False,0), (False,True,3), (True,True,0)])
def test_runtime_check_distinguishes_real_ai_request_from_configuration(monkeypatch, configured, run_ai, exit_code, tmp_path):
    calls=[]
    def request(base,path,payload=None):
        calls.append(path)
        if path=="/system/check": return {"targets":{"payment":{"all_sources_observed":True}}}
        if path=="/assistant/status": return {"configured":configured,"provider":"Gemini"}
        return {"text":"Gerçek bağlantı için test yanıtı"}
    monkeypatch.setattr(check_runtime,"request",request)
    output=tmp_path/"check.json"
    args=["--output",str(output)]+(["--ai"] if run_ai else [])
    assert check_runtime.main(args)==exit_code
    assert ("/assistant/chat" in calls)==(configured and run_ai)
    assert output.is_file()


def test_runtime_check_returns_failure_when_target_has_no_data(monkeypatch):
    monkeypatch.setattr(check_runtime,"request",lambda base,path,payload=None: {"targets":{"cart":{"all_sources_observed":False}}} if path=="/system/check?service=cart" else {"configured":False})
    assert check_runtime.main(["--service","cart"])==2


def test_runtime_check_api_failure_is_explained(monkeypatch,capsys):
    def request(*args): raise RuntimeError("Servis erişilemiyor")
    monkeypatch.setattr(check_runtime,"request",request)
    assert check_runtime.main([])==1
    assert "Servis erişilemiyor" in capsys.readouterr().out
