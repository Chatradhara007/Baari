"""GET /validation: model checks plus a temperature x cut-length sensitivity sweep (see docs/contracts.md).

The checks run on every request (under a second). The sweep takes several seconds, so it is cached in
DynamoDB under the hash of the sim/ source (`VALIDATION#{modelVersion}`): it is recomputed the first
time it is asked for after any model change, never typed in by hand.
"""
from __future__ import annotations

import json
import logging
import os

from sim.validation import model_version, sensitivity, validate

log = logging.getLogger()
log.setLevel(logging.INFO)

HEADERS = {"content-type": "application/json", "cache-control": "public, max-age=300"}
SEEDS_PER_CELL = 3
_ddb = None


def _client():
    global _ddb
    if _ddb is None:
        import boto3

        _ddb = boto3.client("dynamodb")
    return _ddb


def cached_sensitivity(ddb, table: str, version: str) -> dict:
    key = {"PK": {"S": f"VALIDATION#{version}"}, "SK": {"S": f"SENSITIVITY#{SEEDS_PER_CELL}"}}
    item = ddb.get_item(TableName=table, Key=key).get("Item")
    if item:
        return {**json.loads(item["body"]["S"]), "cached": True}
    res = sensitivity(seeds=SEEDS_PER_CELL)
    ddb.put_item(TableName=table, Item={**key, "body": {"S": json.dumps(res, separators=(",", ":"))}})
    return {**res, "cached": False}


def handler(event: dict, context: object = None, ddb=None) -> dict:
    version = model_version()
    out = {"source": "sim", "modelVersion": version, "validation": validate()}
    try:
        out["sensitivity"] = cached_sensitivity(ddb or _client(), os.environ["TABLE_NAME"], version)
    except Exception as exc:  # the checks still answer if the sweep or its cache fails
        log.exception("sensitivity failed")
        out["sensitivity"] = None
        out["sensitivityError"] = type(exc).__name__
    v = out["validation"]
    log.info(json.dumps({"msg": "validation", "modelVersion": version, "passed": v["passed"], "total": v["total"],
                         "cached": (out["sensitivity"] or {}).get("cached")}))
    return {"statusCode": 200, "headers": HEADERS, "body": json.dumps(out, separators=(",", ":"))}
