"""Distribution transformer thermal model, simplified from IEC 60076-7:2018 clause 8.2.3
(difference-equation form) with the Table 5 typical values for ONAN distribution transformers.

This is an approximation: real distribution transformers in Kashmir fail in more complex ways
(fuse blowing, LT lead burn-out, moisture). The trip rule below is our stated stand-in.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

# IEC 60076-7 Table 5, distribution transformer, ONAN.
OIL_EXP_X = 0.8          # oil exponent x
WINDING_EXP_Y = 1.6      # winding exponent y
LOSS_RATIO_R = 5.0       # load losses / no-load losses at rated current
K11 = 1.0
K21 = 1.0
K22 = 2.0
TAU_OIL_MIN = 180.0      # average oil time constant
TAU_WINDING_MIN = 4.0    # winding time constant
TOP_OIL_RISE_K = 55.0    # top-oil rise at rated load
HOT_SPOT_GRADIENT_K = 23.0  # hot-spot to top-oil gradient at rated load

# Ageing reference for non-thermally-upgraded paper (IEC 60076-7 eq. 2).
AGEING_REF_C = 98.0

# Our trip rule (a modelling choice, not from the standard).
TRIP_HOT_SPOT_C = 140.0
TRIP_OVERLOAD_PCT = 150.0
TRIP_OVERLOAD_MIN = 2.0

POWER_FACTOR = 0.95  # assumed for converting kW to kVA


@dataclass
class TransformerState:
    top_oil_c: float
    dh1_k: float  # hot-spot rise component 1
    dh2_k: float  # hot-spot rise component 2

    def hot_spot_c(self) -> float:
        return self.top_oil_c + self.dh1_k - self.dh2_k


def ultimate_top_oil_rise(k: float) -> float:
    return ((1.0 + k * k * LOSS_RATIO_R) / (1.0 + LOSS_RATIO_R)) ** OIL_EXP_X * TOP_OIL_RISE_K


def steady_state(k: float, ambient_c: float) -> TransformerState:
    """State after running a long time at load factor k."""
    rise_w = HOT_SPOT_GRADIENT_K * k ** WINDING_EXP_Y
    return TransformerState(
        top_oil_c=ambient_c + ultimate_top_oil_rise(k),
        dh1_k=K21 * rise_w,
        dh2_k=(K21 - 1.0) * rise_w,
    )


def de_energised(state: TransformerState, ambient_c: float, minutes: float) -> TransformerState:
    """Exact cool-down with zero load for `minutes` (the power cut)."""
    oil = ambient_c + (state.top_oil_c - ambient_c) * math.exp(-minutes / (K11 * TAU_OIL_MIN))
    return TransformerState(
        top_oil_c=oil,
        dh1_k=state.dh1_k * math.exp(-minutes / (K22 * TAU_WINDING_MIN)),
        dh2_k=state.dh2_k * math.exp(-minutes / (TAU_OIL_MIN / K22)),
    )


def step(state: TransformerState, k: float, ambient_c: float, dt_min: float) -> TransformerState:
    """One IEC 60076-7 difference-equation step at load factor k (load / rated)."""
    rise_w = HOT_SPOT_GRADIENT_K * k ** WINDING_EXP_Y
    d_oil = dt_min / (K11 * TAU_OIL_MIN) * (ultimate_top_oil_rise(k) - (state.top_oil_c - ambient_c))
    d_h1 = dt_min / (K22 * TAU_WINDING_MIN) * (K21 * rise_w - state.dh1_k)
    d_h2 = dt_min / (TAU_OIL_MIN / K22) * ((K21 - 1.0) * rise_w - state.dh2_k)
    return TransformerState(state.top_oil_c + d_oil, state.dh1_k + d_h1, state.dh2_k + d_h2)


def relative_ageing(hot_spot_c: float) -> float:
    """IEC 60076-7 relative ageing rate V; 1.0 at 98 degC hot-spot."""
    return 2.0 ** ((hot_spot_c - AGEING_REF_C) / 6.0)


def kw_to_kva(kw: float) -> float:
    return kw / POWER_FACTOR


# ---- Voltage (modelling assumptions, labelled in the API as modelled) ----
NOMINAL_V = 230.0          # single-phase low-voltage supply in India
REGULATION_R_PCT = 1.2     # transformer resistance, % at rated load (assumed; Z about 4%)
REGULATION_X_PCT = 3.8     # transformer reactance, % at rated load (assumed)
SERVICE_OHM_RANGE = (0.05, 0.25)  # round-trip service-line resistance per home (assumed, 20 to 100 m of cable)
# Shared low-voltage distributor (the street cable from the transformer to the last pole). The far end loses this
# share of nominal at rated load (assumed: the usual design limit for LV drop in India is about 6%). The hardware
# model street used a 1 ohm feeder resistor for the same job: load on the street sags everyone's voltage.
DISTRIBUTOR_DROP_PCT = 6.0


def secondary_voltage(load_kva: float, rated_kva: float) -> float:
    """Voltage at the transformer's low-voltage terminals: nominal minus resistive and reactive regulation.

    Covers the transformer only. It leaves out the sag upstream on the 11 kV feeder, which is usually
    larger during cold-load pickup, so real sags would be deeper than this."""
    cos_phi = POWER_FACTOR
    sin_phi = (1.0 - cos_phi ** 2) ** 0.5
    drop_pct = (REGULATION_R_PCT * cos_phi + REGULATION_X_PCT * sin_phi) * (load_kva / rated_kva)
    return NOMINAL_V * (1.0 - drop_pct / 100.0)


def distributor_drop_v(load_kva: float, rated_kva: float, pos: np.ndarray) -> np.ndarray:
    """Volts lost along the shared distributor at each position (0 = transformer, 1 = far end).

    Load spread evenly along a uniform cable drops pos * (2 - pos) of the far-end drop, so the far end
    loses DISTRIBUTOR_DROP_PCT at rated load and a home next to the transformer almost nothing."""
    pos = np.clip(np.asarray(pos, dtype=float), 0.0, 1.0)
    return NOMINAL_V * DISTRIBUTOR_DROP_PCT / 100.0 * (load_kva / rated_kva) * pos * (2.0 - pos)


def home_voltages(load_kva: float, rated_kva: float, pos: np.ndarray, home_kw: np.ndarray,
                  service_ohm: np.ndarray) -> np.ndarray:
    """Every home's modelled voltage: transformer regulation, then the distributor, then its own service line."""
    v = secondary_voltage(load_kva, rated_kva) - distributor_drop_v(load_kva, rated_kva, pos)
    amps = np.asarray(home_kw, dtype=float) * 1000.0 / (np.clip(v, 1.0, None) * POWER_FACTOR)
    return v - amps * np.asarray(service_ohm, dtype=float)


def home_voltage(secondary_v: float, kw: float, service_ohm: float) -> float:
    """Voltage at a home's meter: secondary voltage minus the drop in that home's service line."""
    amps = kw * 1000.0 / (secondary_v * POWER_FACTOR) if secondary_v > 0 else 0.0
    return secondary_v - amps * service_ohm
