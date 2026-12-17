"""IoT rule target: stores every DT event (grant, revoke, trip, ...) in DynamoDB.

Rule SQL: SELECT *, topic(3) AS dtId FROM 'baari/dt/+/event'
"""
from __future__ import annotations

import json
import logging
import os
import time
import uuid

log = logging.getLogger()
log.setLevel(logging.INFO)

TTL_DAYS = 7
_ddb = None


def to_item(msg: dict, now_s: float | None = None) -> dict:
    """Pure mapping from an event message to a DynamoDB item (docs/contracts.md)."""
    now_s = time.time() if now_s is None else now_s
    item = {
        "PK": {"S": f"DT#{msg['dtId']}"},
        "SK": {"S": f"EVT#{msg['ts']}#{uuid.uuid4().hex[:6]}"},
        "type": {"S": str(msg["type"])},
        "ttl": {"N": str(int(now_s + TTL_DAYS * 86400))},
    }
    for key in ("runId", "world", "homeId", "reason", "source"):
        if msg.get(key) is not None:
            item[key] = {"S": str(msg[key])}
    for key in ("simMin", "loadKva", "hotSpotC", "loadPct"):
        if msg.get(key) is not None:
            item[key] = {"N": str(msg[key])}
    return item


def handler(event: dict, context: object = None) -> dict:
    global _ddb
    if _ddb is None:
        import boto3

        _ddb = boto3.client("dynamodb")
    item = to_item(event)
    _ddb.put_item(TableName=os.environ["TABLE_NAME"], Item=item)
    log.info(json.dumps({"msg": "event", "dtId": event.get("dtId"), "type": event.get("type"),
                         "runId": event.get("runId"), "world": event.get("world")}))
    return {"ok": True}
