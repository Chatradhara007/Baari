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


def _fixture_scenario(tmp_path, monkeypatch):
    from sim import scenarios
    from sim.tests import weather_fixture as wf

    path = wf.write(tmp_path / "w.json")
    monkeypatch.setitem(scenarios.NAMED, "srinagar-night", lambda: scenarios.srinagar_night(path))
    return wf


def test_named_scenario_uses_observed_temp_and_is_labelled(tmp_path, monkeypatch):
    wf = _fixture_scenario(tmp_path, monkeypatch)
    res = handler({"body": json.dumps({"scenario": "srinagar-night", "seed": 3})})
    assert res["statusCode"] == 200
    body = json.loads(res["body"])
    assert body["source"] == "sim"
    assert body["scenarioName"] == "srinagar-night"
    assert body["provenance"] == "weather: Open-Meteo observed; homes and cut length: simulated"
    assert body["scenario"]["tempC"] == wf.COLDEST_MEAN == body["weather"]["meanC"]
    assert body["scenario"]["seed"] == 3
    assert "provenance" not in json.loads(handler({})["body"])


def test_named_scenario_rejects_fixed_overrides_and_unknown_names(tmp_path, monkeypatch):
    _fixture_scenario(tmp_path, monkeypatch)
    assert handler({"body": json.dumps({"scenario": "srinagar-night", "tempC": 5})})["statusCode"] == 400
    assert handler({"body": json.dumps({"scenario": "nowhere"})})["statusCode"] == 400


def test_restore_check_route():
    res = handler({"routeKey": "POST /restore-check", "body": json.dumps({"seed": 7})})
    assert res["statusCode"] == 200
    body = json.loads(res["body"])
    assert body["source"] == "sim"
    assert set(body) >= {"verdict", "allAtOnce", "withBaari", "summary", "scenario"}
    assert "policies" not in body
    assert handler({"routeKey": "POST /restore-check", "body": "[]"})["statusCode"] == 400


def test_restore_check_with_named_scenario_is_labelled(tmp_path, monkeypatch):
    _fixture_scenario(tmp_path, monkeypatch)
    body = json.loads(handler({"routeKey": "POST /restore-check",
                               "body": json.dumps({"scenario": "srinagar-night"})})["body"])
    assert body["provenance"] == "weather: Open-Meteo observed; homes and cut length: simulated"


def test_lab_options_pick_policies_and_add_events_and_home_frames():
    req = {"homes": 12, "ratedKva": 15, "priorityHomes": 1, "poleOfflineAtMin": 10,
           "policies": ["uncontrolled", "baari", "baari_fallback"], "events": True, "homeFrames": True}
    res = handler({"body": json.dumps(req)})
    assert res["statusCode"] == 200
    body = json.loads(res["body"])
    assert body["source"] == "sim"
    assert list(body["policies"]) == ["uncontrolled", "baari", "baari_fallback"]
    assert body["scenario"]["priorityHomes"] == 1 and body["scenario"]["poleOfflineAtMin"] == 10
    baari = body["policies"]["baari"]
    assert any(e["type"] == "heartbeat_lost" for e in baari["events"])
    assert len(baari["homeFrames"]["state"][0]) == 12


def test_default_response_has_no_events_or_home_frames():
    body = json.loads(handler({"body": "{}"})["body"])
    assert all(set(p) == {"trace", "metrics"} for p in body["policies"].values())


def test_bad_lab_options_are_400():
    for bad in ({"policies": ["magic"]}, {"policies": []}, {"policies": "baari"}, {"events": "yes"},
                {"homeFrames": 1}):
        assert handler({"body": json.dumps(bad)})["statusCode"] == 400
