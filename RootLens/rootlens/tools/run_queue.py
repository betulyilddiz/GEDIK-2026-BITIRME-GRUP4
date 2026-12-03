"""Run repeated real Astronomy Shop experiments unattended, exactly like the dashboard buttons.

Queue file: one experiment per line, "service variant [normal|high]", e.g.
    payment 100%
    payment latency          (applies tc netem to the payment container, removes it afterwards)
    payment 100% high        (40 load-generator users during the run instead of 20)
    normal none
Finished lines move to done.txt next to the queue. Create a file named PAUSE in the same folder to
stop before the next experiment (a running one always finishes and its fault is always undone).
Between experiments it waits 150 s so the previous fault leaves Prometheus' 2-minute rate window.

Usage: python rootlens/tools/run_queue.py <folder-with-queue.txt>
"""
import json
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "http://127.0.0.1:8002"
LOADGEN = "http://localhost:8080/loadgen"
NORMAL_USERS, HIGH_USERS = 20, 40
WASHOUT = 150
HERE = Path(sys.argv[1])
QUEUE, DONE, STATE = HERE / "queue.txt", HERE / "done.txt", HERE / "runner_state.txt"
NETEM = ["docker", "run", "--rm", "--network", "container:payment", "--cap-add", "NET_ADMIN", "rootlens-netem", "sh", "-c"]


def call(method, path, body=None, attempts=40):
    for _ in range(attempts):
        try:
            data = json.dumps(body).encode() if body is not None else None
            req = urllib.request.Request(API + path, data=data, method=method, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=90) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            time.sleep(6)  # analyzer restarting or computer waking up
    raise RuntimeError("analyzer unreachable")


def log(*parts):
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(p) for p in parts)
    print(line, flush=True)
    with (HERE / "runner.log").open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")


def set_users(count):
    body = urllib.parse.urlencode({"user_count": count, "spawn_rate": 5}).encode()
    with urllib.request.urlopen(urllib.request.Request(LOADGEN + "/swarm", data=body, method="POST"), timeout=30) as response:
        log("load-generator users", count, response.status)


def netem(command):
    out = subprocess.run(NETEM + [command], capture_output=True, text=True)
    log("netem", command.split()[2], out.returncode, out.stdout.strip(), out.stderr.strip())
    return out.returncode == 0


def run_one(service, variant, load):
    status, run = call("POST", "/study/runs", {"service": service, "fault_variant": variant, "load_profile": load,
                                               "operator_note": f"run_queue.py · {HIGH_USERS if load == 'high' else NORMAL_USERS} HTTP kullanıcı"})
    if status != 201:
        log("start failed", service, variant, status, run)
        return None
    rid = run["id"]
    log("started", service, variant, load, rid)
    STATE.write_text(f"running {rid}", encoding="utf-8")
    while run["phase"] == "baseline":
        time.sleep(15)
        _, run = call("GET", f"/study/runs/{rid}")
    if run["phase"] != "ready":
        log("baseline ended in", run["phase"], rid)
        return rid
    latency = variant == "latency"
    if latency and not netem("tc qdisc replace dev eth0 root netem delay 500ms && tc qdisc show dev eth0"):
        call("POST", f"/study/runs/{rid}/stop")
        return rid
    try:
        flagged = run.get("flag") and not latency
        status, applied = call("POST", f"/study/runs/{rid}/{'apply-fault' if flagged else 'fault'}")
        log("fault", status, applied.get("control"), applied.get("detail"))
        if status != 200:
            call("POST", f"/study/runs/{rid}/stop")
            return rid
        while run["phase"] == "fault" or run["phase"] == "ready":
            time.sleep(15)
            _, run = call("GET", f"/study/runs/{rid}")
    finally:
        if latency:
            netem("tc qdisc del dev eth0 root; tc qdisc show dev eth0")
    log("finished", rid, run["phase"], "control", run.get("control"))
    return rid


def main():
    while True:
        if (HERE / "PAUSE").exists():
            STATE.write_text("paused", encoding="utf-8")
            time.sleep(10)
            continue
        lines = [line for line in QUEUE.read_text(encoding="utf-8").splitlines() if line.strip()]
        if not lines:
            STATE.write_text("idle", encoding="utf-8")
            time.sleep(10)
            continue
        parts = lines[0].split()
        service, variant, load = parts[0], parts[1], (parts[2] if len(parts) > 2 else "normal")
        rid = None
        try:
            if load == "high":
                set_users(HIGH_USERS)
                time.sleep(WASHOUT)  # let the new load settle before the normal reference
            rid = run_one(service, variant, load)
        except Exception as error:  # keep the queue alive
            log("error", repr(error))
        finally:
            if load == "high":
                try:
                    set_users(NORMAL_USERS)
                except Exception as error:
                    log("could not restore users", repr(error))
        QUEUE.write_text("\n".join(lines[1:]) + "\n", encoding="utf-8")
        with DONE.open("a", encoding="utf-8") as handle:
            handle.write(f"{service} {variant} {load} {rid}\n")
        STATE.write_text("washout", encoding="utf-8")
        time.sleep(WASHOUT)


if __name__ == "__main__":
    main()
