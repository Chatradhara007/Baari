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
