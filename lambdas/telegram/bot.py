"""POST /telegram: the Baari bot webhook (/start, /join, band buttons, /status, /cold, /leave)."""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import time
from datetime import datetime, timezone

import messages as msg
from tg import Telegram, secret

log = logging.getLogger()
log.setLevel(logging.INFO)

COLD_COOLDOWN_S = 12 * 3600


class Deps:
    """Swapped for fakes in tests."""

    def __init__(self) -> None:
        self._ddb = None
        self._tg = None

    @property
    def ddb(self):
        if self._ddb is None:
            import boto3

            self._ddb = boto3.client("dynamodb")
        return self._ddb

    @property
    def tg(self) -> Telegram:
        if self._tg is None:
            self._tg = Telegram(secret("token"))
        return self._tg

    def webhook_secret(self) -> str:
        return secret("secret")


deps = Deps()


def home_id_for(chat_id: int | str) -> str:
    """Stable, non-reversible home ID: the chat ID never goes onto MQTT or the dashboard."""
    return "tg-" + hashlib.sha256(f"baari:{chat_id}".encode()).hexdigest()[:6]


def handler(event: dict, context: object = None) -> dict:
    headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    if not hmac.compare_digest(headers.get("x-telegram-bot-api-secret-token", ""), deps.webhook_secret()):
        return {"statusCode": 401, "body": "unauthorized"}
    try:
        update = json.loads(event.get("body") or "{}")
    except ValueError:
        return {"statusCode": 400, "body": "bad json"}
    try:
        if "callback_query" in update:
            on_callback(update["callback_query"])
        elif "message" in update and "text" in update["message"]:
            on_text(update["message"])
    except Exception:  # never make Telegram retry a poison update forever
        log.exception("update failed")
    return {"statusCode": 200, "body": "ok"}


def on_text(m: dict) -> None:
    chat_id = m["chat"]["id"]
    parts = m["text"].strip().split()
    cmd = parts[0].split("@")[0].lower() if parts else ""
    log.info(json.dumps({"msg": "command", "cmd": cmd, "homeId": home_id_for(chat_id)}))
    if cmd == "/start":
        _send(chat_id, msg.WELCOME)
    elif cmd == "/join":
        dt = parts[1].upper() if len(parts) > 1 else "DT-07"
        if dt not in msg.DTS:
            _send(chat_id, msg.UNKNOWN_DT)
            return
        buttons = [[{"text": f"{b} °C", "callback_data": f"band:{dt}:{b}"} for b in msg.BANDS]]
        _send(chat_id, msg.pick_band(msg.DTS[dt]), {"inline_keyboard": buttons})
    elif cmd == "/status":
        home = _get_home(chat_id)
        if home is None:
            _send(chat_id, msg.NOT_JOINED)
        else:
            last = home.get("lastStatus", {}).get("S", "Waiting for the power to come back. / बिजली आने का इंतज़ार।")
            _send(chat_id, f"Home {home_id_for(chat_id)}: {last}")
    elif cmd == "/cold":
        _cold(chat_id)
    elif cmd == "/leave":
        _leave(chat_id)
    else:
        _send(chat_id, msg.WELCOME)


def on_callback(q: dict) -> None:
    chat_id = q["message"]["chat"]["id"]
    data = q.get("data", "")
    deps.tg.call("answerCallbackQuery", {"callback_query_id": q["id"]})
    if data.startswith("band:"):
        _, dt, band = data.split(":")
        if dt in msg.DTS and int(band) in msg.BANDS:
            _join(chat_id, dt, int(band))
    elif data.startswith("ack:"):
        home = _get_home(chat_id)
        if home is not None:
            deps.ddb.update_item(TableName=_table(), Key=_home_key(home["dtId"]["S"], chat_id),
                                 UpdateExpression="SET lastAck = :a, lastAckAt = :t",
                                 ExpressionAttributeValues={":a": {"S": data[4:]}, ":t": {"S": _now()}})


def _join(chat_id: int, dt: str, band: int) -> None:
    hid = home_id_for(chat_id)
    deps.ddb.put_item(TableName=_table(), Item={
        **_home_key(dt, chat_id), "source": {"S": "telegram"}, "chatId": {"S": str(chat_id)},
        "dtId": {"S": dt}, "heaterKw": {"N": "1.5"}, "comfortLo": {"N": str(band)},
        "comfortHi": {"N": str(band + 2)}, "credits": {"N": "0"}, "joinedAt": {"S": _now()},
    })
    deps.ddb.put_item(TableName=_table(), Item={
        "PK": {"S": f"CHAT#{chat_id}"}, "SK": {"S": "META"}, "dtId": {"S": dt}, "homeId": {"S": hid},
    })
    _send(chat_id, msg.joined(hid, msg.DTS[dt], band))


def _cold(chat_id: int) -> None:
    home = _get_home(chat_id)
    if home is None:
        _send(chat_id, msg.NOT_JOINED)
        return
    last = float(home.get("coldAt", {}).get("N", "0"))
    if time.time() - last < COLD_COOLDOWN_S:
        _send(chat_id, msg.COLD_USED)
        return
    deps.ddb.update_item(TableName=_table(), Key=_home_key(home["dtId"]["S"], chat_id),
                         UpdateExpression="SET cold = :c, coldAt = :t",
                         ExpressionAttributeValues={":c": {"BOOL": True}, ":t": {"N": str(int(time.time()))}})
    _send(chat_id, msg.COLD_OK)


def _leave(chat_id: int) -> None:
    home = _get_home(chat_id)
    if home is not None:
        deps.ddb.delete_item(TableName=_table(), Key=_home_key(home["dtId"]["S"], chat_id))
    deps.ddb.delete_item(TableName=_table(), Key={"PK": {"S": f"CHAT#{chat_id}"}, "SK": {"S": "META"}})
    _send(chat_id, msg.LEFT)


def _get_home(chat_id: int) -> dict | None:
    ptr = deps.ddb.get_item(TableName=_table(), Key={"PK": {"S": f"CHAT#{chat_id}"}, "SK": {"S": "META"}}).get("Item")
    if not ptr:
        return None
    return deps.ddb.get_item(TableName=_table(), Key=_home_key(ptr["dtId"]["S"], chat_id)).get("Item")


def _home_key(dt: str, chat_id: int | str) -> dict:
    return {"PK": {"S": f"DT#{dt}"}, "SK": {"S": f"HOME#{home_id_for(chat_id)}"}}


def _send(chat_id: int, text: str, markup: dict | None = None) -> None:
    payload = {"chat_id": chat_id, "text": text}
    if markup:
        payload["reply_markup"] = markup
    deps.tg.call("sendMessage", payload)


def _table() -> str:
    return os.environ["TABLE_NAME"]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
