import base64
import json

from whatif import handler


def test_returns_four_policies():
    res = handler({"body": json.dumps({"tempC": -6, "cutHours": 4, "seed": 2})})
    assert res["statusCode"] == 200
    body = json.loads(res["body"])
    assert body["source"] == "sim"
    assert set(body["policies"]) == {"uncontrolled", "stagger", "roundrobin", "baari"}
    assert body["scenario"]["tempC"] == -6


def test_empty_and_base64_bodies():
    assert handler({})["statusCode"] == 200
    enc = base64.b64encode(b'{"seed": 4}').decode()
    assert json.loads(handler({"body": enc, "isBase64Encoded": True})["body"])["scenario"]["seed"] == 4


def test_bad_input_is_400():
    assert handler({"body": "not json"})["statusCode"] == 400
    assert handler({"body": "[1,2]"})["statusCode"] == 400
    assert handler({"body": json.dumps({"tempC": "cold"})})["statusCode"] == 400
