"""The hardware design's protocol in the simulator: registered P0 devices, the pole-unit heartbeat and the
plugs' AIMD fallback on their own voltage, the shared-cable voltage model and the fairness index."""
import json

import numpy as np
import pytest

from sim import transformer as tx
from sim.engine import Evening, jain, run_evening, simulate
from sim.feeder import P0_KW, Scenario, generate_street, line_params, priority_mask
from sim.policies import ALL_POLICIES, POLICY_NAMES


def run(policy: str, **kw):
    sc = Scenario(**kw).clamped()
    return simulate(generate_street(sc), sc, policy)


# ---- voltage along the shared cable ----

def test_far_end_sags_more_and_sag_grows_with_load():
    pos = np.array([0.0, 0.5, 1.0])
    kw = np.zeros(3)
    ohm = np.zeros(3)
    v1 = tx.home_voltages(100.0, 100.0, pos, kw, ohm)
    v15 = tx.home_voltages(150.0, 100.0, pos, kw, ohm)
    assert v1[0] > v1[1] > v1[2]
    assert np.all(v15 < v1)
    # The far end loses DISTRIBUTOR_DROP_PCT on top of the transformer's own regulation at rated load.
    far_extra = (tx.secondary_voltage(100.0, 100.0) - v1[2]) / tx.NOMINAL_V * 100.0
    assert far_extra == pytest.approx(tx.DISTRIBUTOR_DROP_PCT)


def test_line_params_do_not_change_the_street():
    sc = Scenario(seed=3).clamped()
    a = generate_street(sc)
    line_params(sc, sc.homes)
    b = generate_street(sc)
    assert np.array_equal(a.heater_kw, b.heater_kw)
    pos, ohm = line_params(sc, sc.homes)
    assert np.all(np.diff(pos) > 0) and np.all((ohm >= 0.05) & (ohm <= 0.25))


# ---- registered P0 devices ----

def test_priority_mask_spreads_homes_and_zero_means_none():
    assert priority_mask(80, 0) is None
    m = priority_mask(80, 4)
    assert m.sum() == 4
    assert priority_mask(5, 9).sum() == 5


def test_p0_homes_leave_the_rest_of_the_street_unchanged():
    a = generate_street(Scenario(seed=4).clamped())
    b = generate_street(Scenario(seed=4, priority_homes=3).clamped())
    assert np.array_equal(a.heater_kw, b.heater_kw) and np.array_equal(a.controlled, b.controlled)
    assert b.p0.sum() == 3 and a.p0 is None


def test_baari_starts_p0_devices_at_once_and_never_drops_them():
    m = run("baari", priority_homes=4).metrics
    assert m["p0Homes"] == 4
    assert m["p0StartMin"] == 0.0
    assert m["p0DarkMin"] == 0.0


def test_uncontrolled_trip_leaves_p0_devices_dark():
    m = run("uncontrolled", priority_homes=4).metrics
    assert m["p0StartMin"] == 0.0
    assert m["trips"] == 1
    assert m["p0DarkMin"] == pytest.approx(120.0 - m["firstTripMin"], abs=0.2)


def test_timer_plugs_delay_p0_devices():
    m = run("stagger", priority_homes=4).metrics
    assert m["p0StartMin"] > 0.0


def test_no_p0_homes_means_null_p0_metrics():
    m = run("baari").metrics
    assert m["p0Homes"] == 0 and m["p0StartMin"] is None and m["p0DarkMin"] is None


def test_p0_load_is_on_the_meter():
    sc = Scenario(seed=7, priority_homes=10, adoption_pct=0).clamped()
    street = generate_street(sc)
    with_p0 = Evening(street, sc, "uncontrolled")
    with_p0.step()
    sc0 = Scenario(seed=7, adoption_pct=0).clamped()
    without = Evening(generate_street(sc0), sc0, "uncontrolled")
    without.step()
    assert with_p0.load_kw - without.load_kw == pytest.approx(10 * P0_KW)


# ---- fallback and the heartbeat ----

def test_fallback_only_avoids_the_trip_on_the_default_street():
    m = run("baari_fallback").metrics
    assert m["trips"] == 0
    assert m["peakPct"] > 100.0  # honest: without the pole unit's meter it runs above rating


def test_fallback_plugs_back_off_on_their_own_voltage():
    res = run("baari_fallback")
    kinds = {e["type"] for e in res.events}
    assert {"try_on", "backoff"} <= kinds
    back = next(e for e in res.events if e["type"] == "backoff")
    assert back["sagPct"] >= 3.0 and back["voltV"] < tx.NOMINAL_V


def test_pole_offline_switches_baari_to_fallback_and_back():
    res = run("baari", pole_offline_at_min=10, pole_back_at_min=40)
    lost = [e for e in res.events if e["type"] == "heartbeat_lost"]
    back = [e for e in res.events if e["type"] == "heartbeat_back"]
    assert len(lost) == 1 and lost[0]["tMin"] == 10.0
    assert len(back) == 1 and back[0]["tMin"] == 40.0
    during = [e["type"] for e in res.events if 10.0 <= e["tMin"] < 40.0]
    assert "grant" not in during and "try_on" in during
    after = [e["type"] for e in res.events if e["tMin"] >= 40.0]
    assert "try_on" not in after


def test_same_evening_until_the_pole_unit_goes_silent():
    a = run("baari")
    b = run("baari", pole_offline_at_min=15)
    assert a.trace["loadPct"][:15] == b.trace["loadPct"][:15]
    assert a.trace["loadPct"] != b.trace["loadPct"]


def test_pole_offline_does_not_touch_the_other_policies():
    a = run_evening(Scenario(seed=2))
    b = run_evening(Scenario(seed=2, pole_offline_at_min=5))
    for p in ("uncontrolled", "stagger", "roundrobin"):
        assert a["policies"][p] == b["policies"][p]


@pytest.mark.parametrize("policy", ["baari", "baari_fallback"])
def test_fallback_is_deterministic_and_survives_snapshots(policy):
    sc = Scenario(seed=9, priority_homes=2, pole_offline_at_min=12).clamped()
    street = generate_street(sc)
    whole = simulate(street, sc, policy)
    assert simulate(generate_street(sc), sc, policy).metrics == whole.metrics
    ev = Evening(street, sc, policy)
    events = []
    while not ev.done:
        ev.run(max_steps=41)
        events += ev.events
        ev = Evening.restore(generate_street(sc), sc, policy, json.loads(json.dumps(ev.snapshot())))
    assert ev.metrics() == whole.metrics
    assert events == whole.events


# ---- fairness ----

def test_jain_index():
    assert jain(np.array([5.0, 5.0, 5.0])) == 1.0
    assert jain(np.array([0.0, 0.0])) == 1.0
    assert jain(np.array([10.0, 0.0, 0.0, 0.0])) == 0.25


def test_every_policy_reports_fairness_and_mean_wait():
    res = run_evening(Scenario(seed=1), ALL_POLICIES)
    for p in ALL_POLICIES:
        m = res["policies"][p]["metrics"]
        assert 0.0 < m["jainWait"] <= 1.0
        assert m["meanWaitMin"] >= 0.0


# ---- API ----

def test_new_fields_round_trip_and_clamp():
    sc = Scenario.from_api({"priorityHomes": 500, "poleOfflineAtMin": 20, "poleBackAtMin": 5})
    api = sc.to_api()
    assert api["priorityHomes"] == 80
    assert api["poleOfflineAtMin"] == 20.0 and api["poleBackAtMin"] == 20.0
    assert Scenario.from_api({"poleBackAtMin": 5}).pole_back_at_min is None
    with pytest.raises(ValueError):
        Scenario.from_api({"priorityHomes": 1.5})


def test_default_policies_unchanged_and_extra_policy_on_request():
    assert set(run_evening(Scenario())["policies"]) == set(POLICY_NAMES)
    res = run_evening(Scenario(), ("baari", "baari_fallback"), include_events=True, include_homes=True)
    hf = res["policies"]["baari"]["homeFrames"]
    assert len(hf["state"]) == 120 and all(len(row) == 80 for row in hf["state"])
    assert hf["queue"] is not None and res["policies"]["baari_fallback"]["homeFrames"]["queue"] is None
    assert "events" in res["policies"]["baari_fallback"]


def test_home_frames_mark_dark_streets_and_p0_devices():
    res = run_evening(Scenario(priority_homes=2), ("uncontrolled",), include_homes=True)
    hf = res["policies"]["uncontrolled"]["homeFrames"]
    assert set(hf["state"][-1]) == {"d"}
    p0 = hf["p0"][0]
    assert hf["state"][0][p0].isupper()
