import pytest

from sim import scenarios, weather
from sim.feeder import Scenario
from sim.tests import weather_fixture as wf


def test_coldest_evening_is_mean_of_6_to_10_pm_inclusive():
    ev = weather.coldest_evening(wf.doc())
    assert ev["date"] == wf.COLDEST_DATE
    assert ev["meanC"] == wf.COLDEST_MEAN
    assert ev["readings"] == 5  # 18, 19, 20, 21, 22 h; 17 h and 23 h left out
    assert ev["minC"] == -10.0
    assert ev["eveningsInFile"] == 31


def test_utc_export_is_shifted_to_ist():
    # The same instants written as UTC times read back as the same IST evening.
    assert weather.coldest_evening(wf.doc(utc_offset_s=0)) == weather.coldest_evening(wf.doc())


def test_nulls_dropped_and_bad_files_rejected():
    assert len(weather.evenings(weather.local_readings(wf.doc()))["2024-12-09"]) == 4
    with pytest.raises(ValueError):
        weather.local_readings(wf.doc(unit="°F"))
    with pytest.raises(ValueError):
        weather.local_readings({"hourly": {"time": ["2024-12-01T00:00"], "temperature_2m": []}})
    one_evening = {"utc_offset_seconds": 19800, "hourly": {
        "time": ["2024-12-01T18:00", "2024-12-01T19:00"], "temperature_2m": [1.0, 2.0]}}
    with pytest.raises(ValueError):
        weather.coldest_evening(one_evening)


def test_srinagar_night_fixes_temp_and_cut_and_labels_them(tmp_path):
    named = scenarios.srinagar_night(wf.write(tmp_path / "w.json"))
    assert named["inputs"] == {"tempC": wf.COLDEST_MEAN, "cutHours": scenarios.CUT_HOURS_3DEC2024}
    assert named["provenance"] == "weather: Open-Meteo observed; homes and cut length: simulated"
    assert named["weather"]["source"] == "Open-Meteo" and named["weather"]["date"] == wf.COLDEST_DATE


def test_apply_rejects_overrides_unknown_names_and_missing_file(tmp_path, monkeypatch):
    path = wf.write(tmp_path / "w.json")
    monkeypatch.setitem(scenarios.NAMED, "srinagar-night", lambda: scenarios.srinagar_night(path))
    body, meta = scenarios.apply("srinagar-night", {"adoptionPct": 30})
    assert Scenario.from_api(body).temp_c == wf.COLDEST_MEAN and body["adoptionPct"] == 30
    assert meta["scenarioName"] == "srinagar-night"
    for bad in ({"tempC": 5}, {"cutHours": 1}):
        with pytest.raises(ValueError):
            scenarios.apply("srinagar-night", bad)
    with pytest.raises(ValueError):
        scenarios.apply("nowhere", {})

    def missing(name):
        raise FileNotFoundError(name)
    monkeypatch.setattr(weather, "data_path", missing)
    with pytest.raises(ValueError, match="srinagar-2024-12.json"):
        scenarios.srinagar_night()


@pytest.mark.skipif(not (weather.Path(__file__).resolve().parents[2] / "data" / scenarios.SRINAGAR_FILE).is_file(),
                    reason="data/srinagar-2024-12.json not added yet")
def test_real_srinagar_file():
    named = scenarios.srinagar_night()
    w = named["weather"]
    assert w["date"].startswith("2024-12-") and w["readings"] >= weather.MIN_READINGS
    assert w["minC"] <= w["meanC"]
    assert named["inputs"]["tempC"] == w["meanC"]
