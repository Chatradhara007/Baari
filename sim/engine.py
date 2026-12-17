"""Runs one simulated evening for a policy, and all four policies on the identical evening."""
from __future__ import annotations

import time
from dataclasses import dataclass

import numpy as np

from . import home, transformer as tx
from .feeder import Scenario, Street, generate_street
from .policies import POLICY_NAMES, Observation, make_policy

CONTROL_INTERVAL_S = 60.0


@dataclass
class RunResult:
    policy: str
    trace: dict
    metrics: dict
    events: list[dict]

    def to_api(self, include_events: bool = False) -> dict:
        out = {"trace": self.trace, "metrics": self.metrics}
        if include_events:
            out["events"] = self.events
        return out


def simulate(street: Street, sc: Scenario, policy_name: str) -> RunResult:
    """Simulate `horizon_min` minutes after restoration under one policy."""
    policy = make_policy(policy_name, street, sc)
    dt_min = sc.dt_s / 60.0
    steps = street.base_kw_noise.shape[0]
    per_minute = max(1, int(round(60.0 / sc.dt_s)))
    control_every = max(1, int(round(CONTROL_INTERVAL_S / sc.dt_s)))
    trip_steps = int(round(tx.TRIP_OVERLOAD_MIN / dt_min))
    rated_kva = sc.rated_kva
    t_out = sc.temp_c

    # State at restoration: homes and oil cooled through the cut.
    x = home.step(street.x_at_cut, home.discretise(street.thermal, sc.cut_hours), np.zeros(street.n), t_out)
    t_in = x[:, 0]
    wants = street.wants_at_cut.copy()
    xf = tx.steady_state(sc.pre_cut_load_pct / 100.0, t_out)
    xf = tx.de_energised(xf, t_out, sc.cut_hours * 60.0)
    disc = home.discretise(street.thermal, sc.dt_s / 3600.0)
    free = ~street.controlled | street.ignorer
    base_kw = np.clip(street.base_kw_mean[None, :] + street.base_kw_noise, 0.05, None)

    power_on = True
    dark_until = np.inf
    over150_run = 0
    allowed = np.ones(street.n, dtype=bool)
    heater_on = np.zeros(street.n, dtype=bool)
    load_kw = 0.0
    events: list[dict] = [{"type": "power_restored", "tMin": 0.0, "reason": f"after {sc.cut_hours:g} h cut"}]

    n_min = steps // per_minute
    tr_load = np.zeros(n_min)
    tr_hs = np.zeros(n_min)
    tr_oil = np.zeros(n_min)
    tr_mean = np.zeros(n_min)
    tr_min = np.zeros(n_min)
    tr_on = np.zeros(n_min, dtype=int)
    tr_power = np.zeros(n_min, dtype=bool)

    trips = 0
    first_trip = None
    peak_pct = 0.0
    peak_hs = -1e9
    over100 = over150 = 0.0
    lol = 0.0
    deg_min = np.zeros(street.n)
    warm_seen = t_in >= street.comfort_lo
    last_warm = 0.0 if warm_seen.all() else None
    first_heat = np.full(street.n, np.nan)
    min_indoor = float(t_in.min())

    for k in range(steps):
        t_min = k * dt_min
        if not power_on and t_min >= dark_until:
            power_on = True
            events.append({"type": "power_restored", "tMin": t_min, "reason": "reclosed after trip"})

        if power_on:
            wants = home.update_wants(wants, t_in, street.comfort_lo, street.comfort_hi)
        if k % control_every == 0:
            obs = Observation(t_min, t_in, wants, heater_on, load_kw, xf.hot_spot_c(), power_on)
            dec = policy.decide(obs)
            allowed = dec.allowed
            for e in dec.events:
                e["tMin"] = t_min
                events.append(e)

        if power_on:
            heater_on = wants & (allowed | free)
            load_kw = float(street.heater_kw[heater_on].sum() + base_kw[k].sum())
        else:
            heater_on = np.zeros(street.n, dtype=bool)
            load_kw = 0.0
        load_pct = tx.kw_to_kva(load_kw) / rated_kva * 100.0

        xf = tx.step(xf, load_pct / 100.0, t_out, dt_min)
        hs = xf.hot_spot_c()
        lol += tx.relative_ageing(hs) * dt_min
        peak_pct = max(peak_pct, load_pct)
        peak_hs = max(peak_hs, hs)
        if load_pct > 100.0:
            over100 += dt_min
        if load_pct > tx.TRIP_OVERLOAD_PCT:
            over150 += dt_min
            over150_run += 1
        else:
            over150_run = 0
        if power_on and (over150_run >= trip_steps or hs > tx.TRIP_HOT_SPOT_C):
            power_on = False
            trips += 1
            over150_run = 0
            first_trip = t_min if first_trip is None else first_trip
            dark_until = t_min + sc.reclose_after_min if sc.reclose_after_min is not None else np.inf
            reason = f"hot-spot {hs:.0f} C" if hs > tx.TRIP_HOT_SPOT_C else f"load {load_pct:.0f}% for {tx.TRIP_OVERLOAD_MIN:g} min"
            events.append({"type": "trip", "tMin": t_min, "reason": reason, "loadPct": round(load_pct, 1)})

        p = np.where(heater_on, street.heater_kw, 0.0)
        new_first = heater_on & np.isnan(first_heat)
        first_heat[new_first] = t_min
        x = home.step(x, disc, p, t_out)
        t_in = x[:, 0]
        deg_min += np.clip(street.comfort_lo - t_in, 0.0, None) * dt_min
        min_indoor = min(min_indoor, float(t_in.min()))
        warm_seen |= t_in >= street.comfort_lo
        if last_warm is None and warm_seen.all():
            last_warm = t_min + dt_min

        if (k + 1) % per_minute == 0:
            m = (k + 1) // per_minute - 1
            tr_load[m] = load_pct
            tr_hs[m] = hs
            tr_oil[m] = xf.top_oil_c
            tr_mean[m] = t_in.mean()
            tr_min[m] = t_in.min()
            tr_on[m] = int(heater_on.sum())
            tr_power[m] = power_on

    horizon = steps * dt_min
    waits = np.where(np.isnan(first_heat), horizon, first_heat)
    needed_heat = ~np.isnan(first_heat) | ~warm_seen
    metrics = {
        "peakPct": round(peak_pct, 1),
        "overloadMin100": round(over100, 2),
        "overloadMin150": round(over150, 2),
        "trips": trips,
        "firstTripMin": None if first_trip is None else round(first_trip, 2),
        "peakHotSpotC": round(peak_hs, 1),
        "lossOfLifeMin": round(lol, 2),
        "minIndoorC": round(min_indoor, 2),
        "degreeMinBelowComfort": round(float(deg_min.sum()), 1),
        "worstHomeDegreeMin": round(float(deg_min.max()), 1),
        "lastHomeWarmMin": None if last_warm is None else round(last_warm, 2),
        "maxWaitMin": round(float(waits[needed_heat].max()) if needed_heat.any() else 0.0, 2),
        "homesNeverWarm": int((~warm_seen).sum()),
    }
    trace = {
        "tMin": list(range(1, n_min + 1)),
        "loadPct": _r(tr_load),
        "hotSpotC": _r(tr_hs),
        "topOilC": _r(tr_oil),
        "meanIndoorC": _r(tr_mean),
        "minIndoorC": _r(tr_min),
        "heatersOn": tr_on.tolist(),
        "powerOn": tr_power.tolist(),
    }
    return RunResult(policy_name, trace, metrics, events)


def _r(a: np.ndarray) -> list[float]:
    return np.round(a, 2).tolist()


def run_evening(sc: Scenario, policies: tuple[str, ...] = POLICY_NAMES) -> dict:
    """Run every policy on the identical simulated evening. Returns the /whatif response body."""
    started = time.perf_counter()
    sc = sc.clamped()
    street = generate_street(sc)
    results = {name: simulate(street, sc, name).to_api() for name in policies}
    return {
        "source": "sim",
        "scenario": sc.to_api(),
        "elapsedMs": round((time.perf_counter() - started) * 1000.0, 1),
        "policies": results,
    }
