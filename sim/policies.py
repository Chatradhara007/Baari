"""Four restoration policies behind one interface.

A policy is created fresh for each run (no global state). Every control interval the engine
calls `decide(obs)` and gets back a boolean array: which *controlled* homes may run a heater.
Homes that did not adopt Baari, and adopters who ignore their turn, are not limited by it.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Protocol

import numpy as np

from . import transformer as tx
from .feeder import Scenario, Street, line_params

POLICY_NAMES = ("uncontrolled", "stagger", "roundrobin", "baari")
# Policies a request can ask for on top of the default four. Not in POLICY_NAMES, so the study, the live
# evening and the default /whatif response keep their shape.
EXTRA_POLICIES = ("baari_fallback",)
ALL_POLICIES = POLICY_NAMES + EXTRA_POLICIES


@dataclass
class Observation:
    """What the scheduler can measure at a control instant."""

    t_min: float                 # minutes since restoration
    t_in_c: np.ndarray
    wants: np.ndarray            # the occupant would switch on if allowed
    heater_on: np.ndarray        # reported by the plug / Telegram button
    load_kw: float               # DT meter
    hot_spot_c: float
    power_on: bool
    home_v: np.ndarray | None = None  # each plug's own modelled voltage reading; None while dark or before a reading


@dataclass
class Decision:
    allowed: np.ndarray
    events: list[dict] = field(default_factory=list)  # grant / revoke / served, with reasons


class Policy(Protocol):
    name: str

    def decide(self, obs: Observation) -> Decision: ...


class Uncontrolled:
    """Today: everyone switches on the moment power returns."""

    name = "uncontrolled"
    registers_p0 = False

    def __init__(self, street: Street, sc: Scenario) -> None:
        self._all = np.ones(street.n, dtype=bool)

    def decide(self, obs: Observation) -> Decision:
        return Decision(self._all)


class FixedStagger:
    """A random 0-10 minute delay per home after every restoration (like nPlug and the UK pilots):
    the device sees the supply come back, after the cut or after a reclose, and waits its delay."""

    name = "stagger"
    registers_p0 = False  # a timer plug delays whatever is behind it, a concentrator too

    def __init__(self, street: Street, sc: Scenario) -> None:
        self._delay = street.stagger_delay_min
        self._restored_at = 0.0
        self._was_on = True

    def decide(self, obs: Observation) -> Decision:
        if obs.power_on and not self._was_on:
            self._restored_at = obs.t_min
        self._was_on = obs.power_on
        return Decision(obs.t_min - self._restored_at >= self._delay)

    def state(self) -> dict:
        return {"restored_at": self._restored_at, "was_on": self._was_on}

    def load_state(self, st: dict) -> None:
        self._restored_at = float(st.get("restored_at", 0.0))
        self._was_on = bool(st.get("was_on", True))


class RoundRobin:
    """Equal on-time slots in a fixed order, open loop (never looks at the meter)."""

    name = "roundrobin"
    registers_p0 = False
    slot_min = 10.0

    def __init__(self, street: Street, sc: Scenario) -> None:
        limit_kw = 0.9 * sc.rated_kva * tx.POWER_FACTOR
        free_kw = max(limit_kw - float(street.base_kw_mean.sum()), 1.0)
        heater_kw = float(street.heater_kw[street.controlled].sum())
        self._groups = max(1, math.ceil(heater_kw / free_kw))
        self._group = np.arange(street.n) % self._groups

    def decide(self, obs: Observation) -> Decision:
        slot = int(obs.t_min // self.slot_min) % self._groups
        return Decision(self._group == slot)


class Baari:
    """Closed-loop headroom, coldest-first with fairness credits.

    - Limit: 90% of rating, derated linearly to 70% as hot-spot goes from 98 to 120 degC.
    - Budget for grants = limit - (measured load - load of granted heaters that are running).
    - Rank waiting homes by comfort deficit + wait credit - delivered-heat debit; grant first-fit.
    - A grant lasts until the home is warm (above its band), and is rotated after `max_on_min`
      if a colder home is waiting. There is no minimum on-time: a home that warms early is
      released early, and safety comes first.
    - If the meter shows overload (people ignoring turns), the newest grants are revoked, however
      recently they were given.

    A grant event carries `turnSimMin = max_on_min`: with homes still cold, turns end by rotation,
    so that is the usual length of one turn in simulated minutes.
    """

    name = "baari"
    registers_p0 = True  # registered priority devices are never deferred
    max_on_min = 20.0
    wait_weight = 0.15     # degC of priority per minute waited
    heat_weight = 1.0      # degC of priority removed per kWh delivered
    rotate_margin_c = 2.0  # rotate a long grant only for a home this much colder

    def __init__(self, street: Street, sc: Scenario) -> None:
        self.street = street
        self.rated_kw = sc.rated_kva * tx.POWER_FACTOR
        n = street.n
        self.granted = np.zeros(n, dtype=bool)
        self.granted_at = np.full(n, -1.0)
        self.waiting_since = np.zeros(n)
        self.delivered_kwh = np.zeros(n)
        self.served = np.zeros(n, dtype=bool)
        self.queue_pos = np.zeros(n, dtype=np.int64)  # 1 = next in line; 0 = not waiting
        self.last_t = 0.0
        # The pole unit's heartbeat. While it is silent every plug runs the fallback on its own voltage.
        self.offline_at = sc.pole_offline_at_min
        self.back_at = sc.pole_back_at_min
        self.fb = Fallback(street, sc)
        self.pole_silent = False

    def limit_kw(self, hot_spot_c: float) -> float:
        frac = 0.9 - 0.2 * float(np.clip((hot_spot_c - 98.0) / 22.0, 0.0, 1.0))
        return frac * self.rated_kw

    def decide(self, obs: Observation) -> Decision:
        s = self.street
        events: list[dict] = []
        dt_h = (obs.t_min - self.last_t) / 60.0
        self.last_t = obs.t_min
        self.delivered_kwh += np.where(obs.heater_on, s.heater_kw, 0.0) * dt_h

        silent = self.offline_at is not None and obs.t_min >= self.offline_at and (
            self.back_at is None or obs.t_min < self.back_at)
        if silent and not self.pole_silent:
            events.append({"type": "heartbeat_lost", "homeId": None,
                           "reason": "pole unit silent: every plug falls back to its own voltage"})
            self.fb.reset(self.granted & obs.power_on)  # plugs keep the turns they hold, then go it alone
            self.queue_pos[:] = 0
        elif not silent and self.pole_silent:
            events.append({"type": "heartbeat_back", "homeId": None,
                           "reason": "pole unit back: it takes over the plugs that are on and grants from the meter again"})
            on = self.fb.on & obs.power_on
            new = on & ~self.granted
            self.granted_at[new] = obs.t_min
            self.waiting_since[self.granted & ~on] = obs.t_min
            self.granted = on.copy()
        self.pole_silent = silent
        if silent:
            self.fb_allowed = self.fb.step(obs, events)
            if not obs.power_on:
                self.granted[:] = False
                self.waiting_since[:] = obs.t_min
            return Decision(self.fb_allowed, events)

        if not obs.power_on:
            self.granted[:] = False
            self.queue_pos[:] = 0
            self.waiting_since[:] = obs.t_min
            return Decision(self.granted.copy(), events)

        ctrl = s.controlled
        age = obs.t_min - self.granted_at
        deficit = s.comfort_lo - obs.t_in_c
        # Load we don't steer: meter minus our granted heaters that are running (measured before
        # any release below, because released heaters are still on the meter right now).
        if obs.load_kw > 0.0:
            other_kw = obs.load_kw - float(s.heater_kw[self.granted & obs.heater_on].sum())
        else:  # first instant after restoration, no reading yet: assume every free heater comes on
            free = ~ctrl | s.ignorer
            other_kw = float(s.base_kw_mean.sum() + s.heater_kw[free & obs.wants].sum())

        # 1. Release homes that are warm.
        warm = self.granted & ~obs.wants
        for i in np.flatnonzero(warm & ~self.served):
            events.append(_ev("served", s.ids[i], f"served: {obs.t_in_c[i]:.1f} C after {age[i]:.0f} min on"))
        self.served |= warm
        self._release(warm, obs.t_min)

        # 2. Rotate long grants if someone colder is waiting.
        waiting = ctrl & obs.wants & ~self.granted
        if waiting.any():
            coldest_wait = float(deficit[waiting].max())
            rotate = self.granted & (age >= self.max_on_min) & (deficit < coldest_wait - self.rotate_margin_c)
            for i in np.flatnonzero(rotate):
                events.append(_ev("revoke", s.ids[i], f"rotated: on {age[i]:.0f} min, now {obs.t_in_c[i]:.1f} C"))
            self._release(rotate, obs.t_min)

        # 3. Budget from the meter.
        limit = self.limit_kw(obs.hot_spot_c)
        budget = limit - other_kw
        committed = float(s.heater_kw[self.granted].sum())

        # 4. Overload: revoke newest grants first. A small deadband (3% of rating) stops a home that was
        # granted at the edge of the budget from being revoked a minute later by meter noise.
        deadband = 0.03 * self.rated_kw
        if committed > budget + deadband:
            for i in np.flatnonzero(self.granted)[np.argsort(-self.granted_at[self.granted])]:
                if committed <= budget:
                    break
                committed -= s.heater_kw[i]
                self._release(np.eye(1, s.n, i, dtype=bool)[0], obs.t_min)
                events.append(_ev("revoke", s.ids[i], f"revoked: load {obs.load_kw / self.rated_kw * 100:.0f}% of rating"))

        # 5. Grant coldest-first while it fits; whoever is left keeps their place in the queue.
        waiting = ctrl & obs.wants & ~self.granted
        idx = np.flatnonzero(waiting)
        waited = obs.t_min - self.waiting_since[idx]
        score = deficit[idx] + self.wait_weight * waited - self.heat_weight * self.delivered_kwh[idx]
        if s.priority_c is not None:
            score = score + s.priority_c[idx]
        order = np.argsort(-score, kind="stable")
        if committed < budget:
            for j in order:
                i = idx[j]
                kw = s.heater_kw[i]
                if committed + kw > budget:
                    continue
                committed += kw
                self.granted[i] = True
                self.granted_at[i] = obs.t_min
                events.append(_ev("grant", s.ids[i],
                                  f"granted: {obs.t_in_c[i]:.1f} C, deficit {max(deficit[i], 0):.1f} C, waited {waited[j]:.0f} min",
                                  tInC=round(float(obs.t_in_c[i]), 1), deficitC=round(float(max(deficit[i], 0)), 1),
                                  waitedMin=round(float(waited[j])), turnSimMin=self.max_on_min))
        self.queue_pos[:] = 0
        still = [idx[j] for j in order if not self.granted[idx[j]]]
        self.queue_pos[still] = np.arange(1, len(still) + 1)

        return Decision(self.granted.copy(), events)

    _STATE = ("granted", "granted_at", "waiting_since", "delivered_kwh", "served", "queue_pos")

    def state(self) -> dict:
        out = {name: getattr(self, name) for name in self._STATE}
        out["last_t"] = self.last_t
        out["pole_silent"] = self.pole_silent
        out.update({f"fb_{k}": v for k, v in self.fb.state().items()})
        return out

    def load_state(self, st: dict) -> None:
        for name in self._STATE:
            setattr(self, name, np.asarray(st[name], dtype=getattr(self, name).dtype))
        self.last_t = float(st["last_t"])
        self.pole_silent = bool(st.get("pole_silent", False))
        if "fb_on" in st:  # runs saved before the fallback existed start with a fresh one
            self.fb.load_state({k[3:]: v for k, v in st.items() if k.startswith("fb_")})

    def _release(self, mask: np.ndarray, t_min: float) -> None:
        self.granted &= ~mask
        self.granted_at[mask] = -1.0
        self.waiting_since[mask] = t_min


class Fallback:
    """What each plug does alone when the pole unit is silent: AIMD back-off on its own voltage.

    nPlug's idea, as in the solution document's fallback rules:
    - Each plug knows its own normal voltage: its modelled reading on an ordinary evening (pre-cut load). A home at
      the far end of the line is not punished for always seeing lower voltage.
    - Each round a waiting plug switches on with probability p.
    - A running plug whose voltage is more than `sag_frac` below its own normal switches off, halves p and stays
      off for `min_off_min` (multiplicative decrease). While its voltage is healthy, p rises by `p_step`.
    Each round's draws are seeded by (scenario seed, minute), so runs repeat and there is no random state to save.
    """

    p_start = 0.10
    p_step = 0.05
    p_min = 0.02
    sag_frac = 0.03
    min_off_min = 2.0

    def __init__(self, street: Street, sc: Scenario) -> None:
        self.street = street
        n = street.n
        pos, ohm = line_params(sc, n)
        normal_kva = sc.pre_cut_load_pct / 100.0 * sc.rated_kva
        self.normal_v = tx.home_voltages(normal_kva, sc.rated_kva, pos, street.base_kw_mean, ohm)
        self.seed = int(sc.seed)
        self.on = np.zeros(n, dtype=bool)
        self.p = np.full(n, self.p_start)
        self.off_until = np.zeros(n)

    def reset(self, on: np.ndarray | None = None) -> None:
        self.on = np.zeros(self.street.n, dtype=bool) if on is None else on.copy()
        self.p[:] = self.p_start
        self.off_until[:] = 0.0

    def step(self, obs: Observation, events: list[dict]) -> np.ndarray:
        s = self.street
        draw = np.random.default_rng([0x4642, self.seed, int(round(obs.t_min * 60.0))]).random(s.n)
        if not obs.power_on:
            self.reset()
            return self.on.copy()
        ctrl = s.controlled
        self.on &= obs.wants  # the thermostat released it
        healthy = np.ones(s.n, dtype=bool)
        if obs.home_v is not None:
            sag = 1.0 - obs.home_v / self.normal_v
            healthy = sag <= self.sag_frac
            low = self.on & obs.heater_on & ~healthy
            for i in np.flatnonzero(low):
                events.append(_ev("backoff", s.ids[i], f"backed off: {obs.home_v[i]:.0f} V, {sag[i] * 100:.1f}% below its normal",
                                  voltV=round(float(obs.home_v[i]), 1), sagPct=round(float(sag[i] * 100), 1),
                                  p=round(float(max(self.p[i] / 2, self.p_min)), 3)))
            self.on &= ~low
            self.p[low] = np.maximum(self.p[low] / 2.0, self.p_min)
            self.off_until[low] = obs.t_min + self.min_off_min
            rise = ctrl & healthy & ~low
            self.p[rise] = np.minimum(self.p[rise] + self.p_step, 1.0)
        start = ctrl & obs.wants & ~self.on & healthy & (obs.t_min >= self.off_until) & (draw < self.p)
        for i in np.flatnonzero(start):
            events.append(_ev("try_on", s.ids[i], f"switched on alone (p {self.p[i]:.2f})", p=round(float(self.p[i]), 3)))
        self.on |= start
        return self.on.copy()

    def state(self) -> dict:
        return {"on": self.on, "p": self.p, "off_until": self.off_until}

    def load_state(self, st: dict) -> None:
        self.on = np.asarray(st["on"], dtype=bool)
        self.p = np.asarray(st["p"], dtype=float)
        self.off_until = np.asarray(st["off_until"], dtype=float)


class BaariFallback:
    """Baari with no pole unit at all, the document's "Baari fallback only": every plug runs `Fallback`
    from the moment power returns. Registered P0 devices still start at once."""

    name = "baari_fallback"
    registers_p0 = True

    def __init__(self, street: Street, sc: Scenario) -> None:
        self.fb = Fallback(street, sc)

    def decide(self, obs: Observation) -> Decision:
        events: list[dict] = []
        return Decision(self.fb.step(obs, events), events)

    def state(self) -> dict:
        return {f"fb_{k}": v for k, v in self.fb.state().items()}

    def load_state(self, st: dict) -> None:
        self.fb.load_state({k[3:]: v for k, v in st.items() if k.startswith("fb_")})


def _ev(kind: str, home_id: str, reason: str, **fields: float) -> dict:
    """Decision event. `fields` carry the numbers behind `reason` so clients need not parse text."""
    return {"type": kind, "homeId": home_id, "reason": reason, **fields}


POLICIES = {
    "uncontrolled": Uncontrolled,
    "stagger": FixedStagger,
    "roundrobin": RoundRobin,
    "baari": Baari,
    "baari_fallback": BaariFallback,
}


def make_policy(name: str, street: Street, sc: Scenario) -> Policy:
    return POLICIES[name](street, sc)
