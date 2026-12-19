import json

import pytest

from sim import montecarlo as mc
from sim.engine import run_evening
from sim.policies import POLICY_NAMES


def test_draw_scenario_is_deterministic_and_seed_dependent():
    assert mc.draw_scenario(42) == mc.draw_scenario(42)
    assert mc.draw_scenario(42) != mc.draw_scenario(43)


def test_draw_scenario_stays_inside_the_study_ranges():
    seen_adoption = set()
    for seed in range(1, 401):
        sc = mc.draw_scenario(seed)
        assert mc.TEMP_C_RANGE[0] <= sc.temp_c <= mc.TEMP_C_RANGE[1]
        assert 2.0 <= sc.cut_hours <= 8.0
        assert 0.0 <= sc.ignore_pct <= 30.0
        assert sc.adoption_pct in mc.ADOPTION_LEVELS
        assert sum(sc.heater_mix) == pytest.approx(1.0)
        assert all(w >= 0 for w in sc.heater_mix)
        assert sc.seed == seed
        seen_adoption.add(sc.adoption_pct)
    assert seen_adoption == set(mc.ADOPTION_LEVELS)


def test_run_seed_returns_metrics_only_for_all_four_policies():
    rec = mc.run_seed(3)
    assert rec["source"] == "sim"
    assert rec["seed"] == 3
    assert set(rec["metrics"]) == set(POLICY_NAMES)
    for m in rec["metrics"].values():
        assert set(m) == set(mc.METRIC_NAMES)
    assert "trace" not in json.dumps(rec)
    assert len(json.dumps(rec)) < 4000


def test_run_seed_matches_the_engine_on_the_same_evening():
    rec = mc.run_seed(11)
    direct = run_evening(mc.draw_scenario(11))
    assert rec["scenario"] == direct["scenario"]
    for p in POLICY_NAMES:
        assert rec["metrics"][p] == {m: direct["policies"][p]["metrics"][m] for m in mc.METRIC_NAMES}
    assert mc.run_seed(11)["metrics"] == rec["metrics"]


def test_summarise_percentiles_and_nulls():
    s = mc.summarise(list(range(101)))
    assert s == {"mean": 50.0, "p05": 5.0, "p95": 95.0}
    assert mc.summarise([None, 4.0, None]) == {"mean": 4.0, "p05": 4.0, "p95": 4.0}
    assert mc.summarise([None, None]) == {"mean": None, "p05": None, "p95": None}


def test_aggregate_shape_matches_the_evidence_contract():
    records = [mc.run_seed(s) for s in (1, 2, 3)]
    table = mc.aggregate(records)
    assert set(table) == set(POLICY_NAMES)
    for p in POLICY_NAMES:
        assert set(table[p]) == set(mc.METRIC_NAMES)
        peak = table[p]["peakPct"]
        assert set(peak) == {"mean", "p05", "p95"}
        vals = [r["metrics"][p]["peakPct"] for r in records]
        assert min(vals) <= peak["p05"] <= peak["mean"] <= peak["p95"] <= max(vals)
    json.dumps(table)  # plain JSON, no NumPy types
    with pytest.raises(ValueError):
        mc.aggregate([])


def test_aggregate_by_adoption_splits_seeds_and_full_adoption_never_trips():
    from sim.montecarlo import aggregate_by_adoption, run_seed

    recs = [run_seed(s) for s in range(1, 41)]
    groups = aggregate_by_adoption(recs)
    assert sum(g["n"] for g in groups.values()) == 40
    assert set(groups) <= {"0", "30", "60", "100"}
    if "0" in groups:  # no adopters: Baari is today's behaviour
        assert groups["0"]["table"]["baari"] == groups["0"]["table"]["uncontrolled"]
    if "100" in groups:
        assert groups["100"]["table"]["baari"]["trips"]["mean"] < groups["100"]["table"]["uncontrolled"]["trips"]["mean"]


def test_headline_numbers_all_come_from_its_fields():
    import re

    from sim.montecarlo import draw_scenario, headline, run_seed

    seeds = [n for n in range(1, 80) if draw_scenario(n).adoption_pct == 30.0][:5]
    others = [n for n in range(1, 40) if draw_scenario(n).adoption_pct != 30.0][:3]
    h = headline([run_seed(n) for n in seeds + others])
    assert h["evenings"] == len(seeds)
    fields = {float(v) for k, d in h.items() if isinstance(d, dict) for v in d.values()}
    fields |= {float(h["evenings"]), float(h["adoptionPct"]), float(h["tripHotSpotC"])}
    for text in (h["line"], h["caveat"]):
        assert {float(x) for x in re.findall(r"\d+(?:\.\d+)?", text)} <= fields, text
    assert headline([run_seed(n) for n in others]) is None
