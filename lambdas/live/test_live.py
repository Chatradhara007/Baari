import json

import pytest

import live
from sim.engine import simulate
from sim.feeder import Scenario, generate_street


def test_build_request_defaults_and_validation():
    req = live.build_request({})
    assert req["worlds"] == ["uncontrolled", "baari"]
    assert req["stepsPerTick"] == 4  # 40x, 1 s ticks, 10 s steps
    with pytest.raises(ValueError):
        live.build_request({"worlds": ["magic"]})


def test_tick_loop_matches_batch_run_and_publishes_contract_topics():
    req = live.build_request({"timeScale": 120})
    state = live.init(req)
    sent = []
    pub = lambda topic, payload: sent.append((topic, json.loads(json.dumps(payload))))
    ticks = 0
    while not state["done"]:
        state = live.tick(json.loads(json.dumps(state)), publish=pub)
        ticks += 1
    assert ticks == 60  # 120 min at 120x with 1 s ticks

    sc = Scenario.from_api(req["scenario"])
    street = generate_street(sc)
    from sim.engine import Evening
    for world in req["worlds"]:
        live_metrics = Evening.restore(street, sc, world, state["state"][world]).metrics()
        assert live_metrics == simulate(street, sc, world).metrics

    topics = {t for t, _ in sent}
    assert topics == {"baari/dt/DT-07/telemetry", "baari/dt/DT-07/event", f"baari/run/{req['runId']}/status"}
    tele = [p for t, p in sent if t.endswith("telemetry")]
    assert all(p["source"] == "sim" and p["world"] in req["worlds"] for p in tele)
    events = [p for t, p in sent if t.endswith("/event")]
    types = {(p["world"], p["type"]) for p in events}
    assert ("uncontrolled", "trip") in types
    assert ("baari", "grant") in types
    assert ("baari", "power_cut") in types
    assert all("simMin" in p and "reason" in p for p in events)


def test_start_rejects_bad_body():
    assert live.start({"body": "[]"})["statusCode"] == 400


def test_real_home_events_are_labelled_real():
    req = live.build_request({"timeScale": 120})
    req["realHomes"] = [{"homeId": "tg-1", "comfortLo": 18, "cold": True}]
    state = live.init(req)
    sent = []
    while not state["done"]:
        state = live.tick(json.loads(json.dumps(state)), publish=lambda t, p: sent.append(p))
    mine = [p for p in sent if p.get("homeId") == "tg-1"]
    assert mine and all(p["source"] == "real" for p in mine)
    assert any(p["type"] == "grant" and p["world"] == "baari" for p in mine)
    tele = [p for p in sent if "homes" in p]
    assert tele[0]["homes"][0] == {**tele[0]["homes"][0], "id": "tg-1", "source": "real"}


def test_start_accepts_base64_body(monkeypatch):
    """API Gateway base64-encodes bodies sent without a JSON content type (e.g. plain curl -d)."""
    import base64

    calls = {}

    class Fake:
        def put_item(self, **kw):
            calls["put"] = kw

        def query(self, **kw):
            return {"Items": []}

        def start_execution(self, **kw):
            calls["sfn"] = json.loads(kw["input"])

    monkeypatch.setenv("TABLE_NAME", "t")
    monkeypatch.setenv("RESTORE_SM_ARN", "arn")
    monkeypatch.setattr(live, "_client", lambda name: Fake())
    body = base64.b64encode(b'{"timeScale": 60}').decode()
    res = live.start({"body": body, "isBase64Encoded": True})
    assert res["statusCode"] == 202
    assert calls["sfn"]["timeScale"] == 60.0


def test_execution_arn():
    sm = "arn:aws:states:ap-south-1:1:stateMachine:baari-restore-dt-dev"
    assert live.execution_arn(sm, "r-1") == "arn:aws:states:ap-south-1:1:execution:baari-restore-dt-dev:r-1"


def test_default_publisher_sends_every_message_in_parallel(monkeypatch):
    sent = []
    monkeypatch.setattr(live, "_client", lambda name: None)
    monkeypatch.setattr(live, "_publish", lambda topic, payload: sent.append(topic))
    state = live.init(live.build_request({}))
    live.tick(state)
    counted = []
    live.tick(state, publish=lambda t, p: counted.append(t))
    assert sorted(sent) == sorted(counted)
    assert sent.count("baari/run/" + state["runId"] + "/status") == 1


def test_state_machine_marks_failed_runs():
    from pathlib import Path

    asl = json.loads((Path(__file__).parents[2] / "statemachines" / "restore_dt.asl.json").read_text())
    states = asl["States"]
    for name in ("Init", "Tick", "Finish"):
        assert states[name]["Catch"][0]["Next"] == "MarkFailed"
    assert states["MarkFailed"]["Next"] == "Failed"
    assert states["Failed"]["Type"] == "Fail"


def test_first_tick_sends_a_frame_at_power_restore():
    state = live.init(live.build_request({}))
    sent = []
    live.tick(state, publish=lambda t, p: sent.append((t, p)))
    for world in state["worlds"]:
        frames = [p for t, p in sent if t.endswith("/telemetry") and p["world"] == world]
        assert frames[0]["simMin"] == 0.0 and frames[0]["powerOn"]
        kinds = [p["type"] for t, p in sent if t.endswith("/event") and p["world"] == world]
        assert kinds[:2] == ["power_cut", "power_restored"]


def test_srinagar_night_live_run_is_labelled(tmp_path, monkeypatch):
    from sim import scenarios
    from sim.tests import weather_fixture as wf

    path = wf.write(tmp_path / "w.json")
    monkeypatch.setitem(scenarios.NAMED, "srinagar-night", lambda: scenarios.srinagar_night(path))
    req = live.build_request({"scenario": "srinagar-night", "timeScale": 120, "overrides": {"adoptionPct": 60}})
    assert req["scenarioName"] == "srinagar-night"
    assert req["scenario"]["tempC"] == wf.COLDEST_MEAN and req["scenario"]["adoptionPct"] == 60
    assert req["scenario"]["cutHours"] == scenarios.CUT_HOURS_3DEC2024
    assert req["weather"]["date"] == wf.COLDEST_DATE
    label = "weather: Open-Meteo observed; homes and cut length: simulated"
    assert req["provenance"] == label

    state = live.init(json.loads(json.dumps(req)))
    sent = []
    state = live.tick(json.loads(json.dumps(state)), publish=lambda t, p: sent.append((t, p)))
    assert sent and all(p["provenance"] == label for _, p in sent)
    assert all(p["source"] == "sim" for t, p in sent if t.endswith("telemetry"))

    with pytest.raises(ValueError):
        live.build_request({"scenario": "srinagar-night", "overrides": {"tempC": 4}})


def test_default_run_has_no_provenance_and_unknown_names_still_run_default():
    req = live.build_request({"scenario": "2024-12-03-pulwama"})
    assert "provenance" not in req and req["scenario"]["tempC"] == -3
    sent = []
    live.tick(live.init(req), publish=lambda t, p: sent.append(p))
    assert all("provenance" not in p for p in sent)


def test_srinagar_night_without_data_file_is_a_400(monkeypatch):
    from sim import weather

    def missing(name):
        raise FileNotFoundError(name)
    monkeypatch.setattr(weather, "data_path", missing)
    res = live.start({"body": json.dumps({"scenario": "srinagar-night"})})
    assert res["statusCode"] == 400 and "srinagar-2024-12.json" in json.loads(res["body"])["error"]


def test_start_and_get_run_keep_the_label(tmp_path, monkeypatch):
    from sim import scenarios
    from sim.tests import weather_fixture as wf

    path = wf.write(tmp_path / "w.json")
    monkeypatch.setitem(scenarios.NAMED, "srinagar-night", lambda: scenarios.srinagar_night(path))
    stored = {}

    class Fake:
        def put_item(self, **kw):
            stored.update(kw["Item"])

        def query(self, **kw):
            return {"Items": [stored] if kw["ExpressionAttributeValues"][":pk"]["S"].startswith("RUN#") else []}

        def start_execution(self, **kw):
            pass

    monkeypatch.setenv("TABLE_NAME", "t")
    monkeypatch.setattr(live, "_client", lambda name: Fake())
    monkeypatch.setenv("RESTORE_SM_ARN", "arn")
    run_id = json.loads(live.start({"body": json.dumps({"scenario": "srinagar-night"})})["body"])["runId"]
    monkeypatch.delenv("RESTORE_SM_ARN")
    run = json.loads(live.get_run({"pathParameters": {"runId": run_id}})["body"])
    assert run["scenarioName"] == "srinagar-night"
    assert run["provenance"] == scenarios.SRINAGAR_PROVENANCE
    assert run["weather"]["meanC"] == run["scenario"]["tempC"] == wf.COLDEST_MEAN
    assert run["timeScale"] == 40 and run["leadSeconds"] == 0 and "preset" not in run


def test_demo_preset_runs_at_5x_and_default_is_unchanged():
    default = live.build_request({})
    assert (default["timeScale"], default["tickSeconds"], default["stepsPerTick"]) == (40.0, 1, 4)
    assert "preset" not in default
    demo = live.build_request({"preset": "demo"})
    assert demo["preset"] == "demo" and demo["timeScale"] == 5.0
    # 10 s steps can't run 5x on 1 s ticks: one step every 2 s instead.
    assert (demo["tickSeconds"], demo["stepsPerTick"]) == (2, 1)
    assert live.build_request({"preset": "demo", "timeScale": 20})["timeScale"] == 20.0  # request wins
    with pytest.raises(ValueError):
        live.build_request({"preset": "slowmo"})


def test_clock_reports_the_speed_it_really_runs():
    for asked in (1, 2, 3, 5, 7, 10, 25, 40, 60, 120, 500):
        tick_s, steps, real = live.clock(float(asked), 10.0)
        assert isinstance(tick_s, int) and tick_s >= 1 and steps >= 1
        assert real == steps * 10.0 / tick_s
        assert 120 * 60 / 10 / steps <= 720  # Step Functions history stays far under its limit
    assert live.clock(5.0, 10.0)[2] == 5.0 and live.clock(1.0, 10.0)[2] == 1.0


def test_demo_grant_events_carry_turn_length_and_speed():
    state, sent = live.init(live.build_request({"preset": "demo", "worlds": ["baari"]})), []
    while not any(p.get("type") == "grant" for p in sent):
        state = live.tick(state, publish=lambda t, p: sent.append(p))
    from sim.policies import Baari

    grant = next(p for p in sent if p.get("type") == "grant")
    assert grant["turnSimMin"] == Baari.max_on_min and grant["timeScale"] == 5.0
    status = [p for p in sent if "state" in p]
    assert status[-1]["timeScale"] == 5.0


def test_start_is_capped_when_runs_are_going(monkeypatch):
    class Fake:
        def list_executions(self, **kw):
            return {"executions": [{}] * live.MAX_RUNNING}

        def start_execution(self, **kw):
            raise AssertionError("must not start")

    monkeypatch.setenv("TABLE_NAME", "t")
    monkeypatch.setenv("RESTORE_SM_ARN", "arn")
    monkeypatch.setattr(live, "_client", lambda name: Fake())
    assert live.start({"body": "{}"})["statusCode"] == 429


def test_get_run_rejects_malformed_ids(monkeypatch):
    monkeypatch.setattr(live, "_client", lambda name: (_ for _ in ()).throw(AssertionError("no db call")))
    for rid in ("", "../x", "r-XYZ", "r-0123456789"):
        assert live.get_run({"pathParameters": {"runId": rid}})["statusCode"] == 404


def test_demo_warns_real_homes_before_power_returns(monkeypatch):
    started = {}

    class Fake:
        def put_item(self, **kw):
            pass

        def query(self, **kw):
            return {"Items": [{"SK": {"S": "HOME#tg-1"}, "source": {"S": "telegram"}, "comfortLo": {"N": "18"},
                               "joinedAt": {"S": "2026-12-18T10:00:00Z"}},
                              {"SK": {"S": "HOME#h001"}, "source": {"S": "sim"}}]}

        def start_execution(self, **kw):
            started.update(json.loads(kw["input"]))

    monkeypatch.setenv("TABLE_NAME", "t")
    monkeypatch.setenv("RESTORE_SM_ARN", "arn")
    monkeypatch.setattr(live, "running_count", lambda: 0)
    monkeypatch.setattr(live, "_client", lambda name: Fake())
    sent = []
    res = live.start({"body": json.dumps({"preset": "demo"})}, publish=lambda t, p: sent.append((t, p)))
    assert res["statusCode"] == 202 and started["leadSeconds"] == 30
    status = [p for t, p in sent if t.endswith("/status")]
    assert status == [{**status[0], "state": "cut", "restoresInS": 30}]
    warn = [p for t, p in sent if t.endswith("/event")]
    assert [(p["homeId"], p["type"], p["source"], p["world"]) for p in warn] == [("tg-1", "restore_soon", "real", "baari")]
    assert warn[0]["leadSeconds"] == 30 and warn[0]["timeScale"] == 5.0


def test_default_has_no_lead_and_sends_nothing_early():
    req = live.build_request({})
    assert req["leadSeconds"] == 0 and live.warnings({**req, "realHomes": [{"homeId": "tg-1"}]}) == []
    for bad in (-1, 121, float("nan")):
        with pytest.raises(ValueError):
            live.build_request({"leadSeconds": bad})


def test_state_machine_waits_the_lead_before_init():
    from pathlib import Path

    asl = json.loads((Path(__file__).parents[2] / "statemachines" / "restore_dt.asl.json").read_text())
    assert asl["StartAt"] == "Lead"
    lead = asl["States"]["Lead"]
    assert lead["Default"] == "Init" and lead["Choices"][0]["Next"] == "LeadWait"
    assert asl["States"]["LeadWait"] == {"Type": "Wait", "SecondsPath": "$.leadSeconds", "Next": "Init"}
