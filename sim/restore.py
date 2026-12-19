"""Restore check: what happens if the lineman closes the switch now, all at once vs with Baari.

Two policies on the identical simulated evening, reduced to the numbers a lineman acts on.
Every number in `summary` is one of the returned metrics; nothing is typed by hand.
"""
from __future__ import annotations

import time

from .engine import simulate
from .feeder import Scenario, generate_street

POLICIES = ("uncontrolled", "baari")
KEYS = ("trips", "firstTripMin", "peakPct", "overloadMin100", "darkHomeMin", "heatDeliveredKwh",
        "maxWaitMin", "homesNeverHeated")


def check(sc: Scenario) -> dict:
    started = time.perf_counter()
    sc = sc.clamped()
    street = generate_street(sc)
    out = {}
    for p in POLICIES:
        m = simulate(street, sc, p).metrics
        out[p] = {k: m[k] for k in KEYS}
    now, baari = out["uncontrolled"], out["baari"]
    return {
        "source": "sim",
        "scenario": sc.to_api(),
        "elapsedMs": round((time.perf_counter() - started) * 1000.0, 1),
        "verdict": verdict(now, baari),
        "allAtOnce": now,
        "withBaari": baari,
        "summary": summary(now, baari, street.n),
    }


def verdict(now: dict, baari: dict) -> str:
    """`trip_unless_staged`: all at once trips, Baari doesn't. `safe`: neither trips. `trips_anyway`: Baari trips too."""
    if baari["trips"]:
        return "trips_anyway"
    return "trip_unless_staged" if now["trips"] else "safe"


def summary(now: dict, baari: dict, homes: int) -> str:
    if now["trips"]:
        first = (f"All at once: load reaches {now['peakPct']:g}% and the transformer trips at minute "
                 f"{now['firstTripMin']:g}; {homes} homes go dark again ({now['darkHomeMin']:g} home-minutes without power).")
    else:
        first = f"All at once: peak {now['peakPct']:g}%, no trip."
    if baari["trips"]:
        second = (f"With Baari it still trips at minute {baari['firstTripMin']:g} (peak {baari['peakPct']:g}%): "
                  "restore in sections instead.")
    else:
        second = (f"With Baari: peak {baari['peakPct']:g}%, no trip, {baari['heatDeliveredKwh']:g} kWh of heat delivered "
                  f"vs {now['heatDeliveredKwh']:g}; longest wait {baari['maxWaitMin']:g} min.")
        if baari["overloadMin100"]:
            second += f" Above rating for {baari['overloadMin100']:g} min (homes not following turns)."
        if baari["homesNeverHeated"]:
            second += f" {baari['homesNeverHeated']} cold homes get no turn in this window."
    return f"{first} {second}"
