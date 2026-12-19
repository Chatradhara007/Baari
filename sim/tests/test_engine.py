import time

import pytest

from sim.engine import Evening, run_evening, simulate
from sim.feeder import Scenario, generate_street
from sim.policies import POLICY_NAMES


def run(policy: str, **kw):
    sc = Scenario(**kw).clamped()
    return simulate(generate_street(sc), sc, policy)


def test_same_seed_same_output_and_different_seed_differs():
    a = run_evening(Scenario(seed=11))
    b = run_evening(Scenario(seed=11))
    c = run_evening(Scenario(seed=12))
    for p in POLICY_NAMES:
        assert a["policies"][p] == b["policies"][p]
    assert a["policies"]["baari"]["trace"] != c["policies"]["baari"]["trace"]


def test_cold_load_pickup_trips_uncontrolled_on_default_street():
    m = run("uncontrolled").metrics
    assert m["peakPct"] > 150
    assert m["trips"] == 1


@pytest.mark.parametrize("seed", range(5))
@pytest.mark.parametrize("temp", [-10.0, -3.0, 4.0])
def test_baari_stays_under_limit_with_full_compliance(seed, temp):
    m = run("baari", seed=seed, temp_c=temp).metrics
    assert m["trips"] == 0
    assert m["peakPct"] <= 95.0  # 90% target plus base-load noise between control ticks


def test_baari_grants_everyone_at_once_when_capacity_exists():
    m = run("baari", rated_kva=400).metrics
    assert m["maxWaitMin"] <= 1.0
    assert m["peakPct"] < 90


def test_baari_gives_every_home_a_turn():
    m = run("baari").metrics
    assert m["maxWaitMin"] < 60


def test_baari_survives_people_ignoring_turns():
    m = run("baari", ignore_pct=30).metrics
    assert m["trips"] == 0


def test_baari_keeps_coldest_home_warmer_than_uncontrolled():
    u = run("uncontrolled").metrics
    b = run("baari").metrics
    assert b["minIndoorC"] > u["minIndoorC"]
    assert b["degreeMinBelowComfort"] < u["degreeMinBelowComfort"]


def test_zero_adoption_behaves_like_uncontrolled():
    assert run("baari", adoption_pct=0).metrics == run("uncontrolled", adoption_pct=0).metrics


def test_trace_shape():
    r = run_evening(Scenario())
    for p in POLICY_NAMES:
        tr = r["policies"][p]["trace"]
        n = len(tr["tMin"])
        assert n == 120
        assert all(len(v) == n for v in tr.values())
    assert r["source"] == "sim"


def test_four_policies_under_half_a_second():
    best = min(_timed() for _ in range(3))
    assert best < 0.5, f"run_evening took {best:.3f} s"


def _timed() -> float:
    t = time.perf_counter()
    run_evening(Scenario())
    return time.perf_counter() - t


def test_api_round_trip_clamps():
    sc = Scenario.from_api({"tempC": -40, "adoptionPct": 250, "heaterMix": [1, 1, 0], "seed": 3})
    assert sc.temp_c == -15 and sc.adoption_pct == 100 and sc.heater_mix == (0.5, 0.5, 0.0)
    assert Scenario.from_api(sc.to_api()) == sc


@pytest.mark.parametrize("policy", POLICY_NAMES)
def test_snapshot_resume_matches_uninterrupted_run(policy):
    """Live mode runs the evening in chunks across Lambda calls; the result must not change."""
    import json

    from sim.engine import Evening

    sc = Scenario(seed=5, ignore_pct=20).clamped()
    street = generate_street(sc)
    whole = simulate(street, sc, policy)

    ev = Evening(street, sc, policy)
    events = []
    while not ev.done:
        ev.run(max_steps=37)
        events += ev.events
        snap = json.loads(json.dumps(ev.snapshot()))
        ev = Evening.restore(generate_street(sc), sc, policy, snap)
    assert ev.metrics() == whole.metrics
    assert ev.trace() == whole.trace
    assert events == whole.events


def test_frame_matches_contract():
    from sim.engine import Evening

    sc = Scenario().clamped()
    ev = Evening(generate_street(sc), sc, "baari")
    ev.run(max_steps=12)
    f = ev.frame()
    assert {"simMin", "loadKva", "ratedKva", "loadPct", "ambientC", "topOilC", "hotSpotC", "powerOn", "homes"} <= set(f)
    assert len(f["homes"]) == sc.homes and f["homes"][0]["source"] == "sim"


def test_real_homes_take_seats_follow_baari_and_are_labelled():
    from sim.engine import Evening
    from sim.feeder import with_real_homes

    sc = Scenario().clamped()
    street = with_real_homes(generate_street(sc), [{"homeId": "tg-a", "comfortLo": 20}, {"homeId": "tg-b", "cold": True}])
    assert street.ids[:2] == ["tg-a", "tg-b"] and street.source(0) == "real" and street.source(2) == "sim"
    assert street.comfort_lo[0] == 20 and street.comfort_hi[0] == 22
    ev = Evening(street, sc, "baari")
    ev.run()
    granted = {e["homeId"] for e in ev.events if e["type"] == "grant"}
    assert {"tg-a", "tg-b"} <= granted
    assert ev.frame()["homes"][0]["source"] == "real"


def test_cold_flag_moves_a_home_up_the_queue():
    from sim.engine import Evening
    from sim.feeder import with_real_homes

    sc = Scenario().clamped()
    base = generate_street(sc)
    first_grant = {}
    for cold in (False, True):
        ev = Evening(with_real_homes(base, [{"homeId": "tg-a", "comfortLo": 18, "cold": cold}]), sc, "baari")
        ev.run()
        first_grant[cold] = min(e["tMin"] for e in ev.events if e.get("homeId") == "tg-a" and e["type"] == "grant")
    assert first_grant[True] < first_grant[False]


def test_restore_before_first_step_keeps_power_restored_event():
    sc = Scenario()
    street = generate_street(sc)
    ev = Evening.restore(street, sc, "baari", Evening(street, sc, "baari").snapshot())
    assert [e["type"] for e in ev.events] == ["power_restored"]
    ev.run(max_steps=1)
    later = Evening.restore(street, sc, "baari", ev.snapshot())
    assert later.events == []


def test_frame_has_want_and_queue_positions():
    sc = Scenario()
    street = generate_street(sc)
    ev = Evening(street, sc, "baari")
    ev.run(max_steps=3)
    homes = ev.frame()["homes"]
    assert all(isinstance(h["want"], bool) for h in homes)
    queued = sorted(h["queuePos"] for h in homes if h["queuePos"] is not None)
    assert queued == list(range(1, len(queued) + 1))
    for h in homes:
        if h["queuePos"] is not None:
            assert h["want"] and not h["granted"]
    plain = Evening(street, sc, "uncontrolled")
    plain.run(max_steps=3)
    assert all(h["granted"] is None and h["queuePos"] is None for h in plain.frame()["homes"])


def test_grant_events_carry_the_numbers_behind_the_reason():
    sc = Scenario()
    ev = Evening(generate_street(sc), sc, "baari")
    ev.run(max_steps=2)
    grants = [e for e in ev.events if e["type"] == "grant"]
    assert grants and all({"tInC", "deficitC", "waitedMin"} <= set(e) for e in grants)


def test_frames_carry_modelled_voltage():
    sc = Scenario()
    street = generate_street(sc)
    ev = Evening(street, sc, "uncontrolled")
    first = ev.frame()
    assert first["voltageV"] == first["ratedV"] and first["voltageSource"] == "modelled"
    ev.run(max_steps=6)
    loaded = ev.frame()
    assert loaded["voltageV"] < first["voltageV"]
    assert all(h["voltV"] < loaded["voltageV"] for h in loaded["homes"] if h["heaterOn"])
    # Baari keeps the transformer lighter, so voltage stays higher than with no control.
    other = Evening(street, sc, "baari")
    other.run(max_steps=6)
    assert other.frame()["voltageV"] > loaded["voltageV"]
    # Same seed, same voltage: the service-line resistances are deterministic.
    again = Evening(street, sc, "uncontrolled")
    again.run(max_steps=6)
    assert again.frame()["homes"] == loaded["homes"]


def test_from_api_rejects_bad_numbers():
    import pytest
    from sim.feeder import Scenario

    for bad in ({"tempC": float("nan")}, {"tempC": "inf"}, {"seed": -1}, {"seed": 2**40},
                {"seed": 1.5}, {"homes": True}, {"heaterMix": 5}, {"heaterMix": [1, 2]},
                {"ratedKva": None}):
        with pytest.raises(ValueError):
            Scenario.from_api(bad)
    assert Scenario.from_api({"seed": "9", "tempC": -5}).seed == 9


def test_dark_home_minutes_count_every_home_from_the_trip_to_the_end():
    from sim.engine import simulate
    from sim.feeder import Scenario, generate_street

    sc = Scenario().clamped()
    st = generate_street(sc)
    m = simulate(st, sc, "uncontrolled").metrics
    assert m["trips"] == 1
    # dark from the trip (the end of the 2-min overload) to the horizon, every home
    assert m["firstTripMin"] >= 2.0 - 1e-9
    expected = st.n * (sc.horizon_min - m["firstTripMin"])
    assert abs(m["darkHomeMin"] - expected) <= 1e-6 * expected
    baari = simulate(st, sc, "baari").metrics
    assert baari["trips"] == 0 and baari["darkHomeMin"] == 0.0


def test_dark_minutes_stop_when_the_transformer_recloses():
    from dataclasses import replace

    from sim.engine import simulate
    from sim.feeder import Scenario, generate_street

    sc = replace(Scenario().clamped(), reclose_after_min=15.0)
    st = generate_street(sc)
    r = simulate(st, sc, "uncontrolled")
    dt = sc.dt_s / 60.0
    trips = [e["tMin"] for e in r.events if e["type"] == "trip"]
    assert len(trips) == r.metrics["trips"] >= 2
    # each trip is dark for 15 min, or until the evening ends
    expected = sum(st.n * min(15.0, sc.horizon_min - t) for t in trips)
    assert abs(r.metrics["darkHomeMin"] - expected) <= len(trips) * st.n * dt


def test_heat_delivered_and_never_heated_are_consistent():
    from sim.engine import Evening
    from sim.feeder import Scenario, generate_street

    sc = Scenario(adoption_pct=30).clamped()
    st = generate_street(sc)
    for policy in ("uncontrolled", "baari"):
        ev, kwh = Evening(st, sc, policy), 0.0
        while not ev.done:
            ev.step()
            kwh += float(st.heater_kw[ev.heater_on].sum()) * ev.dt_min / 60.0
        m = ev.metrics()
        assert abs(m["heatDeliveredKwh"] - kwh) < 0.1
        assert 0 <= m["homesNeverHeated"] <= m["homesNeverWarm"] <= st.n


def test_new_metrics_survive_live_snapshots():
    import json

    from sim.engine import Evening, simulate
    from sim.feeder import Scenario, generate_street

    sc = Scenario().clamped()
    st = generate_street(sc)
    ev = Evening(st, sc, "uncontrolled")
    while not ev.done:
        ev.run(max_steps=37)
        ev = Evening.restore(st, sc, "uncontrolled", json.loads(json.dumps(ev.snapshot())))
    assert ev.metrics() == simulate(st, sc, "uncontrolled").metrics


def test_trip_waits_the_full_overload_window_and_reclose_trips_again():
    """The rule is over 150% for 2 min: the trip is stamped at the end of that window. With a reclose
    time, cold homes switch straight back on and trip it again (what a lineman sees)."""
    from dataclasses import replace

    sc = replace(Scenario(homes=12, rated_kva=15.0).clamped(), reclose_after_min=20.0)
    res = simulate(generate_street(sc), sc, "uncontrolled")
    trips = [e for e in res.events if e["type"] == "trip"]
    recloses = [e for e in res.events if e["type"] == "power_restored" and e["tMin"] > 0]
    assert res.metrics["firstTripMin"] >= 2.0 - 1e-9
    assert len(trips) >= 2 and len(recloses) >= 1
    assert recloses[0]["tMin"] == pytest.approx(trips[0]["tMin"] + 20.0, abs=sc.dt_s / 60.0 + 1e-9)


def test_first_frame_wants_match_the_cold_rooms():
    """After a 3 h cut every room is below its comfort band, so every home wants heat at restoration."""
    sc = Scenario(homes=12, rated_kva=15.0).clamped()
    st = generate_street(sc)
    r = Evening(st, sc, "baari")
    cold = r.t_in < st.comfort_lo
    assert r.wants[cold].all()


def test_reclose_after_min_round_trips_through_the_api():
    sc = Scenario.from_api({"recloseAfterMin": 20})
    assert sc.reclose_after_min == 20.0
    assert sc.to_api()["recloseAfterMin"] == 20.0
    assert Scenario.from_api({}).reclose_after_min is None
    with pytest.raises(ValueError):
        Scenario.from_api({"recloseAfterMin": "nan"})


def test_stagger_waits_again_after_a_reclose():
    """A staggering plug restarts its delay whenever the supply comes back, so after a reclose the
    heaters do not all return in the same second."""
    from dataclasses import replace

    sc = replace(Scenario(homes=12, rated_kva=15.0).clamped(), reclose_after_min=20.0)
    res = simulate(generate_street(sc), sc, "stagger")
    recloses = [e["tMin"] for e in res.events if e["type"] == "power_restored" and e["tMin"] > 0]
    assert recloses
    tr = res.trace
    # the minute after the first reclose: not every wanting heater is back on yet
    m = int(recloses[0]) + 1
    assert tr["heatersOn"][m - 1] < 12


def test_stagger_state_survives_a_snapshot():
    from dataclasses import replace

    sc = replace(Scenario(homes=12, rated_kva=15.0).clamped(), reclose_after_min=20.0)
    st = generate_street(sc)
    whole = simulate(st, sc, "stagger").metrics
    ev = Evening(st, sc, "stagger")
    while not ev.done:
        ev.run(max_steps=37)
        ev = Evening.restore(st, sc, "stagger", ev.snapshot())
    assert ev.metrics() == whole
