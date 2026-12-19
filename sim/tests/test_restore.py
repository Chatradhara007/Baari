import re

from sim import restore
from sim.engine import simulate
from sim.feeder import Scenario, generate_street


def _numbers(text: str) -> set[float]:
    return {float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", text)}


def test_default_evening_trips_all_at_once_but_not_with_baari():
    r = restore.check(Scenario())
    assert r["source"] == "sim" and r["verdict"] == "trip_unless_staged"
    sc = Scenario().clamped()
    st = generate_street(sc)
    for key, policy in (("allAtOnce", "uncontrolled"), ("withBaari", "baari")):
        m = simulate(st, sc, policy).metrics
        assert r[key] == {k: m[k] for k in restore.KEYS}


def test_every_number_in_the_summary_comes_from_the_metrics():
    for sc in (Scenario(), Scenario(adoption_pct=30), Scenario(temp_c=8, homes=30)):
        r = restore.check(sc)
        allowed = {float(v) for side in ("allAtOnce", "withBaari") for v in r[side].values() if v is not None}
        allowed |= {float(r["scenario"]["homes"])}
        assert _numbers(r["summary"]) <= allowed, r["summary"]


def test_verdicts():
    ok = {"trips": 0}
    trip = {"trips": 1}
    assert restore.verdict(ok, ok) == "safe"
    assert restore.verdict(trip, ok) == "trip_unless_staged"
    assert restore.verdict(trip, trip) == "trips_anyway"


def test_partial_adoption_summary_admits_overload_and_homes_left_out():
    r = restore.check(Scenario(adoption_pct=30))
    b = r["withBaari"]
    if b["overloadMin100"]:
        assert "Above rating" in r["summary"]
    if b["homesNeverHeated"]:
        assert "get no turn" in r["summary"]
