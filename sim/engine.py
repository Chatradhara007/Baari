"""Runs one simulated evening for a policy, and all four policies on the identical evening.

`Evening` is the single implementation of the evening. The batch path (`simulate`, used by
/whatif and the Monte Carlo study) runs it to the end in one go; the live path steps it a few
ticks at a time and saves/restores it between Lambda invocations with `snapshot()`/`restore()`.
The street itself is never stored: it is regenerated from the scenario seed.
"""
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


class Evening:
    """One policy on one simulated street, from the moment power is restored."""

    def __init__(self, street: Street, sc: Scenario, policy_name: str) -> None:
        self.street = street
        self.sc = sc
        self.policy_name = policy_name
        self.policy = make_policy(policy_name, street, sc)
        self.dt_min = sc.dt_s / 60.0
        self.steps = street.base_kw_noise.shape[0]
        self.per_minute = max(1, int(round(60.0 / sc.dt_s)))
        self.control_every = max(1, int(round(CONTROL_INTERVAL_S / sc.dt_s)))
        self.trip_steps = int(round(tx.TRIP_OVERLOAD_MIN / self.dt_min))
        self.disc = home.discretise(street.thermal, sc.dt_s / 3600.0)
        self.free = ~street.controlled | street.ignorer
        self.base_kw = np.clip(street.base_kw_mean[None, :] + street.base_kw_noise, 0.05, None)
        n = street.n
        # Per-home service-line resistance for the voltage model: deterministic per seed, independent stream.
        self.service_ohm = np.random.default_rng([0x766F, int(sc.seed)]).uniform(*tx.SERVICE_OHM_RANGE, size=n)

        # State at restoration: homes and oil cooled through the cut.
        self.k = 0
        self.x = home.step(street.x_at_cut, home.discretise(street.thermal, sc.cut_hours), np.zeros(n), sc.temp_c)
        # Thermostats see the room as it is after the cut (a home that was between cycles when the cut began
        # is cold now), so the first frame already says who wants heat.
        self.wants = home.update_wants(street.wants_at_cut, self.t_in, street.comfort_lo, street.comfort_hi)
        xf = tx.de_energised(tx.steady_state(sc.pre_cut_load_pct / 100.0, sc.temp_c), sc.temp_c, sc.cut_hours * 60.0)
        self.xf = xf
        self.power_on = True
        self.dark_until = float("inf")
        self.over150_run = 0
        self.allowed = np.ones(n, dtype=bool)
        self.heater_on = np.zeros(n, dtype=bool)
        self.load_kw = 0.0
        self.load_pct = 0.0
        self.events: list[dict] = [{"type": "power_restored", "tMin": 0.0, "reason": f"after {sc.cut_hours:g} h cut"}]

        # Metric accumulators.
        self.trips = 0
        self.first_trip: float | None = None
        self.peak_pct = 0.0
        self.peak_hs = -1e9
        self.over100 = 0.0
        self.over150 = 0.0
        self.lol = 0.0
        self.deg_min = np.zeros(n)
        self.warm_seen = self.t_in >= street.comfort_lo
        self.last_warm: float | None = 0.0 if self.warm_seen.all() else None
        self.first_heat = np.full(n, np.nan)
        self.min_indoor = float(self.t_in.min())
        self.dark_home_min = 0.0  # home-minutes without power after restoration (what a trip costs)
        self.heat_kwh = 0.0  # heat delivered to homes: the service the evening exists for

        # Per-minute trace.
        n_min = self.steps // self.per_minute
        self.tr = {
            "loadPct": np.zeros(n_min), "hotSpotC": np.zeros(n_min), "topOilC": np.zeros(n_min),
            "meanIndoorC": np.zeros(n_min), "minIndoorC": np.zeros(n_min),
            "heatersOn": np.zeros(n_min, dtype=int), "powerOn": np.zeros(n_min, dtype=bool),
        }

    @property
    def t_in(self) -> np.ndarray:
        return self.x[:, 0]

    @property
    def t_min(self) -> float:
        return self.k * self.dt_min

    @property
    def done(self) -> bool:
        return self.k >= self.steps

    def step(self) -> None:
        s, sc, k = self.street, self.sc, self.k
        t_min = k * self.dt_min
        if not self.power_on and t_min >= self.dark_until:
            self.power_on = True
            self.events.append({"type": "power_restored", "tMin": t_min, "reason": "reclosed after trip"})

        if self.power_on:
            self.wants = home.update_wants(self.wants, self.t_in, s.comfort_lo, s.comfort_hi)
        if k % self.control_every == 0:
            obs = Observation(t_min, self.t_in, self.wants, self.heater_on, self.load_kw, self.xf.hot_spot_c(), self.power_on)
            dec = self.policy.decide(obs)
            self.allowed = dec.allowed
            for e in dec.events:
                e["tMin"] = t_min
                self.events.append(e)

        if self.power_on:
            self.heater_on = self.wants & (self.allowed | self.free)
            self.load_kw = float(s.heater_kw[self.heater_on].sum() + self.base_kw[k].sum())
        else:
            self.heater_on = np.zeros(s.n, dtype=bool)
            self.load_kw = 0.0
        load_pct = tx.kw_to_kva(self.load_kw) / sc.rated_kva * 100.0
        self.load_pct = load_pct

        self.xf = tx.step(self.xf, load_pct / 100.0, sc.temp_c, self.dt_min)
        hs = self.xf.hot_spot_c()
        self.lol += tx.relative_ageing(hs) * self.dt_min
        self.peak_pct = max(self.peak_pct, load_pct)
        self.peak_hs = max(self.peak_hs, hs)
        if load_pct > 100.0:
            self.over100 += self.dt_min
        if load_pct > tx.TRIP_OVERLOAD_PCT:
            self.over150 += self.dt_min
            self.over150_run += 1
        else:
            self.over150_run = 0
        was_on = self.power_on
        if self.power_on and (self.over150_run >= self.trip_steps or hs > tx.TRIP_HOT_SPOT_C):
            # The overload ran through this whole step: the protection opens at its end.
            t_trip = t_min + self.dt_min
            self.power_on = False
            self.trips += 1
            self.over150_run = 0
            self.first_trip = t_trip if self.first_trip is None else self.first_trip
            self.dark_until = t_trip + sc.reclose_after_min if sc.reclose_after_min is not None else float("inf")
            reason = (f"hot-spot {hs:.0f} C" if hs > tx.TRIP_HOT_SPOT_C
                      else f"load {load_pct:.0f}% for {tx.TRIP_OVERLOAD_MIN:g} min")
            self.events.append({"type": "trip", "tMin": t_trip, "reason": reason, "loadPct": round(load_pct, 1)})

        p = np.where(self.heater_on, s.heater_kw, 0.0)
        self.heat_kwh += float(p.sum()) * self.dt_min / 60.0
        if not was_on:
            self.dark_home_min += s.n * self.dt_min
        self.first_heat[self.heater_on & np.isnan(self.first_heat)] = t_min
        self.x = home.step(self.x, self.disc, p, sc.temp_c)
        t_in = self.t_in
        self.deg_min += np.clip(s.comfort_lo - t_in, 0.0, None) * self.dt_min
        self.min_indoor = min(self.min_indoor, float(t_in.min()))
        self.warm_seen |= t_in >= s.comfort_lo
        if self.last_warm is None and self.warm_seen.all():
            self.last_warm = t_min + self.dt_min

        self.k = k + 1
        if self.k % self.per_minute == 0:
            m = self.k // self.per_minute - 1
            tr = self.tr
            tr["loadPct"][m] = load_pct
            tr["hotSpotC"][m] = hs
            tr["topOilC"][m] = self.xf.top_oil_c
            tr["meanIndoorC"][m] = t_in.mean()
            tr["minIndoorC"][m] = t_in.min()
            tr["heatersOn"][m] = int(self.heater_on.sum())
            tr["powerOn"][m] = self.power_on

    def run(self, max_steps: int | None = None) -> None:
        end = self.steps if max_steps is None else min(self.steps, self.k + max_steps)
        while self.k < end:
            self.step()

    def metrics(self) -> dict:
        horizon = self.steps * self.dt_min
        waits = np.where(np.isnan(self.first_heat), horizon, self.first_heat)
        needed_heat = ~np.isnan(self.first_heat) | ~self.warm_seen
        return {
            "peakPct": round(self.peak_pct, 1),
            "overloadMin100": round(self.over100, 2),
            "overloadMin150": round(self.over150, 2),
            "trips": self.trips,
            "firstTripMin": None if self.first_trip is None else round(self.first_trip, 2),
            "peakHotSpotC": round(self.peak_hs, 1),
            "lossOfLifeMin": round(self.lol, 2),
            "minIndoorC": round(self.min_indoor, 2),
            "degreeMinBelowComfort": round(float(self.deg_min.sum()), 1),
            "worstHomeDegreeMin": round(float(self.deg_min.max()), 1),
            "lastHomeWarmMin": None if self.last_warm is None else round(self.last_warm, 2),
            "maxWaitMin": round(float(waits[needed_heat].max()) if needed_heat.any() else 0.0, 2),
            "homesNeverWarm": int((~self.warm_seen).sum()),
            "darkHomeMin": round(self.dark_home_min, 1),
            "heatDeliveredKwh": round(self.heat_kwh, 1),
            "homesNeverHeated": int((np.isnan(self.first_heat) & ~self.warm_seen).sum()),
        }

    def trace(self, upto_min: int | None = None) -> dict:
        n = len(self.tr["loadPct"]) if upto_min is None else upto_min
        out = {"tMin": list(range(1, n + 1))}
        for key, arr in self.tr.items():
            out[key] = np.round(arr[:n], 2).tolist() if arr.dtype.kind == "f" else arr[:n].tolist()
        return out

    def result(self) -> RunResult:
        return RunResult(self.policy_name, self.trace(), self.metrics(), self.events)

    # ---- live mode: a frame for MQTT, and save/restore between Lambda invocations ----

    def frame(self) -> dict:
        """Telemetry payload body for baari/dt/{dtId}/telemetry (see docs/contracts.md)."""
        s = self.street
        # granted / queuePos are null for policies that never hand out turns (uncontrolled, stagger,
        # round robin): there is no grant to show, which is different from "not granted".
        granted = getattr(self.policy, "granted", None)
        queue = getattr(self.policy, "queue_pos", None)
        v_sec, home_kw = self._voltages()
        homes = [
            {"id": s.ids[i], "tIn": round(float(self.t_in[i]), 2), "heaterOn": bool(self.heater_on[i]),
             "want": bool(self.wants[i]),
             "voltV": None if v_sec is None else round(tx.home_voltage(v_sec, float(home_kw[i]), float(self.service_ohm[i])), 1),
             "granted": bool(granted[i]) if granted is not None else None,
             "queuePos": int(queue[i]) or None if queue is not None else None,
             "source": s.source(i)}
            for i in range(s.n)
        ]
        return {
            "simMin": round(self.t_min, 2),
            "loadKva": round(tx.kw_to_kva(self.load_kw), 2),
            "ratedKva": self.sc.rated_kva,
            "loadPct": round(self.load_pct, 1),
            "ambientC": self.sc.temp_c,
            "topOilC": round(self.xf.top_oil_c, 2),
            "hotSpotC": round(self.xf.hot_spot_c(), 2),
            "powerOn": self.power_on,
            "voltageV": None if v_sec is None else round(v_sec, 1),
            "ratedV": tx.NOMINAL_V,
            "voltageSource": "modelled",
            "homes": homes,
        }

    def _voltages(self) -> tuple[float | None, np.ndarray]:
        """Modelled secondary voltage (None while the power is out) and each home's draw in kW."""
        if not self.power_on:
            return None, np.zeros(self.street.n)
        kk = max(self.k - 1, 0)
        base = self.base_kw[kk] if self.load_kw > 0 else np.zeros(self.street.n)
        kw = base + np.where(self.heater_on, self.street.heater_kw, 0.0)
        return tx.secondary_voltage(tx.kw_to_kva(self.load_kw), self.sc.rated_kva), kw

    _ARRAYS = ("x", "wants", "allowed", "heater_on", "deg_min", "warm_seen", "first_heat")
    _SCALARS = ("k", "power_on", "dark_until", "over150_run", "load_kw", "load_pct", "trips", "first_trip",
                "peak_pct", "peak_hs", "over100", "over150", "lol", "last_warm", "min_indoor",
                "dark_home_min", "heat_kwh")

    def snapshot(self) -> dict:
        """JSON-safe state. Events already handed out are not kept."""
        snap = {name: _enc(getattr(self, name)) for name in self._ARRAYS + self._SCALARS}
        snap["xf"] = [self.xf.top_oil_c, self.xf.dh1_k, self.xf.dh2_k]
        snap["tr"] = {key: _enc(arr) for key, arr in self.tr.items()}
        snap["policy"] = {key: _enc(val) for key, val in getattr(self.policy, "state", lambda: {})().items()}
        return snap

    @classmethod
    def restore(cls, street: Street, sc: Scenario, policy_name: str, snap: dict) -> "Evening":
        ev = cls(street, sc, policy_name)
        for name in cls._ARRAYS:
            setattr(ev, name, np.asarray(_dec(snap[name]), dtype=getattr(ev, name).dtype))
        for name in cls._SCALARS:
            if name in snap:  # a run started before a metric existed keeps its default
                setattr(ev, name, _dec(snap[name]))
        ev.xf = tx.TransformerState(*snap["xf"])
        for key, val in snap["tr"].items():
            ev.tr[key] = np.asarray(_dec(val), dtype=ev.tr[key].dtype)
        if hasattr(ev.policy, "load_state"):
            ev.policy.load_state({key: _dec(val) for key, val in snap["policy"].items()})
        if ev.k > 0:  # before the first step, keep the t=0 power_restored event made in __init__
            ev.events = []
        return ev


def _enc(v):
    if isinstance(v, np.ndarray):
        if v.dtype.kind == "f":
            return [None if np.isnan(a) else float(a) for a in v.ravel()] if v.ndim == 1 else v.tolist()
        return v.tolist()
    if isinstance(v, float) and v == float("inf"):
        return "inf"
    if isinstance(v, (np.floating, np.integer, np.bool_)):
        return v.item()
    return v


def _dec(v):
    if v == "inf":
        return float("inf")
    if isinstance(v, list) and v and not isinstance(v[0], list) and any(a is None for a in v):
        return [np.nan if a is None else a for a in v]
    return v


def simulate(street: Street, sc: Scenario, policy_name: str) -> RunResult:
    """Simulate `horizon_min` minutes after restoration under one policy."""
    ev = Evening(street, sc, policy_name)
    ev.run()
    return ev.result()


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
