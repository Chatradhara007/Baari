"""GET /runs/{runId}/report: a lineman report (English + Hindi, plus Urdu by Amazon Translate) for one live evening.

The English and Hindi lines are a deterministic template filled only from the run's stored metrics and
event log. Amazon Translate turns the English lines into Urdu (J&K's official language); every number in
the Urdu text is checked against those facts, and if any is not found the Urdu is left out.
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
TRANSLATE_REGION = os.environ.get("TRANSLATE_REGION", "ap-south-1")

_clients: dict = {}


def _ddb():
    if "ddb" not in _clients:
        import boto3

        _clients["ddb"] = boto3.client("dynamodb")
    return _clients["ddb"]


def _translate():
    if "translate" not in _clients:
        import boto3
        from botocore.config import Config

        _clients["translate"] = boto3.client("translate", region_name=TRANSLATE_REGION,
                                             config=Config(read_timeout=8, connect_timeout=3, retries={"max_attempts": 2}))
    return _clients["translate"]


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


# Eastern Arabic and Urdu (Extended Arabic-Indic) digits, as a translation may write them.
_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫", "01234567890123456789.")


def unsupported_in_translation(text: str, f: dict) -> set[str]:
    """Numbers in a translation that are not facts. Right-to-left text may move a minus sign, so a number
    also passes when its absolute value is a fact."""
    allowed = allowed_numbers(f)
    allowed |= {a.lstrip("-") for a in allowed}
    return {n for n in numbers_in(text.translate(_DIGITS)) if n.lstrip("-") not in allowed}


def english_lines(report: str) -> str:
    """The template's English half: the first 4 lines."""
    return "\n".join(report.splitlines()[:4])


def translate_urdu(english: str, f: dict, client=None) -> tuple[str | None, str | None]:
    """(Urdu text, reason it was left out). Amazon Translate en -> ur, then the number check."""
    try:
        res = (client or _translate()).translate_text(Text=english, SourceLanguageCode="en", TargetLanguageCode="ur")
        text = res["TranslatedText"].strip()
    except Exception as exc:
        log.exception("translate failed")
        return None, f"amazon translate: {type(exc).__name__}: {str(exc)[:160]}"
    bad = unsupported_in_translation(text, f)
    if bad:
        log.warning(json.dumps({"msg": "urdu rejected", "unsupported": sorted(bad)}))
        return None, "urdu text failed the number check"
    return text, None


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
    text = template_report(facts)
    urdu, why = translate_urdu(english_lines(text), facts)
    out = {"runId": run_id, "source": "sim", "generatedBy": "template", "report": text, "facts": facts}
    if urdu:
        out["translations"] = {"ur": {"text": urdu, "by": "amazon-translate"}}
    else:
        out["translationSkipped"] = why
    body = json.dumps(out, ensure_ascii=False)
    if urdu:  # without the Urdu, the next request tries Amazon Translate again
        _ddb().update_item(TableName=table, Key={"PK": {"S": f"RUN#{run_id}"}, "SK": {"S": "SUMMARY"}},
                           UpdateExpression="SET report = :r", ExpressionAttributeValues={":r": {"S": body}})
    log.info(json.dumps({"msg": "report", "runId": run_id, "urdu": bool(urdu), "translationSkipped": why}))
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
