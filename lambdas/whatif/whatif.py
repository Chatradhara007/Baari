"""POST /whatif: run the four policies (or the ones asked for) on one simulated evening (see docs/contracts.md).
POST /restore-check (same function): if the lineman restores now, all at once vs with Baari.

A body with `"scenario": "srinagar-night"` uses that named scenario's fixed inputs and adds
`scenarioName`, `provenance` and `weather` to the response (see sim/scenarios.py).
`sim` comes from the SimLayer, the same code the tests and the Monte Carlo study run.
"""
from __future__ import annotations

import base64
import json
import logging

from sim.engine import run_evening
from sim.feeder import Scenario
from sim.policies import ALL_POLICIES, POLICY_NAMES
from sim.restore import check as restore_check
from sim.scenarios import apply as apply_named

log = logging.getLogger()
log.setLevel(logging.INFO)

HEADERS = {"content-type": "application/json", "cache-control": "no-store"}


def handler(event: dict, context: object = None) -> dict:
    try:
        body = _body(event)
        if not isinstance(body, dict):
            raise ValueError("body must be a JSON object")
        policies, include_events, include_homes = _options(body)
        body = {k: v for k, v in body.items() if k not in ("policies", "events", "homeFrames")}
        meta: dict = {}
        if "scenario" in body:
            body, meta = apply_named(str(body["scenario"]), {k: v for k, v in body.items() if k != "scenario"})
        sc = Scenario.from_api(body)
    except (ValueError, TypeError) as exc:
        return {"statusCode": 400, "headers": HEADERS, "body": json.dumps({"error": str(exc)})}

    if event.get("routeKey") == "POST /restore-check":
        res = {**restore_check(sc), **meta}
        log.info(json.dumps({"msg": "restore-check", "scenarioName": meta.get("scenarioName"),
                             "scenario": res["scenario"], "elapsedMs": res["elapsedMs"], "verdict": res["verdict"]}))
        return {"statusCode": 200, "headers": HEADERS, "body": json.dumps(res, separators=(",", ":"))}

    res = {**run_evening(sc, policies, include_events, include_homes), **meta}
    log.info(json.dumps({
        "msg": "whatif",
        "scenarioName": meta.get("scenarioName"),
        "scenario": res["scenario"],
        "elapsedMs": res["elapsedMs"],
        "peakPct": {p: r["metrics"]["peakPct"] for p, r in res["policies"].items()},
        "trips": {p: r["metrics"]["trips"] for p, r in res["policies"].items()},
    }))
    return {"statusCode": 200, "headers": HEADERS, "body": json.dumps(res, separators=(",", ":"))}


def _options(body: dict) -> tuple[tuple[str, ...], bool, bool]:
    """Optional output switches (docs/contracts.md): which policies, and whether to add events and homeFrames."""
    policies = body.get("policies", list(POLICY_NAMES))
    if (not isinstance(policies, list) or not policies or len(policies) > len(ALL_POLICIES)
            or any(p not in ALL_POLICIES for p in policies)):
        raise ValueError(f"policies must be a non-empty list from {list(ALL_POLICIES)}")
    flags = []
    for key in ("events", "homeFrames"):
        v = body.get(key, False)
        if not isinstance(v, bool):
            raise ValueError(f"{key} must be true or false")
        flags.append(v)
    return tuple(dict.fromkeys(policies)), flags[0], flags[1]


def _body(event: dict) -> object:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    return json.loads(raw)
