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
from .feeder import Scenario, Street

POLICY_NAMES = ("uncontrolled", "stagger", "roundrobin", "baari")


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

    def __init__(self, street: Street, sc: Scenario) -> None:
        self._all = np.ones(street.n, dtype=bool)

    def decide(self, obs: Observation) -> Decision:
        return Decision(self._all)


class FixedStagger:
    """A random 0-10 minute delay per home after every restoration (like nPlug and the UK pilots):
    the device sees the supply come back, after the cut or after a reclose, and waits its delay."""

    name = "stagger"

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

    def limit_kw(self, hot_spot_c: float) -> float:
        frac = 0.9 - 0.2 * float(np.clip((hot_spot_c - 98.0) / 22.0, 0.0, 1.0))
        return frac * self.rated_kw

    def decide(self, obs: Observation) -> Decision:
        s = self.street
        events: list[dict] = []
        dt_h = (obs.t_min - self.last_t) / 60.0
        self.last_t = obs.t_min
        self.delivered_kwh += np.where(obs.heater_on, s.heater_kw, 0.0) * dt_h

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
        return out

    def load_state(self, st: dict) -> None:
        for name in self._STATE:
            setattr(self, name, np.asarray(st[name], dtype=getattr(self, name).dtype))
        self.last_t = float(st["last_t"])

    def _release(self, mask: np.ndarray, t_min: float) -> None:
        self.granted &= ~mask
        self.granted_at[mask] = -1.0
        self.waiting_since[mask] = t_min


def _ev(kind: str, home_id: str, reason: str, **fields: float) -> dict:
    """Decision event. `fields` carry the numbers behind `reason` so clients need not parse text."""
    return {"type": kind, "homeId": home_id, "reason": reason, **fields}


POLICIES = {
    "uncontrolled": Uncontrolled,
    "stagger": FixedStagger,
    "roundrobin": RoundRobin,
    "baari": Baari,
}


def make_policy(name: str, street: Street, sc: Scenario) -> Policy:
    return POLICIES[name](street, sc)
