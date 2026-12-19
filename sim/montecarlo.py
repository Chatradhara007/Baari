"""Monte Carlo evidence study: many random winter evenings, all four policies on each.

`draw_scenario(seed)` turns a seed into one evening's inputs; `run_seed(seed)` runs every policy
on that identical evening and keeps only the metrics; `aggregate(records)` summarises a study as
mean / p05 / p95 per policy and metric. Everything here is simulated and deterministic per seed.

The input ranges below are modelling assumptions about Kashmir winter evenings, not results.
"""
from __future__ import annotations

import numpy as np

from .engine import run_evening
from .feeder import Scenario
from .policies import POLICY_NAMES

# Inputs drawn per evening. Ranges are assumptions; change them here, nowhere else.
TEMP_C_RANGE = (-12.0, 2.0)          # evening air temperature in the valley
CUT_HOURS_RANGE = (2.0, 8.0)         # length of the cut before restoration
ADOPTION_LEVELS = (0.0, 30.0, 60.0, 100.0)
IGNORE_PCT_RANGE = (0.0, 30.0)       # share of adopters who ignore their turn
HEATER_MIX_ALPHA = (3.0, 5.0, 2.0)   # Dirichlet weights for 1.0 / 1.5 / 2.0 kW heaters

# Keeps the scenario stream independent of the street generator, which also uses `seed`.
_STREAM = 0x6D63  # "mc"

METRIC_NAMES = (
    "peakPct", "overloadMin100", "overloadMin150", "trips", "firstTripMin",
    "peakHotSpotC", "lossOfLifeMin",
    "minIndoorC", "degreeMinBelowComfort", "worstHomeDegreeMin",
    "lastHomeWarmMin", "maxWaitMin", "homesNeverWarm", "darkHomeMin", "heatDeliveredKwh", "homesNeverHeated",
)


def draw_scenario(seed: int) -> Scenario:
    """The evening for one seed: same seed, same scenario, on every machine."""
    rng = np.random.default_rng([_STREAM, int(seed)])
    temp_c = rng.uniform(*TEMP_C_RANGE)
    cut_hours = rng.uniform(*CUT_HOURS_RANGE)
    mix = rng.dirichlet(HEATER_MIX_ALPHA)
    adoption = ADOPTION_LEVELS[int(rng.integers(len(ADOPTION_LEVELS)))]
    ignore = rng.uniform(*IGNORE_PCT_RANGE)
    return Scenario(
        temp_c=round(float(temp_c), 2),
        cut_hours=round(float(cut_hours), 2),
        adoption_pct=float(adoption),
        ignore_pct=round(float(ignore), 2),
        heater_mix=(float(mix[0]), float(mix[1]), float(mix[2])),
        seed=int(seed),
    ).clamped()


def run_seed(seed: int, policies: tuple[str, ...] = POLICY_NAMES) -> dict:
    """All policies on the evening for `seed`. Metrics only, no traces (one small JSON per seed)."""
    res = run_evening(draw_scenario(seed), policies)
    return {
        "source": "sim",
        "seed": int(seed),
        "scenario": res["scenario"],
        "elapsedMs": res["elapsedMs"],
        "metrics": {name: r["metrics"] for name, r in res["policies"].items()},
    }


def summarise(values: list[float | None]) -> dict:
    """mean / p05 / p95 over the non-null values; all None when nothing happened in any seed.

    Nullable metrics (`firstTripMin`, `lastHomeWarmMin`) are summarised over the seeds where the
    event happened; how often it happened is visible in `trips` and `homesNeverWarm`.
    """
    xs = np.array([v for v in values if v is not None], dtype=float)
    if xs.size == 0:
        return {"mean": None, "p05": None, "p95": None}
    p05, p95 = np.percentile(xs, [5.0, 95.0])
    return {"mean": round(float(xs.mean()), 3), "p05": round(float(p05), 3), "p95": round(float(p95), 3)}


def aggregate(records: list[dict]) -> dict:
    """{policy: {metric: {mean, p05, p95}}} over the `run_seed` records of one study."""
    if not records:
        raise ValueError("no seed records to aggregate")
    policies = list(records[0]["metrics"])
    return {
        p: {m: summarise([r["metrics"][p].get(m) for r in records]) for m in METRIC_NAMES}
        for p in policies
    }


def aggregate_by_adoption(records: list[dict]) -> dict:
    """{"100": {policy: {metric: {mean, p05, p95}}, "n": seeds}, "60": ...}.

    At 0% adoption Baari is the same as uncontrolled, so blending adoption levels hides its
    effect; the evidence page leads with the 100% row and shows how results fall with adoption.
    """
    out = {}
    for level in ADOPTION_LEVELS:
        group = [r for r in records if float(r["scenario"]["adoptionPct"]) == level]
        if group:
            out[f"{level:g}"] = {"n": len(group), "table": aggregate(group)}
    return out
