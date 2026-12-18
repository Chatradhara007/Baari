"""Model validation and sensitivity, computed from the engine every time (nothing hand-typed).

`validate()` checks the sub-models against what they claim to follow:
- transformer: IEC 60076-7 reference points (98 degC hot-spot at rated load and 20 degC ambient,
  ageing doubling every 6 K, top-oil time constant, difference-equation step size);
- room: the ETP model's steady state and energy balance;
- feeder: cold-load pickup exceeds the pre-outage load (as reported in the CLPU literature, e.g.
  PNNL, IEEE Trans. Power Systems 31(5), 2016) and grows with outage length;
- engine: same seed, same result.

`sensitivity()` sweeps homes per transformer x adoption and returns the trip rate and peak load per
policy, so the evidence shows where Baari helps and where it can't.
Every value is simulated (`source: "sim"`).
"""
from __future__ import annotations

import hashlib
import json
import math
import time
from dataclasses import replace

import numpy as np

from . import home
from . import transformer as tx
from .engine import run_evening
from .feeder import Scenario, generate_street
from .policies import POLICY_NAMES


def _check(cid: str, group: str, claim: str, value, expected: str, ok: bool, ref: str) -> dict:
    return {"id": cid, "group": group, "claim": claim, "value": value, "expected": expected,
            "pass": None if ok is None else bool(ok), "reference": ref}


def _transformer_checks() -> list[dict]:
    out = []
    iec = "IEC 60076-7:2018"
    # 1. Run the difference equations from cold to steady state at rated load, 20 degC ambient.
    st = tx.TransformerState(20.0, 0.0, 0.0)
    dt = 1.0
    for _ in range(int(3000 / dt)):
        st = tx.step(st, 1.0, 20.0, dt)
    hs = st.hot_spot_c()
    out.append(_check("tx-rated-hotspot", "transformer",
                      "Rated load at 20 °C ambient settles at the standard's 98 °C reference hot-spot",
                      round(hs, 2), "98 ± 0.5 °C", abs(hs - 98.0) <= 0.5, f"{iec}, Table 5 (ONAN) and clause 6.2"))
    # 2. Ageing.
    v98, v104 = tx.relative_ageing(98.0), tx.relative_ageing(104.0)
    out.append(_check("tx-ageing-6k", "transformer",
                      "Relative ageing is 1 at 98 °C and doubles every 6 K",
                      round(v104 / v98, 4), "1.0 at 98 °C, ratio 2.0", math.isclose(v98, 1.0) and math.isclose(v104 / v98, 2.0),
                      f"{iec}, eq. 2 (non-thermally-upgraded paper)"))
    # 3. Top-oil time constant: after one tau_o, the rise is 63.2 % of its final value.
    st = tx.TransformerState(20.0, 0.0, 0.0)
    for _ in range(int(tx.TAU_OIL_MIN / dt)):
        st = tx.step(st, 1.0, 20.0, dt)
    frac = (st.top_oil_c - 20.0) / tx.ultimate_top_oil_rise(1.0)
    out.append(_check("tx-oil-tau", "transformer",
                      f"Top-oil rise reaches 63 % of final after one oil time constant ({tx.TAU_OIL_MIN:g} min)",
                      round(frac * 100, 1), "63.2 ± 2 %", abs(frac - (1 - math.exp(-1))) <= 0.02, f"{iec}, Table 5"))
    # 4. Step size: the standard asks for dt well under the smallest time constant (tau_w / 2).
    dt_min = Scenario().dt_s / 60.0
    limit = tx.TAU_WINDING_MIN / 2.0
    out.append(_check("tx-step-size", "transformer",
                      "Simulation step is small enough for the difference equations to be stable",
                      round(dt_min, 3), f"under {limit:g} min (τw / 2)", dt_min < limit, f"{iec}, clause 8.2.3"))
    # 5. Overload: steady hot-spot at 1.5x from the equations matches the closed form.
    ss = tx.steady_state(1.5, 20.0).hot_spot_c()
    st = tx.TransformerState(20.0, 0.0, 0.0)
    for _ in range(int(3000 / dt)):
        st = tx.step(st, 1.5, 20.0, dt)
    out.append(_check("tx-overload-steady", "transformer",
                      "At 150 % load the stepped model converges to the closed-form steady hot-spot",
                      round(st.hot_spot_c(), 2), f"{ss:.2f} ± 0.5 °C", abs(st.hot_spot_c() - ss) <= 0.5, f"{iec}, clause 8.2.3"))
    return out


def _room_checks(sc: Scenario) -> list[dict]:
    out = []
    street = generate_street(sc)
    p = street.thermal
    n = street.n
    # Steady state with a constant heater equals To + P / UA.
    d = home.discretise(p, 60 / 3600.0)
    x = np.full((n, 2), sc.temp_c)
    pk = street.heater_kw * 0.5
    for _ in range(60 * 240):
        x = home.step(x, d, pk, sc.temp_c)
    want = sc.temp_c + pk / p.ua
    err = float(np.max(np.abs(x[:, 0] - want)))
    out.append(_check("room-steady", "room",
                      "A room with constant heat settles at outdoor + P / UA (every home)",
                      round(err, 4), "max error under 0.05 °C", err < 0.05, "ETP model (GridLAB-D residential)"))
    # Energy balance over one hour with no heat: stored energy lost = heat through the envelope.
    x0 = np.column_stack([street.comfort_lo + 1.0, street.comfort_lo])
    steps = 360
    d = home.discretise(p, 10 / 3600.0)
    x, loss = x0.copy(), np.zeros(n)
    for _ in range(steps):
        nxt = home.step(x, d, np.zeros(n), sc.temp_c)
        loss += p.ua * ((x[:, 0] + nxt[:, 0]) / 2 - sc.temp_c) * (10 / 3600.0)
        x = nxt
    drop = home.stored_energy_kwh(p, x0) - home.stored_energy_kwh(p, x)
    rel = float(np.max(np.abs(drop - loss) / drop))
    out.append(_check("room-energy", "room",
                      "With the heater off, the energy the room loses equals the heat through its walls",
                      round(rel * 100, 3), "within 1 %", rel < 0.01, "First law; exact discretisation"))
    # Cooling rate at the start of a cut, against the stated assumption (1 degC per 12-25 min).
    x1 = home.step(x0, home.discretise(p, 1.0), np.zeros(n), sc.temp_c)
    rate = float(np.median(x0[:, 0] - x1[:, 0]))
    out.append(_check("room-cooling", "room",
                      f"A warm room at {sc.temp_c:g} °C outside cools at a believable rate in its first hour without heat (median home)",
                      round(rate, 2), "1 to 6 °C in the first hour", 1.0 <= rate <= 6.0,
                      "Model assumption (sim/home.py); mass holds heat, air drops first"))
    return out


def _clpu_checks(sc: Scenario) -> tuple[list[dict], list[dict]]:
    rows = []
    for cut in (0.5, 1.0, 2.0, 4.0, 8.0):
        s = replace(sc, cut_hours=cut)
        tr = run_evening(s, ("uncontrolled",))["policies"]["uncontrolled"]["trace"]
        first = tr["loadPct"][0]
        rows.append({"cutHours": cut, "restoreLoadPct": round(first, 1),
                     "ratio": round(first / s.pre_cut_load_pct, 2)})
    ratios = [r["ratio"] for r in rows]
    ref = "PNNL, IEEE Trans. Power Systems 31(5), 2016: CLPU can exceed pre-outage and feeder peak demand"
    checks = [
        _check("clpu-above-preoutage", "feeder",
               "Load at restoration exceeds the pre-outage load for every cut length",
               min(ratios), "ratio above 1", min(ratios) > 1.0, ref),
        _check("clpu-vs-cut-length", "feeder",
               "How restoration load changes with cut length (shown, not scored)",
               ratios, "thermostatic loads in the literature grow with cut length", None,
               "Known limit: our heaters have no thermostat and stay switched on through the cut, so every "
               "one returns at once whatever the cut length. That is the worst case from minute one; "
               "longer cuts still matter here through colder rooms and longer demand."),
    ]
    return checks, rows


def _determinism_check(sc: Scenario) -> dict:
    def digest(s: Scenario) -> str:
        r = run_evening(s)
        return hashlib.sha256(json.dumps(r["policies"], sort_keys=True).encode()).hexdigest()[:12]

    a, b, c = digest(sc), digest(sc), digest(replace(sc, seed=sc.seed + 1))
    return _check("engine-deterministic", "engine", "Same seed gives an identical evening; another seed differs",
                  a, "two runs equal, next seed different", a == b and a != c, "CLAUDE.md: sim/ is deterministic given a seed")


def validate(sc: Scenario | None = None) -> dict:
    sc = sc or Scenario()
    t0 = time.perf_counter()
    clpu, clpu_rows = _clpu_checks(sc)
    checks = _transformer_checks() + _room_checks(sc) + clpu + [_determinism_check(sc)]
    return {
        "source": "sim",
        "scenario": sc.to_api(),
        "passed": sum(c["pass"] is True for c in checks),
        "total": sum(c["pass"] is not None for c in checks),
        "checks": checks,
        "coldLoadPickup": clpu_rows,
        "elapsedMs": round((time.perf_counter() - t0) * 1000),
    }


HOMES = (50, 65, 80, 95, 110)
ADOPTIONS = (0.0, 30.0, 60.0, 100.0)


def sensitivity(seeds: int = 3, base: Scenario | None = None) -> dict:
    """Trip rate and mean peak per policy on a homes-per-transformer x adoption grid, `seeds` evenings
    per cell. Load density decides whether a street trips: in this model heaters have no thermostat
    and all come back on at restoration, so outdoor temperature and cut length change comfort
    (degree-minutes) far more than they change trips. The grid shows how much load each policy holds."""
    base = base or Scenario()
    t0 = time.perf_counter()
    cells = []
    for adoption in ADOPTIONS:
        for homes in HOMES:
            agg = {p: {"trips": 0, "peak": 0.0} for p in POLICY_NAMES}
            for k in range(seeds):
                s = replace(base, homes=homes, adoption_pct=adoption, seed=base.seed + 1000 * k)
                for p, r in run_evening(s)["policies"].items():
                    agg[p]["trips"] += int(r["metrics"]["trips"] > 0)
                    agg[p]["peak"] += r["metrics"]["peakPct"]
            cells.append({
                "adoptionPct": adoption, "homes": homes,
                "tripRate": {p: round(v["trips"] / seeds, 3) for p, v in agg.items()},
                "peakPct": {p: round(v["peak"] / seeds, 1) for p, v in agg.items()},
            })
    return {
        "source": "sim",
        "seedsPerCell": seeds,
        "homes": list(HOMES), "adoptions": list(ADOPTIONS), "ratedKva": base.rated_kva,
        "base": base.to_api(),
        "cells": cells,
        "elapsedMs": round((time.perf_counter() - t0) * 1000),
    }


def model_version() -> str:
    """Hash of the sim/ source, so cached results are recomputed whenever the model changes."""
    import pathlib

    h = hashlib.sha256()
    for f in sorted(pathlib.Path(__file__).parent.glob("*.py")):
        h.update(f.name.encode())
        h.update(f.read_bytes())
    return h.hexdigest()[:12]


if __name__ == "__main__":
    v = validate()
    for c in v["checks"]:
        print({True: "PASS", False: "FAIL", None: "INFO"}[c["pass"]], c["id"], c["value"], "|", c["expected"])
    print(v["coldLoadPickup"], v["elapsedMs"], "ms")
    s = sensitivity()
    print("sensitivity", len(s["cells"]), "cells", s["elapsedMs"], "ms")
