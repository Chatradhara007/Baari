"""Tiny Telegram Bot API client (stdlib only) and the bot secrets from SSM Parameter Store."""
from __future__ import annotations

import json
import os
import urllib.request
import uuid

_cache: dict[str, str] = {}


def secret(name: str) -> str:
    """Reads /baari/{stage}/telegram-{name} (SecureString) once per container."""
    if name not in _cache:
        import boto3

        path = f"/baari/{os.environ.get('STAGE', 'dev')}/telegram-{name}"
        _cache[name] = boto3.client("ssm").get_parameter(Name=path, WithDecryption=True)["Parameter"]["Value"]
    return _cache[name]


class Telegram:
    def __init__(self, token: str) -> None:
        self.base = f"https://api.telegram.org/bot{token}/"

    def call(self, method: str, payload: dict) -> dict:
        req = urllib.request.Request(self.base + method, data=json.dumps(payload).encode(),
                                     headers={"content-type": "application/json"})
        with urllib.request.urlopen(req, timeout=8) as r:
            return json.loads(r.read())

    def send_voice(self, chat_id: int | str, ogg: bytes, caption: str = "") -> dict:
        boundary = uuid.uuid4().hex
        parts = []
        for key, val in (("chat_id", str(chat_id)), ("caption", caption)):
            parts.append(f'--{boundary}\r\ncontent-disposition: form-data; name="{key}"\r\n\r\n{val}\r\n'.encode())
        parts.append((f'--{boundary}\r\ncontent-disposition: form-data; name="voice"; filename="turn.ogg"\r\n'
                      f"content-type: audio/ogg\r\n\r\n").encode() + ogg + b"\r\n")
        parts.append(f"--{boundary}--\r\n".encode())
        req = urllib.request.Request(self.base + "sendVoice", data=b"".join(parts),
                                     headers={"content-type": f"multipart/form-data; boundary={boundary}"})
        with urllib.request.urlopen(req, timeout=10) as r:
            return json.loads(r.read())
