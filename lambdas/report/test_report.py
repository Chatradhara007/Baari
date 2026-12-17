import report
from report import allowed_numbers, build_facts, numbers_in, template_report, unsupported_numbers

POLICIES = {
    "uncontrolled": {"peakPct": 157.8, "trips": 1, "firstTripMin": 1.83, "minIndoorC": 4.5, "maxWaitMin": 0.0},
    "baari": {"peakPct": 91.9, "trips": 0, "firstTripMin": None, "minIndoorC": 6.97, "maxWaitMin": 40.0},
}
EVENTS = [{"world": "uncontrolled", "type": "trip", "reason": "load 158% for 2 min"}] + \
         [{"world": "baari", "type": "grant"}] * 37 + [{"world": "baari", "type": "revoke"}] * 5
SUMMARY = {"scenario": {"tempC": -3.0, "cutHours": 3.0, "homes": 80, "ratedKva": 100.0}}


def facts():
    return build_facts(SUMMARY, POLICIES, EVENTS)


def test_facts_come_from_metrics_and_events():
    f = facts()
    assert f["worlds"]["baari"]["grants"] == 37 and f["worlds"]["baari"]["revokes"] == 5
    assert f["worlds"]["uncontrolled"]["tripReason"] == "load 158% for 2 min"
    assert f["simulated"] is True


def test_template_uses_only_fact_numbers_and_has_eight_lines():
    f = facts()
    text = template_report(f)
    assert len(text.splitlines()) == 8
    assert unsupported_numbers(text, f) == set()


def test_invented_numbers_are_caught():
    f = facts()
    assert unsupported_numbers("Baari saved 12 transformers and Rs 2.5 lakh.", f) == {"12", "2.5"}
    assert unsupported_numbers("Peak 91.9%, coldest 6.97 °C, 37 turns.", f) == set()


def test_number_normalisation():
    assert numbers_in("3.0 h and 3 h, -3 °C") == {"3", "-3"}
    assert "100" in allowed_numbers(facts())


class _Msg:
    def __init__(self, text):
        self.stop_reason, self.content = "end_turn", [type("B", (), {"type": "text", "text": text})()]


def _fake_client(behaviour):
    calls = []

    def create(model, **kw):
        calls.append(model)
        return behaviour(model)

    return calls, type("C", (), {"messages": type("M", (), {"create": staticmethod(create)})})()


def test_falls_back_to_the_next_model_then_to_the_template(monkeypatch):
    f = facts()
    good = template_report(f)  # eight lines using only fact numbers
    monkeypatch.setattr(report, "MODEL_IDS", ["m.one", "m.two"])

    def only_two(model):
        if model == "m.one":
            raise RuntimeError("404 model does not exist")
        return _Msg(good)

    calls, client = _fake_client(only_two)
    monkeypatch.setattr(report, "_claude", lambda: client)
    text, by, why = report._generate(f)
    assert (by, calls) == ("bedrock", ["m.one", "m.two"]) and text == good
    assert "m.one" in why and "404" in why

    calls, client = _fake_client(lambda m: (_ for _ in ()).throw(RuntimeError("nope")))
    monkeypatch.setattr(report, "_claude", lambda: client)
    text, by, why = report._generate(f)
    assert by == "template" and calls == ["m.one", "m.two"] and "m.two" in why
