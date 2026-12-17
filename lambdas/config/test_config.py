import json

import config


def test_build_has_everything_a_browser_needs():
    out = config.build("abc-ats.iot.ap-south-1.amazonaws.com", "ap-south-1", "ap-south-1:pool")
    assert out["mqttUrl"] == "wss://abc-ats.iot.ap-south-1.amazonaws.com/mqtt"
    assert out["identityPoolId"] == "ap-south-1:pool" and out["clientIdPrefix"] == "baari-web-"
    assert set(out["topics"]) == {"telemetry", "event", "status"}


def test_handler_returns_json(monkeypatch):
    monkeypatch.setattr(config, "_iot_endpoint", lambda: "x.iot.ap-south-1.amazonaws.com")
    monkeypatch.setenv("AWS_REGION", "ap-south-1")
    monkeypatch.setenv("IDENTITY_POOL_ID", "ap-south-1:p")
    res = config.handler({})
    assert res["statusCode"] == 200 and json.loads(res["body"])["iotEndpoint"].startswith("x.iot")
