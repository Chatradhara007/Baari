"""Live evening: a compressed, simulated restoration that the dashboard watches over MQTT.

Step Functions (statemachines/restore_dt.asl.json) is the clock:
    start (HTTP)  -> StartExecution
    init          -> fresh Evening per world, snapshot into the execution state
    tick (loop)   -> restore, advance `stepsPerTick` steps, publish telemetry + events, snapshot
    finish        -> write per-world metrics to DynamoDB, publish status "done"

Every payload is simulated and says so (`source: "sim"`).
"""
from __future__ import annotations

import base64
import json
import logging
import os
import re
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Callable

from sim.engine import Evening
from sim.feeder import Scenario, Street, generate_street, with_real_homes
from sim.policies import POLICY_NAMES
from sim.scenarios import apply as apply_named, srinagar_night

log = logging.getLogger()
log.setLevel(logging.INFO)

DT_ID = os.environ.get("DT_ID", "DT-07")
HEADERS = {"content-type": "application/json", "cache-control": "no-store"}
DEFAULT_WORLDS = ["uncontrolled", "baari"]
DEFAULT_TIME_SCALE = 40.0
# Presets set request defaults; fields sent in the request still win. "demo" is slow enough to film a
# phone getting its turn (see "Recording the phone demo" in infra/ARCHITECTURE.md).
# `leadSeconds`: real seconds between the start and the power coming back, so phones can be warned first.
PRESETS = {"demo": {"timeScale": 5, "leadSeconds": 30}}
MAX_LEAD_S = 120
SCENARIOS = {
    # Named live scenarios. A dict is a set of simulated inputs; a function is a named scenario from
    # sim/scenarios.py that reads observed data and labels it (`provenance`). Unknown names run "default".
    "default": {"tempC": -3, "cutHours": 3},
    "srinagar-night": srinagar_night,
}

MAX_RUNNING = int(os.environ.get("MAX_RUNNING", "3"))  # cost guard: live runs at the same time
RUN_ID = re.compile(r"^r-[0-9a-f]{8}$")

Publish = Callable[[str, dict], None]

_clients: dict = {}


def _client(name: str):
    import boto3

    if name not in _clients:
        if name == "iot-data":
            endpoint = boto3.client("iot").describe_endpoint(endpointType="iot:Data-ATS")["endpointAddress"]
            _clients[name] = boto3.client("iot-data", endpoint_url=f"https://{endpoint}")
        else:
            _clients[name] = boto3.client(name)
    return _clients[name]


def _publish(topic: str, payload: dict) -> None:
    _client("iot-data").publish(topic=topic, qos=0, payload=json.dumps(payload, separators=(",", ":")))


def _publish_all(messages: list[tuple[str, dict]], publish: Publish | None) -> None:
    """Send one tick's messages. IoT publishes run in parallel: a tick can carry 70+ events and
    sequential HTTPS calls could outrun the Lambda timeout. Injected publishers run in order."""
    if publish is not None:
        for topic, payload in messages:
            publish(topic, payload)
        return
    from concurrent.futures import ThreadPoolExecutor

    _client("iot-data")  # create once, before the threads share it
    with ThreadPoolExecutor(max_workers=16) as pool:
        list(pool.map(lambda m: _publish(*m), messages))


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


# ---------- HTTP: POST /live/start, GET /runs/{runId} ----------

def start(event: dict, context: object = None, publish: Publish | None = None) -> dict:
    try:
        raw = event.get("body") or "{}"
        if event.get("isBase64Encoded"):
            raw = base64.b64decode(raw).decode("utf-8")
        req = build_request(json.loads(raw))
    except (ValueError, TypeError) as exc:
        return {"statusCode": 400, "headers": HEADERS, "body": json.dumps({"error": str(exc)})}
    if os.environ.get("RESTORE_SM_ARN") and running_count() >= MAX_RUNNING:
        return {"statusCode": 429, "headers": HEADERS,
                "body": json.dumps({"error": f"{MAX_RUNNING} live runs are already going; try again in a few minutes"})}
    req["realHomes"] = load_real_homes(req["dtId"])

    _client("dynamodb").put_item(TableName=os.environ["TABLE_NAME"], Item={
        "PK": {"S": f"RUN#{req['runId']}"}, "SK": {"S": "SUMMARY"}, "runId": {"S": req["runId"]},
        "kind": {"S": "live"}, "state": {"S": "restoring"}, "startedAt": {"S": _now()},
        "scenario": {"S": json.dumps(req["scenario"])}, "worlds": {"SS": req["worlds"]},
        "scenarioName": {"S": req["scenarioName"]},
        "timeScale": {"N": str(req["timeScale"])}, "leadSeconds": {"N": str(req["leadSeconds"])},
        **({"preset": {"S": req["preset"]}} if "preset" in req else {}),
        **({"provenance": {"S": req["provenance"]}, "weather": {"S": json.dumps(req["weather"])}}
           if "provenance" in req else {}),
    })
    _publish_all(warnings(req), publish)
    _client("stepfunctions").start_execution(
        stateMachineArn=os.environ["RESTORE_SM_ARN"], name=req["runId"], input=json.dumps(req))
    log.info(json.dumps({"msg": "live start", **req}))
    return {"statusCode": 202, "headers": HEADERS, "body": json.dumps({"runId": req["runId"]})}


def build_request(body: dict) -> dict:
    if not isinstance(body, dict):
        raise ValueError("body must be a JSON object")
    preset = body.get("preset")
    if preset is not None:
        if preset not in PRESETS:
            raise ValueError(f"preset must be one of {sorted(PRESETS)}")
        body = {**PRESETS[preset], **body}
    name = body.get("scenario", "default")
    entry = SCENARIOS.get(name, SCENARIOS["default"])
    overrides = body.get("overrides", {})
    if not isinstance(overrides, dict):
        raise ValueError("overrides must be a JSON object")
    meta: dict = {}
    if callable(entry):
        scen, meta = apply_named(name, dict(overrides))
    else:
        scen = {**entry, **overrides}
    sc = Scenario.from_api(scen)
    worlds = body.get("worlds", DEFAULT_WORLDS)
    if not worlds or any(w not in POLICY_NAMES for w in worlds):
        raise ValueError(f"worlds must be a subset of {list(POLICY_NAMES)}")
    tick_s, steps, time_scale = clock(float(body.get("timeScale", DEFAULT_TIME_SCALE)), sc.dt_s)
    lead = float(body.get("leadSeconds", 0))
    if not 0 <= lead <= MAX_LEAD_S:  # also rejects NaN
        raise ValueError(f"leadSeconds must be 0 to {MAX_LEAD_S}")
    return {
        "runId": f"r-{uuid.uuid4().hex[:8]}",
        "dtId": DT_ID,
        "scenarioName": name,
        "scenario": sc.to_api(),
        "worlds": list(worlds),
        "timeScale": time_scale,
        "tickSeconds": tick_s,
        "stepsPerTick": steps,
        "leadSeconds": int(round(lead)),
        **({"preset": preset} if preset else {}),
        **({"provenance": meta["provenance"], "weather": meta["weather"]} if meta else {}),
    }


def warnings(req: dict) -> list[tuple[str, dict]]:
    """Before a run with a lead time: status "cut" for the dashboard, and a `restore_soon` event per
    real (Telegram) home, which the notify rule turns into "power returns soon, wait for your turn"."""
    lead = req.get("leadSeconds", 0)
    if not lead:
        return []
    ts, run_id, dt_id = _now(), req["runId"], req["dtId"]
    sc = Scenario.from_api(req["scenario"])
    out = [(f"baari/run/{run_id}/status", {"runId": run_id, "state": "cut", "simMin": 0.0,
                                           "totalMin": sc.horizon_min, "timeScale": req["timeScale"],
                                           "restoresInS": lead, **_label(req)})]
    for h in req.get("realHomes", []):
        out.append((f"baari/dt/{dt_id}/event", {
            "ts": ts, "runId": run_id, "source": "real", "world": "baari", "type": "restore_soon",
            "homeId": h["homeId"], "simMin": 0.0, "leadSeconds": lead, "timeScale": req["timeScale"],
            "reason": f"power returns in about {lead} s after a {sc.cut_hours:g} h cut", **_label(req)}))
    return out


def clock(requested: float, dt_s: float) -> tuple[int, int, float]:
    """(tickSeconds, stepsPerTick, timeScale actually run). Ticks are whole seconds (the Wait state
    needs an integer) and whole steps, so a run slower than one step per second ticks less often:
    5x with 10 s steps is one step every 2 s. The returned timeScale is the real one."""
    target = min(max(requested, 1.0), 120.0)
    tick_s = max(1, round(dt_s / target))
    steps = max(1, round(target * tick_s / dt_s))
    return tick_s, steps, steps * dt_s / tick_s


def running_count() -> int:
    """Live runs in progress. Fails open (0) so a Step Functions hiccup doesn't block the demo."""
    try:
        res = _client("stepfunctions").list_executions(
            stateMachineArn=os.environ["RESTORE_SM_ARN"], statusFilter="RUNNING", maxResults=MAX_RUNNING + 1)
        return len(res.get("executions", []))
    except Exception:
        log.exception("list_executions failed")
        return 0


def load_real_homes(dt_id: str) -> list[dict]:
    """Telegram homes that joined this DT (no chat IDs: those never leave DynamoDB)."""
    res = _client("dynamodb").query(
        TableName=os.environ["TABLE_NAME"],
        KeyConditionExpression="PK = :pk AND begins_with(SK, :h)",
        ExpressionAttributeValues={":pk": {"S": f"DT#{dt_id}"}, ":h": {"S": "HOME#"}},
    )
    homes = []
    for it in sorted(res.get("Items", []), key=lambda i: i.get("joinedAt", {}).get("S", "")):
        if it.get("source", {}).get("S") != "telegram":
            continue
        homes.append({
            "homeId": it["SK"]["S"].split("#", 1)[1],
            "comfortLo": float(it.get("comfortLo", {}).get("N", "18")),
            "cold": bool(it.get("cold", {}).get("BOOL", False)),
        })
    return homes


def get_run(event: dict, context: object = None) -> dict:
    run_id = (event.get("pathParameters") or {}).get("runId", "")
    if not RUN_ID.match(run_id):
        return {"statusCode": 404, "headers": HEADERS, "body": json.dumps({"error": "run not found"})}
    res = _client("dynamodb").query(
        TableName=os.environ["TABLE_NAME"],
        KeyConditionExpression="PK = :pk",
        ExpressionAttributeValues={":pk": {"S": f"RUN#{run_id}"}},
    )
    items = res.get("Items", [])
    if not items:
        return {"statusCode": 404, "headers": HEADERS, "body": json.dumps({"error": "run not found"})}
    out: dict = {"runId": run_id, "source": "sim", "policies": {}}
    for it in items:
        sk = it["SK"]["S"]
        if sk == "SUMMARY":
            out.update({k: _ddb_plain(v) for k, v in it.items() if k not in ("PK", "SK")})
            out["scenario"] = json.loads(out.get("scenario", "{}"))
            if "weather" in out:
                out["weather"] = json.loads(out["weather"])
        elif sk.startswith("POLICY#"):
            out["policies"][sk.split("#", 1)[1]] = json.loads(it["metrics"]["S"])
    if out.get("state") != "done" and os.environ.get("RESTORE_SM_ARN"):
        out["execution"] = execution_status(run_id)
    return {"statusCode": 200, "headers": HEADERS, "body": json.dumps(out, default=str)}


def execution_arn(sm_arn: str, run_id: str) -> str:
    return sm_arn.replace(":stateMachine:", ":execution:", 1) + ":" + run_id


def execution_status(run_id: str) -> dict:
    """Step Functions status for a live run that hasn't finished, so failures show in the API."""
    sfn = _client("stepfunctions")
    arn = execution_arn(os.environ["RESTORE_SM_ARN"], run_id)
    try:
        ex = sfn.describe_execution(executionArn=arn)
        out = {"status": ex["status"], "error": ex.get("error"), "cause": (ex.get("cause") or "")[:500] or None}
        hist = sfn.get_execution_history(executionArn=arn, reverseOrder=True, maxResults=20)["events"]
        entered = next((e for e in hist if e["type"].endswith("StateEntered")), None)
        out["lastState"] = entered["stateEnteredEventDetails"]["name"] if entered else None
        failed = next((e for e in hist if e["type"].endswith("Failed")), None)
        if failed:
            details = next((v for k, v in failed.items() if k.endswith("EventDetails")), {})
            out["lastFailure"] = {"type": failed["type"], "error": details.get("error"),
                                  "cause": (details.get("cause") or "")[:500]}
        return out
    except Exception as exc:  # status is a debugging aid; never fail the request for it
        return {"status": "unknown", "error": type(exc).__name__}


def _ddb_plain(v: dict):
    (kind, val), = v.items()
    if kind == "SS":
        return list(val)
    if kind == "N":
        num = float(val)
        return int(num) if num.is_integer() else num
    return val


# ---------- Step Functions tasks ----------

def _street(req: dict, sc: Scenario) -> Street:
    return with_real_homes(generate_street(sc), req.get("realHomes", []))



def _label(req: dict) -> dict:
    """`provenance` for runs whose inputs include observed data; nothing for all-simulated runs."""
    return {"provenance": req["provenance"]} if req.get("provenance") else {}


def init(req: dict, context: object = None) -> dict:
    sc = Scenario.from_api(req["scenario"])
    street = _street(req, sc)
    state = {w: Evening(street, sc, w).snapshot() for w in req["worlds"]}
    return {**req, "state": state, "done": False, "simMin": 0.0}


def tick(req: dict, context: object = None, publish: Publish | None = None) -> dict:
    out: list[tuple[str, dict]] = []
    sc = Scenario.from_api(req["scenario"])
    street = _street(req, sc)
    sources = dict(zip(street.ids, street.sources or ["sim"] * street.n))
    run_id, dt_id = req["runId"], req["dtId"]
    label = _label(req)
    new_state, done, sim_min = {}, True, 0.0
    ts = _now()
    for world, snap in req["state"].items():
        ev = Evening.restore(street, sc, world, snap)
        if ev.k == 0:
            # The moment power comes back: a frame at simMin 0, before any heater has switched on.
            out.append((f"baari/dt/{dt_id}/telemetry",
                        {"ts": ts, "seq": 0, "runId": run_id, "source": "sim", "world": world, **label, **ev.frame()}))
            ev.events = [{"type": "power_cut", "tMin": 0.0, "reason": f"{sc.cut_hours:g} h cut ends"}] + ev.events
        ev.run(max_steps=req["stepsPerTick"])
        frame = ev.frame()
        out.append((f"baari/dt/{dt_id}/telemetry",
                    {"ts": ts, "seq": ev.k, "runId": run_id, "source": "sim", "world": world, **label, **frame}))
        for e in ev.events:
            out.append((f"baari/dt/{dt_id}/event", {
                "ts": ts, "runId": run_id, "source": sources.get(e.get("homeId"), "sim"), "world": world,
                **label, "timeScale": req["timeScale"], "simMin": e.pop("tMin"),
                "loadKva": frame["loadKva"], "hotSpotC": frame["hotSpotC"], **e}))
        new_state[world] = ev.snapshot()
        done = done and ev.done
        sim_min = ev.t_min
    total = Scenario.from_api(req["scenario"]).horizon_min
    out.append((f"baari/run/{run_id}/status", {"runId": run_id, "state": "done" if done else "restoring",
                                                "simMin": round(sim_min, 2), "totalMin": total,
                                                "timeScale": req["timeScale"], **label}))
    _publish_all(out, publish)
    return {**req, "state": new_state, "done": done, "simMin": sim_min}


def finish(req: dict, context: object = None, publish: Publish | None = None) -> dict:
    publish = publish or _publish
    sc = Scenario.from_api(req["scenario"])
    street = _street(req, sc)
    table = os.environ["TABLE_NAME"]
    ddb = _client("dynamodb")
    summary = {}
    for world, snap in req["state"].items():
        m = Evening.restore(street, sc, world, snap).metrics()
        summary[world] = m
        ddb.put_item(TableName=table, Item={
            "PK": {"S": f"RUN#{req['runId']}"}, "SK": {"S": f"POLICY#{world}"},
            "runId": {"S": req["runId"]}, "metrics": {"S": json.dumps(m)},
        })
    ddb.update_item(
        TableName=table, Key={"PK": {"S": f"RUN#{req['runId']}"}, "SK": {"S": "SUMMARY"}},
        UpdateExpression="SET #s = :s, finishedAt = :f",
        ExpressionAttributeNames={"#s": "state"},
        ExpressionAttributeValues={":s": {"S": "done"}, ":f": {"S": _now()}},
    )
    publish(f"baari/run/{req['runId']}/status", {"runId": req["runId"], "state": "done",
                                                 "simMin": sc.horizon_min, "totalMin": sc.horizon_min,
                                                 "timeScale": req["timeScale"], **_label(req)})
    log.info(json.dumps({"msg": "live done", "runId": req["runId"], "metrics": summary}))
    return {"runId": req["runId"], "metrics": summary}
