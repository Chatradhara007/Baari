"""IoT rule target: turns Baari decisions for real (Telegram) homes into messages.

Rule SQL: SELECT *, topic(3) AS dtId FROM 'baari/dt/+/event'
          WHERE source = 'real' AND world = 'baari'
A grant gets a text with [Switched on] [Not needed] buttons plus a Hindi voice note (Polly).
`restore_soon` (before a run with a lead time) asks the home to wait for its turn, with a voice note too.
"""
from __future__ import annotations

import json
import logging
import os

import messages as msg
from tg import Telegram, secret

log = logging.getLogger()
log.setLevel(logging.INFO)

POLLY_VOICE = "Kajal"  # neural, hi-IN


class Deps:
    def __init__(self) -> None:
        self._ddb = self._polly = self._tg = None

    @property
    def ddb(self):
        if self._ddb is None:
            import boto3

            self._ddb = boto3.client("dynamodb")
        return self._ddb

    @property
    def polly(self):
        if self._polly is None:
            import boto3

            self._polly = boto3.client("polly")
        return self._polly

    @property
    def tg(self) -> Telegram:
        if self._tg is None:
            self._tg = Telegram(secret("token"))
        return self._tg


deps = Deps()
_voice_cache: dict[str, bytes] = {}


def handler(event: dict, context: object = None) -> dict:
    kind, home_id, dt = event.get("type"), event.get("homeId"), event.get("dtId", "DT-07")
    if kind not in ("restore_soon", "grant", "revoke", "served") or not home_id:
        return {"sent": False}
    key = {"PK": {"S": f"DT#{dt}"}, "SK": {"S": f"HOME#{home_id}"}}
    home = deps.ddb.get_item(TableName=os.environ["TABLE_NAME"], Key=key).get("Item")
    if not home or "chatId" not in home:
        return {"sent": False}
    chat_id = home["chatId"]["S"]
    reason = event.get("reason", "")

    if kind == "restore_soon":
        text, status = msg.restore_soon(event), "power returning, wait for your turn / बारी का इंतज़ार"
        deps.tg.call("sendMessage", {"chat_id": chat_id, "text": text})
        deps.tg.send_voice(chat_id, _voice(msg.RESTORE_SOON_VOICE_HI))
    elif kind == "grant":
        text, status = msg.grant(reason, event), "your turn now / आपकी बारी"
        buttons = {"inline_keyboard": [[{"text": "Switched on ✅", "callback_data": "ack:on"},
                                        {"text": "Not needed", "callback_data": "ack:no"}]]}
        deps.tg.call("sendMessage", {"chat_id": chat_id, "text": text, "reply_markup": buttons})
        deps.tg.send_voice(chat_id, _voice(msg.GRANT_VOICE_HI))
    elif kind == "revoke":
        text, status = msg.revoke(reason), "waiting for your next turn / अगली बारी का इंतज़ार"
        deps.tg.call("sendMessage", {"chat_id": chat_id, "text": text})
    else:
        text, status = msg.served(reason), "warm / गर्म"
        deps.tg.call("sendMessage", {"chat_id": chat_id, "text": text})

    deps.ddb.update_item(TableName=os.environ["TABLE_NAME"], Key=key,
                         UpdateExpression="SET lastStatus = :s",
                         ExpressionAttributeValues={":s": {"S": status}})
    log.info(json.dumps({"msg": "notified", "type": kind, "homeId": home_id, "runId": event.get("runId")}))
    return {"sent": True}


def _voice(text: str) -> bytes:
    if text not in _voice_cache:
        res = deps.polly.synthesize_speech(Text=text, VoiceId=POLLY_VOICE, Engine="neural",
                                           LanguageCode="hi-IN", OutputFormat="ogg_opus")
        _voice_cache[text] = res["AudioStream"].read()
    return _voice_cache[text]
