import io
import json

import pytest

import bot
import notify


class FakeDdb:
    def __init__(self):
        self.items = {}

    @staticmethod
    def _k(key):
        return key["PK"]["S"], key["SK"]["S"]

    def put_item(self, TableName, Item):
        self.items[self._k(Item)] = dict(Item)

    def get_item(self, TableName, Key):
        it = self.items.get(self._k(Key))
        return {"Item": it} if it else {}

    def delete_item(self, TableName, Key):
        self.items.pop(self._k(Key), None)

    def update_item(self, TableName, Key, UpdateExpression, ExpressionAttributeValues, **_):
        it = self.items.setdefault(self._k(Key), dict(Key))
        for part in UpdateExpression.removeprefix("SET ").split(","):
            name, val = (x.strip() for x in part.split("="))
            it[name] = ExpressionAttributeValues[val]


class FakeTg:
    def __init__(self):
        self.calls = []

    def call(self, method, payload):
        self.calls.append((method, payload))
        return {"ok": True}

    def send_voice(self, chat_id, ogg, caption=""):
        self.calls.append(("sendVoice", {"chat_id": chat_id, "bytes": len(ogg)}))
        return {"ok": True}


class FakePolly:
    def __init__(self):
        self.n = 0

    def synthesize_speech(self, **kw):
        self.n += 1
        assert kw["LanguageCode"] == "hi-IN" and kw["OutputFormat"] == "ogg_opus"
        return {"AudioStream": io.BytesIO(b"OggS-fake")}


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("TABLE_NAME", "baari-test")
    ddb, tg = FakeDdb(), FakeTg()
    monkeypatch.setattr(bot.deps, "_ddb", ddb)
    monkeypatch.setattr(bot.deps, "_tg", tg)
    monkeypatch.setattr(bot.deps, "webhook_secret", lambda: "s3cret")
    monkeypatch.setattr(notify.deps, "_ddb", ddb)
    monkeypatch.setattr(notify.deps, "_tg", tg)
    monkeypatch.setattr(notify.deps, "_polly", FakePolly())
    notify._voice_cache.clear()
    return ddb, tg


def hook(update, secret="s3cret"):
    return bot.handler({"headers": {"X-Telegram-Bot-Api-Secret-Token": secret}, "body": json.dumps(update)})


def text(chat, t):
    return {"message": {"chat": {"id": chat}, "text": t}}


def press(chat, data):
    return {"callback_query": {"id": "q1", "data": data, "message": {"chat": {"id": chat}}}}


def test_rejects_wrong_secret(env):
    assert hook(text(1, "/start"), secret="nope")["statusCode"] == 401
    assert env[1].calls == []


def test_join_flow_creates_home_without_leaking_chat_id(env):
    ddb, tg = env
    hook(text(42, "/join DT-07"))
    assert tg.calls[-1][1]["reply_markup"]["inline_keyboard"][0][1]["callback_data"] == "band:DT-07:18"
    hook(press(42, "band:DT-07:18"))
    hid = bot.home_id_for(42)
    home = ddb.items[("DT#DT-07", f"HOME#{hid}")]
    assert home["source"] == {"S": "telegram"} and home["comfortLo"] == {"N": "18"}
    assert "42" not in hid
    assert ddb.items[("CHAT#42", "META")]["homeId"] == {"S": hid}


def test_unknown_dt_and_not_joined(env):
    _, tg = env
    hook(text(5, "/join DT-99"))
    assert "Only DT-07" in tg.calls[-1][1]["text"]
    hook(text(5, "/status"))
    assert "haven't joined" in tg.calls[-1][1]["text"]


def test_cold_once_per_evening(env):
    ddb, tg = env
    hook(press(7, "band:DT-07:16"))
    hook(text(7, "/cold"))
    assert ddb.items[("DT#DT-07", f"HOME#{bot.home_id_for(7)}")]["cold"] == {"BOOL": True}
    hook(text(7, "/cold"))
    assert "already used" in tg.calls[-1][1]["text"]


def test_leave_removes_home(env):
    ddb, _ = env
    hook(press(9, "band:DT-07:20"))
    hook(text(9, "/leave"))
    assert not any(k[1].startswith("HOME#") for k in ddb.items)


def test_grant_sends_text_buttons_and_hindi_voice_then_status(env):
    ddb, tg = env
    hook(press(42, "band:DT-07:18"))
    hid = bot.home_id_for(42)
    res = notify.handler({"type": "grant", "homeId": hid, "dtId": "DT-07", "source": "real", "world": "baari",
                          "reason": "granted: 9.1 C, deficit 8.9 C, waited 3 min"})
    assert res == {"sent": True}
    methods = [m for m, _ in tg.calls]
    assert methods[-2:] == ["sendMessage", "sendVoice"]
    assert "Your turn" in tg.calls[-2][1]["text"]
    hook(text(42, "/status"))
    assert "your turn now" in tg.calls[-1][1]["text"]


def test_notify_ignores_sim_homes_and_other_types(env):
    assert notify.handler({"type": "grant", "homeId": "h001", "dtId": "DT-07"}) == {"sent": False}
    assert notify.handler({"type": "trip", "dtId": "DT-07"}) == {"sent": False}


def test_voice_is_synthesised_once(env):
    hook(press(1, "band:DT-07:18"))
    for _ in range(3):
        notify.handler({"type": "grant", "homeId": bot.home_id_for(1), "dtId": "DT-07", "reason": ""})
    assert notify.deps._polly.n == 1


def test_grant_message_uses_event_numbers_when_present():
    from messages import grant

    ev = {"tInC": 10.5, "deficitC": 5.5, "waitedMin": 40}
    text = grant("granted: raw reason", ev)
    assert "10.5 °C" in text and "5.5 °C below" in text and "40 min" in text and "raw reason" not in text
    assert "granted: raw reason" in grant("granted: raw reason")  # old events still work


def test_turn_length_is_real_time_at_the_runs_speed():
    from messages import grant, turn_length

    assert turn_length({"turnSimMin": 20, "timeScale": 5}) == ("about 4 real minutes", "लगभग 4 मिनट")
    assert turn_length({"turnSimMin": 20, "timeScale": 40}) == ("about 30 real seconds", "लगभग 30 सेकंड")
    assert turn_length({"turnSimMin": 6, "timeScale": 1}) == ("about 6 real minutes", "लगभग 6 मिनट")
    assert turn_length({"turnSimMin": 20}) is None and turn_length({}) is None
    text = grant("r", {"turnSimMin": 20.0, "timeScale": 5.0})
    assert "about 4 real minutes" in text and "5x" in text and "20 simulated min" in text
    assert "valid" not in text and "5 min" not in text
    assert "real" not in grant("r")  # an event without the numbers makes no claim about time


def test_grant_from_a_demo_run_tells_the_phone_real_minutes(env):
    """End to end: the live demo preset's grant event, as the IoT rule delivers it, through notify."""
    import importlib
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).parents[1] / "live"))
    live = importlib.import_module("live")
    ddb, tg = env
    hook(press(7, "band:DT-07:20"))
    hid = bot.home_id_for(7)
    req = live.build_request({"preset": "demo"})
    req["realHomes"] = [{"homeId": hid, "comfortLo": 20, "cold": True}]
    state, sent = live.init(req), []
    while not any(p.get("homeId") == hid and p.get("type") == "grant" for p in sent):
        state = live.tick(state, publish=lambda t, p: sent.append(p))
    ev = next(p for p in sent if p.get("homeId") == hid and p.get("type") == "grant")
    assert ev["source"] == "real" and ev["timeScale"] == 5.0
    assert notify.handler({**ev, "dtId": "DT-07"}) == {"sent": True}
    from messages import turn_length

    real = turn_length(ev)[0]
    assert real in tg.calls[-2][1]["text"]
    assert real == f"about {round(ev['turnSimMin'] / 5)} real minutes"


def test_restore_soon_tells_the_home_to_wait_with_a_voice_note(env):
    ddb, tg = env
    hook(press(5, "band:DT-07:18"))
    hid = bot.home_id_for(5)
    res = notify.handler({"type": "restore_soon", "homeId": hid, "dtId": "DT-07", "source": "real",
                          "world": "baari", "leadSeconds": 30, "timeScale": 5.0, "reason": "x"})
    assert res == {"sent": True}
    assert [m for m, _ in tg.calls][-2:] == ["sendMessage", "sendVoice"]
    msg_text = tg.calls[-2][1]["text"]
    assert "about 30 real seconds" in msg_text and "don't switch your heater on yet" in msg_text
    assert "लगभग 30 सेकंड में" in msg_text
    hook(text(5, "/status"))
    assert "wait for your turn" in tg.calls[-1][1]["text"]
