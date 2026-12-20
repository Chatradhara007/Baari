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


class _Translate:
    def __init__(self, out=None, exc=None):
        self.out, self.exc, self.calls = out, exc, []

    def translate_text(self, **kw):
        self.calls.append(kw)
        if self.exc:
            raise self.exc
        return {"TranslatedText": self.out(kw["Text"])}


def test_urdu_comes_from_amazon_translate_and_keeps_only_fact_numbers():
    f = facts()
    en = report.english_lines(template_report(f))
    assert len(en.splitlines()) == 4
    # A plausible Urdu line set: same numbers, some written in Urdu digits, a minus moved by right-to-left text.
    urdu_digits = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
    ok = _Translate(lambda text: text.replace("-3.0", "3.0-").translate(urdu_digits) + " اردو")
    text, why = report.translate_urdu(en, f, client=ok)
    assert why is None and text.endswith("اردو")
    assert ok.calls[0]["SourceLanguageCode"] == "en" and ok.calls[0]["TargetLanguageCode"] == "ur"

    invented = _Translate(lambda text: text + " 999")
    assert report.translate_urdu(en, f, client=invented) == (None, "urdu text failed the number check")

    down = _Translate(exc=RuntimeError("throttled"))
    text, why = report.translate_urdu(en, f, client=down)
    assert text is None and "RuntimeError" in why


def test_template_never_prints_none_when_a_world_is_missing():
    only_today = {"dt": "DT-07", "simulated": True, "outsideC": -3.0, "cutHours": 3.0, "homes": 12,
                  "ratedKva": 15.0, "worlds": {"uncontrolled": {"peakLoadPct": 165.1, "trips": 6,
                                                                "firstTripMinute": 2.0}}}
    text = template_report(only_today)
    assert "None" not in text and "no Baari world" in text
    only_baari = dict(only_today, worlds={"baari": {"peakLoadPct": 88.0, "trips": 0, "grants": 9,
                                                     "coldestIndoorC": 8.1, "longestWaitMin": 31.0}})
    text = template_report(only_baari)
    assert "None" not in text and "no uncontrolled world" in text
    assert unsupported_numbers(text, only_baari) == set()
