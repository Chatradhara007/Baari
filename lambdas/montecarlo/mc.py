"""Monte Carlo evidence study (see docs/contracts.md, `MC#{studyId}` and `GET /evidence`).

Step Functions (statemachines/montecarlo.asl.json) fans out over the seeds:
    seed       -> one simulated evening, all four policies, one JSON per seed in S3
    aggregate  -> reads every seed JSON of the study, writes mean/p05/p95 to DynamoDB
    evidence   -> GET /evidence, the latest study (or ?studyId=...)

`sim` comes from the SimLayer. Every number here is produced by sim/; all of it is simulated.
"""
from __future__ import annotations

import json
import logging
import os
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from sim.montecarlo import aggregate as aggregate_records
from sim.montecarlo import aggregate_by_adoption, headline
from sim.montecarlo import run_seed

log = logging.getLogger()
log.setLevel(logging.INFO)

HEADERS = {"content-type": "application/json", "cache-control": "no-store"}
STUDY_ID = re.compile(r"^[A-Za-z0-9_-]{1,80}$")

_clients: dict = {}


def _client(name: str):
    import boto3

    if name not in _clients:
        _clients[name] = boto3.client(name)
    return _clients[name]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _study_id(value: object) -> str:
    if not isinstance(value, str) or not STUDY_ID.match(value):
        raise ValueError("studyId must be 1-80 letters, digits, '-' or '_'")
    return value


def s3_prefix(study_id: str) -> str:
    return f"mc/{study_id}/"


def seed_key(study_id: str, seed: int) -> str:
    return f"{s3_prefix(study_id)}seed-{seed:04d}.json"


# ---------- Step Functions tasks ----------

def seed(event: dict, context: object = None, s3=None) -> dict:
    """One Distributed Map item: {"studyId": "...", "seed": 17}."""
    study_id = _study_id(event.get("studyId"))
    n = int(event["seed"])
    if not 0 <= n <= 10**9:
        raise ValueError("seed out of range")
    rec = {"studyId": study_id, **run_seed(n)}
    key = seed_key(study_id, n)
    (s3 or _client("s3")).put_object(
        Bucket=os.environ["BUCKET_NAME"], Key=key, ContentType="application/json",
        Body=json.dumps(rec, separators=(",", ":")).encode("utf-8"))
    return {"seed": n, "s3Key": key}


def aggregate(event: dict, context: object = None, s3=None, ddb=None) -> dict:
    """After the map: {"studyId": "...", "seeds": 1000}. Reads every seed JSON, writes MC#{studyId}."""
    study_id = _study_id(event.get("studyId"))
    requested = int(event.get("seeds", 0))
    s3 = s3 or _client("s3")
    bucket = os.environ["BUCKET_NAME"]
    prefix = s3_prefix(study_id)

    keys = _list_keys(s3, bucket, prefix)
    if not keys:
        raise RuntimeError(f"no seed results under s3://{bucket}/{prefix}")
    with ThreadPoolExecutor(max_workers=32) as pool:
        records = list(pool.map(lambda k: _get_json(s3, bucket, k), keys))
    records.sort(key=lambda r: r["seed"])
    table = aggregate_records(records)
    by_adoption = aggregate_by_adoption(records)
    head = headline(records)
    runs = [{"seed": r["seed"], "s3Key": seed_key(study_id, r["seed"])} for r in records]
    finished = _now()

    (ddb or _client("dynamodb")).put_item(TableName=os.environ["TABLE_NAME"], Item={
        "PK": {"S": f"MC#{study_id}"}, "SK": {"S": "SUMMARY"},
        "studyId": {"S": study_id}, "kind": {"S": "mc"}, "source": {"S": "sim"},
        "seeds": {"N": str(len(records))}, "seedsRequested": {"N": str(requested)},
        "s3Prefix": {"S": prefix}, "finishedAt": {"S": finished},
        "table": {"S": json.dumps(table, separators=(",", ":"))},
        "byAdoption": {"S": json.dumps(by_adoption, separators=(",", ":"))},
        "runs": {"S": json.dumps(runs, separators=(",", ":"))},
        **({"headline": {"S": json.dumps(head, separators=(",", ":"))}} if head else {}),
    })
    log.info(json.dumps({"msg": "mc aggregate", "studyId": study_id, "seeds": len(records),
                         "seedsRequested": requested}))
    return {"studyId": study_id, "seeds": len(records), "seedsRequested": requested, "finishedAt": finished}


def _list_keys(s3, bucket: str, prefix: str) -> list[str]:
    keys, token = [], None
    while True:
        kw = {"Bucket": bucket, "Prefix": prefix}
        if token:
            kw["ContinuationToken"] = token
        page = s3.list_objects_v2(**kw)
        keys += [o["Key"] for o in page.get("Contents", []) if o["Key"].endswith(".json")]
        if not page.get("IsTruncated"):
            return keys
        token = page["NextContinuationToken"]


def _get_json(s3, bucket: str, key: str) -> dict:
    return json.loads(s3.get_object(Bucket=bucket, Key=key)["Body"].read())


# ---------- HTTP: GET /evidence ----------

def evidence(event: dict, context: object = None, ddb=None) -> dict:
    ddb = ddb or _client("dynamodb")
    table = os.environ["TABLE_NAME"]
    params = event.get("queryStringParameters") or {}
    try:
        study_id = _study_id(params["studyId"]) if "studyId" in params else _latest_study(ddb, table)
    except ValueError as exc:
        return _resp(400, {"error": str(exc)})
    if study_id is None:
        return _resp(404, {"error": "no Monte Carlo study has finished yet"})
    item = ddb.get_item(TableName=table, Key={"PK": {"S": f"MC#{study_id}"}, "SK": {"S": "SUMMARY"}},
                        ConsistentRead=True).get("Item")
    if not item:
        return _resp(404, {"error": f"study {study_id} not found"})
    body = {
        "source": "sim",
        "studyId": study_id,
        "seeds": int(item["seeds"]["N"]),
        "table": json.loads(item["table"]["S"]),
        "byAdoption": json.loads(item["byAdoption"]["S"]) if "byAdoption" in item else {},
    }
    if "headline" in item:  # studies aggregated before 19 Dec have none
        body["headline"] = json.loads(item["headline"]["S"])
    if params.get("runs") in ("1", "true"):  # the per-seed list is ~55 KB for 1,000 seeds: opt in
        body["runs"] = json.loads(item["runs"]["S"])
    return _resp(200, body)


def _latest_study(ddb, table: str) -> str | None:
    """The most recently finished study. Few MC# items exist, so a filtered scan is fine."""
    best, kw = None, {
        "TableName": table,
        "FilterExpression": "begins_with(PK, :mc) AND SK = :s",
        "ProjectionExpression": "studyId, finishedAt",
        "ExpressionAttributeValues": {":mc": {"S": "MC#"}, ":s": {"S": "SUMMARY"}},
    }
    while True:
        page = ddb.scan(**kw)
        for it in page.get("Items", []):
            cand = (it["finishedAt"]["S"], it["studyId"]["S"])
            best = cand if best is None or cand > best else best
        if "LastEvaluatedKey" not in page:
            return None if best is None else best[1]
        kw["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def _resp(status: int, body: dict) -> dict:
    return {"statusCode": status, "headers": HEADERS, "body": json.dumps(body, separators=(",", ":"))}
