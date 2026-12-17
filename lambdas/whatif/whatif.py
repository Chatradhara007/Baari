"""POST /whatif: run all four policies on one simulated evening (see docs/contracts.md).

`sim` comes from the SimLayer, the same code the tests and the Monte Carlo study run.
"""
from __future__ import annotations

import base64
import json
import logging

from sim.engine import run_evening
from sim.feeder import Scenario

log = logging.getLogger()
log.setLevel(logging.INFO)

HEADERS = {"content-type": "application/json", "cache-control": "no-store"}


def handler(event: dict, context: object = None) -> dict:
    try:
        body = _body(event)
        if not isinstance(body, dict):
            raise ValueError("body must be a JSON object")
        sc = Scenario.from_api(body)
    except (ValueError, TypeError) as exc:
        return {"statusCode": 400, "headers": HEADERS, "body": json.dumps({"error": str(exc)})}

    res = run_evening(sc)
    log.info(json.dumps({
        "msg": "whatif",
        "scenario": res["scenario"],
        "elapsedMs": res["elapsedMs"],
        "peakPct": {p: r["metrics"]["peakPct"] for p, r in res["policies"].items()},
        "trips": {p: r["metrics"]["trips"] for p, r in res["policies"].items()},
    }))
    return {"statusCode": 200, "headers": HEADERS, "body": json.dumps(res, separators=(",", ":"))}


def _body(event: dict) -> object:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    return json.loads(raw)
