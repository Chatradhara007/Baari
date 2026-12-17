"""One live run for the local dev API (scripts/api_dev.mjs): drives the real live Lambda
(lambdas/live/live.py build_request/init/tick) and prints every MQTT message as a JSON line
{"topic", "payload"} on stdout, one tick per `tickSeconds` of wall time, like Step Functions.
The first line is {"runId": ...}. Request body on stdin, as for POST /live/start.

BAARI_DEV_TICK_S overrides the wall time per tick (tests). BAARI_DEV_REAL_HOME=tg-... seats one
test stand-in as a "real" home (dev only: it is not a real Telegram user).
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from lambdas.live import live  # noqa: E402


def emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def main() -> int:
    req = live.build_request(json.loads(sys.stdin.read() or "{}"))
    real = os.environ.get("BAARI_DEV_REAL_HOME")
    req["realHomes"] = [{"homeId": real, "comfortLo": 18.0, "cold": False}] if real else []
    emit({"runId": req["runId"]})
    tick_s = float(os.environ.get("BAARI_DEV_TICK_S", req["tickSeconds"]))
    state = live.init(req)
    while not state["done"]:
        start = time.monotonic()
        state = live.tick(state, publish=lambda topic, payload: emit({"topic": topic, "payload": payload}))
        time.sleep(max(0.0, tick_s - (time.monotonic() - start)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
