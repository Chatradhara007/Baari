"""GET /runs/{runId}/report: a 4-line lineman report (English + Hindi) for one live evening.

Claude on Amazon Bedrock writes the words; the numbers come only from the run's stored metrics
and event log. Every number in the model's text is checked against those facts, and if any is
not found the deterministic template report is served instead (`generatedBy: "template"`).
"""
from __future__ import annotations

import json
import logging
import os
import re
from collections import Counter

log = logging.getLogger()
log.setLevel(logging.INFO)

HEADERS = {"content-type": "application/json", "cache-control": "no-store"}
# Tried in order: the first model this AWS account can call is used. Override with REPORT_MODEL_ID (comma-separated).
# Not a template parameter on purpose: `sam deploy` reuses a stack's old parameter values, which pinned Opus 5.5 alone.
MODEL_IDS = [m.strip() for m in os.environ.get("REPORT_MODEL_ID", "anthropic.claude-opus-5-5,anthropic.claude-opus-4-8").split(",") if m.strip()]

SYSTEM = (
    "You write a short end-of-evening report for a KPDCL lineman about one distribution transformer. "
    "The feeder is simulated; say so once. Use only the numbers in the FACTS JSON, written exactly as "
    "they appear there; never compute, round or invent a number; write digits as 0-9 in both languages. Output exactly 8 lines: 4 lines in "
    "plain English, then the same 4 lines in Hindi (Devanagari). No headings, no bullets, no markdown."
)

_clients: dict = {}


def _ddb():
    if "ddb" not in _clients:
        import boto3

        _clients["ddb"] = boto3.client("dynamodb")
    return _clients["ddb"]


def _claude():
    if "claude" not in _clients:
        from anthropic import AnthropicBedrockMantle

        _clients["claude"] = AnthropicBedrockMantle(aws_region=os.environ.get("BEDROCK_REGION", "ap-south-1"))
    return _clients["claude"]


# ---------- pure parts (tested) ----------

def build_facts(summary: dict, policies: dict, events: list[dict]) -> dict:
    counts = Counter((e.get("world"), e.get("type")) for e in events)
    worlds = {}
    for world, m in policies.items():
        trips = [e for e in events if e.get("world") == world and e.get("type") == "trip"]
        worlds[world] = {
            "peakLoadPct": m.get("peakPct"),
            "trips": m.get("trips"),
            "firstTripMinute": m.get("firstTripMin"),
            "coldestIndoorC": m.get("minIndoorC"),
            "longestWaitMin": m.get("maxWaitMin"),
            "grants": counts.get((world, "grant"), 0),
            "revokes": counts.get((world, "revoke"), 0),
            "tripReason": trips[0].get("reason") if trips else None,
        }
    scen = summary.get("scenario", {})
    return {
        "dt": "DT-07",
        "simulated": True,
        "outsideC": scen.get("tempC"),
        "cutHours": scen.get("cutHours"),
        "homes": scen.get("homes"),
        "ratedKva": scen.get("ratedKva"),
        "worlds": worlds,
    }


def template_report(f: dict) -> str:
    today, baari = f["worlds"].get("uncontrolled", {}), f["worlds"].get("baari")
    if today:
        trip = (f"Without turns the transformer tripped at minute {today.get('firstTripMinute')} "
                f"(peak {today.get('peakLoadPct')}%).") if today.get("trips") else \
            f"Without turns the load peaked at {today.get('peakLoadPct')}%."
        trip_hi = (f"बारी के बिना ट्रांसफ़ॉर्मर मिनट {today.get('firstTripMinute')} पर ट्रिप हुआ "
                   f"(अधिकतम {today.get('peakLoadPct')}%)।") if today.get("trips") else \
            f"बारी के बिना लोड {today.get('peakLoadPct')}% तक गया।"
    else:
        trip, trip_hi = "This run had no uncontrolled world.", "इस रन में बिना-बारी वाली दुनिया नहीं थी।"
    if baari:
        with_b = [f"With Baari: peak {baari.get('peakLoadPct')}%, {baari.get('trips')} trips, "
                  f"{baari.get('grants')} turns given.",
                  f"Coldest home {baari.get('coldestIndoorC')} °C; longest wait {baari.get('longestWaitMin')} min."]
        with_b_hi = [f"Baari के साथ: अधिकतम {baari.get('peakLoadPct')}%, {baari.get('trips')} ट्रिप, "
                     f"{baari.get('grants')} बारियाँ दी गईं।",
                     f"सबसे ठंडा घर {baari.get('coldestIndoorC')} °C; "
                     f"सबसे लंबा इंतज़ार {baari.get('longestWaitMin')} मिनट।"]
    else:
        with_b, with_b_hi = ["This run had no Baari world."], ["इस रन में Baari वाली दुनिया नहीं थी।"]
    return "\n".join([
        f"DT-07 (simulated feeder): power returned after {f['cutHours']} h at {f['outsideC']} °C for {f['homes']} homes.",
        trip, *with_b,
        f"DT-07 (सिम्युलेटेड फ़ीडर): {f['cutHours']} घंटे बाद {f['outsideC']} °C पर {f['homes']} घरों की बिजली लौटी।",
        trip_hi, *with_b_hi,
    ])


_NUM = re.compile(r"-?\d+(?:\.\d+)?")


def numbers_in(text: str) -> set[str]:
    return {_norm(n) for n in _NUM.findall(text.replace("DT-07", ""))}


def allowed_numbers(f: dict) -> set[str]:
    return numbers_in(json.dumps(f, ensure_ascii=False)) | {"4"}


def _norm(n: str) -> str:
    x = float(n)
    return str(int(x)) if x == int(x) else f"{x:g}"


def unsupported_numbers(text: str, f: dict) -> set[str]:
    return numbers_in(text) - allowed_numbers(f)


# ---------- handler ----------

def handler(event: dict, context: object = None) -> dict:
    run_id = (event.get("pathParameters") or {}).get("runId", "")
    if not re.match(r"^r-[0-9a-f]{8}$", run_id):
        return {"statusCode": 404, "headers": HEADERS, "body": json.dumps({"error": "run not finished or not found"})}
    table = os.environ["TABLE_NAME"]
    items = _ddb().query(TableName=table, KeyConditionExpression="PK = :pk",
                         ExpressionAttributeValues={":pk": {"S": f"RUN#{run_id}"}}).get("Items", [])
    summary_item = next((i for i in items if i["SK"]["S"] == "SUMMARY"), None)
    policies = {i["SK"]["S"].split("#", 1)[1]: json.loads(i["metrics"]["S"]) for i in items
                if i["SK"]["S"].startswith("POLICY#")}
    if summary_item is None or not policies:
        return {"statusCode": 404, "headers": HEADERS, "body": json.dumps({"error": "run not finished or not found"})}
    if "report" in summary_item:
        return {"statusCode": 200, "headers": HEADERS, "body": summary_item["report"]["S"]}

    events = _run_events(table, run_id)
    facts = build_facts({"scenario": json.loads(summary_item.get("scenario", {}).get("S", "{}"))}, policies, events)
    text, by, why = _generate(facts)
    out = {"runId": run_id, "source": "sim", "generatedBy": by, "report": text, "facts": facts}
    if why:
        out["fallbackReason"] = why
    body = json.dumps(out, ensure_ascii=False)
    if by == "bedrock":  # template reports are not cached, so the model is tried again next time
        _ddb().update_item(TableName=table, Key={"PK": {"S": f"RUN#{run_id}"}, "SK": {"S": "SUMMARY"}},
                           UpdateExpression="SET report = :r", ExpressionAttributeValues={":r": {"S": body}})
    log.info(json.dumps({"msg": "report", "runId": run_id, "generatedBy": by, "fallbackReason": why}))
    return {"statusCode": 200, "headers": HEADERS, "body": body}


def _run_events(table: str, run_id: str) -> list[dict]:
    out, kw = [], {"TableName": table, "IndexName": "byRun", "KeyConditionExpression": "runId = :r",
                   "ExpressionAttributeValues": {":r": {"S": run_id}}}
    while True:
        page = _ddb().query(**kw)
        for it in page.get("Items", []):
            if it["SK"]["S"].startswith("EVT#"):
                out.append({k: next(iter(v.values())) for k, v in it.items()})
        if "LastEvaluatedKey" not in page:
            return out
        kw["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def _generate(facts: dict) -> tuple[str, str, str | None]:
    """Returns (report, generatedBy, fallbackReason). The reason is a short error label, never a secret.
    Models are tried in order; an error on one (e.g. no access yet) moves on to the next."""
    errors: list[str] = []
    for model in MODEL_IDS:
        try:
            res = _claude().messages.create(
                model=model, max_tokens=2000, system=SYSTEM,
                output_config={"effort": "low"},
                messages=[{"role": "user", "content": "FACTS:\n" + json.dumps(facts, ensure_ascii=False)}],
            )
            if res.stop_reason == "refusal":
                raise RuntimeError("refusal")
            text = "".join(b.text for b in res.content if b.type == "text").strip()
            bad = unsupported_numbers(text, facts)
            if bad or len(text.splitlines()) != 8:
                log.warning(json.dumps({"msg": "report rejected", "model": model, "unsupported": sorted(bad)}))
                errors.append(f"{model}: model text failed the number check")
                continue
            return text, "bedrock", ("; ".join(errors) or None)
        except Exception as exc:
            log.exception("bedrock report failed for %s", model)
            errors.append(f"{model}: {type(exc).__name__}: {str(exc)[:160]}")
    return template_report(facts), "template", "; ".join(errors) or "no model configured"
