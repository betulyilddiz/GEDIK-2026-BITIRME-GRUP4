"""Read-only checks for the running installation, with an optional real AI request."""
import argparse
import json
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def request(base, path, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = Request(base + path, data=data, headers={"Content-Type": "application/json"})
    try:
        with urlopen(req, timeout=80) as response:
            return json.load(response)
    except HTTPError as error:
        try:
            message = json.load(error).get("detail", "HTTP " + str(error.code))
        except (ValueError, OSError):
            message = "HTTP " + str(error.code)
        raise RuntimeError(message) from error
    except (URLError, TimeoutError, ValueError) as error:
        raise RuntimeError("Analiz API'sine ulaşılamadı: " + type(error).__name__) from error


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", default="http://127.0.0.1:8002")
    parser.add_argument("--ai", action="store_true", help="Tanımlı anahtarla tek gerçek AI isteği gönderir; sağlayıcı kullanım ücreti doğabilir.")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--service", choices=("payment", "cart", "ad", "shipping"), default="payment")
    args = parser.parse_args(argv)
    try:
        path = "/system/check" if args.service == "payment" else "/system/check?service=" + args.service
        report = request(args.api, path)
        report["ai"] = request(args.api, "/assistant/status")
        if args.ai and report["ai"]["configured"]:
            answer = request(args.api, "/assistant/chat", {"purpose": "connection", "question": "RootLens'te anomali tespiti ile kök neden sıralamasının farkını iki kısa cümleyle açıkla. Deney verisi yoksa sonuç uydurma."})
            report["ai"]["live_request"] = "passed" if answer.get("text", "").strip() else "failed"
        else:
            report["ai"]["live_request"] = "not_run"
        text = json.dumps(report, ensure_ascii=False, indent=2)
        print(text)
        if args.output:
            args.output.write_text(text, encoding="utf-8")
        if args.ai and report["ai"]["live_request"] != "passed":
            return 3
        return 0 if report["targets"][args.service]["all_sources_observed"] else 2
    except RuntimeError as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
