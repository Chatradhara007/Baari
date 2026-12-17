"""Two-node equivalent-thermal-parameter (ETP) model of a heated room, the same structure
GridLAB-D uses for residential load:

    Ca dTa/dt = P - UA (Ta - To) - Hm (Ta - Tm)      (air + furniture)
    Cm dTm/dt = Hm (Ta - Tm)                         (walls, floor, bedding)

Ta is what the occupant feels and what the comfort band refers to. The air warms within
tens of minutes when the heater runs and falls back towards the mass temperature when it
stops, which gives realistic on/off cycling after the first pick-up.

Labelled assumptions (not measured data), drawn per home in feeder.py:
- UA 0.025-0.040 kW/degC: holding 18 degC at -3 degC costs about 0.5-0.85 kW on average.
- Cm / UA = 4-8 h: a cold room loses roughly 1 degC every 12-25 min with no heat.
- Ca 0.04-0.07 kWh/degC, Hm 0.08-0.15 kW/degC.
- Heaters are crude resistive units with no thermostat: 1.0, 1.5 or 2.0 kW, on or off.

Steps use the exact discrete-time solution for constant inputs, so they are stable for any dt
and conserve energy (see tests).
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class ThermalParams:
    ua: np.ndarray  # kW/degC, air to outside
    ca: np.ndarray  # kWh/degC, air node
    hm: np.ndarray  # kW/degC, air to mass
    cm: np.ndarray  # kWh/degC, mass node

    def continuous(self) -> tuple[np.ndarray, np.ndarray]:
        """dx/dt = A x + B u with x = [Ta, Tm], u = [P_kW, To], time in hours."""
        n = self.ua.shape[0]
        a = np.zeros((n, 2, 2))
        a[:, 0, 0] = -(self.ua + self.hm) / self.ca
        a[:, 0, 1] = self.hm / self.ca
        a[:, 1, 0] = self.hm / self.cm
        a[:, 1, 1] = -self.hm / self.cm
        b = np.zeros((n, 2, 2))
        b[:, 0, 0] = 1.0 / self.ca
        b[:, 0, 1] = self.ua / self.ca
        return a, b


@dataclass(frozen=True)
class Discrete:
    ad: np.ndarray  # (n, 2, 2)
    bd: np.ndarray  # (n, 2, 2)


def discretise(p: ThermalParams, dt_h: float) -> Discrete:
    """Exact zero-order-hold discretisation via eigen-decomposition (real, distinct eigenvalues)."""
    a, b = p.continuous()
    w, v = np.linalg.eig(a)
    w, v = w.real, v.real
    ad = v @ (np.exp(w * dt_h)[..., None] * np.linalg.inv(v))
    eye = np.eye(2)[None]
    bd = np.linalg.solve(a, (ad - eye) @ b)
    return Discrete(ad, bd)


def step(x: np.ndarray, d: Discrete, p_kw: np.ndarray, t_out_c: float) -> np.ndarray:
    """x is (n, 2) = [Ta, Tm]. Returns the state one step later."""
    ta, tm = x[:, 0], x[:, 1]
    a, b = d.ad, d.bd
    new_ta = a[:, 0, 0] * ta + a[:, 0, 1] * tm + b[:, 0, 0] * p_kw + b[:, 0, 1] * t_out_c
    new_tm = a[:, 1, 0] * ta + a[:, 1, 1] * tm + b[:, 1, 0] * p_kw + b[:, 1, 1] * t_out_c
    return np.stack((new_ta, new_tm), axis=1)


def steady_state(p: ThermalParams, p_kw: np.ndarray, t_out_c: float) -> np.ndarray:
    """Both nodes settle at To + P / UA."""
    t = t_out_c + p_kw / p.ua
    return np.stack((t, t), axis=1)


def stored_energy_kwh(p: ThermalParams, x: np.ndarray, ref_c: float = 0.0) -> np.ndarray:
    return p.ca * (x[:, 0] - ref_c) + p.cm * (x[:, 1] - ref_c)


def update_wants(wants: np.ndarray, t_air_c: np.ndarray, lo_c: np.ndarray, hi_c: np.ndarray) -> np.ndarray:
    """People switch the heater on below their band and off above it (hysteresis)."""
    return np.where(t_air_c < lo_c, True, np.where(t_air_c > hi_c, False, wants))
