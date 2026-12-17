"""Named scenarios shared by /whatif, the live evening and the CLI (one copy, via the SimLayer).

A named scenario fixes some inputs (here air temperature and cut length) and says where each came from.
"""
from __future__ import annotations

from pathlib import Path

from . import weather

SRINAGAR_FILE = "srinagar-2024-12.json"
SRINAGAR_PROVENANCE = "weather: Open-Meteo observed; homes and cut length: simulated"

# Cut length for the "3 Dec 2024 style" evening: the 3 h cut the `2024-12-03-pulwama` live scenario
# runs with (the Scenario default). A documented, simulated input, not a measured outage length.
CUT_HOURS_3DEC2024 = 3.0

# Inputs a named scenario fixes: a request may not override them, or the label would be untrue.
FIXED_KEYS = ("tempC", "cutHours")


def srinagar_night(path: str | Path | None = None) -> dict:
    """Coldest evening in the Srinagar December 2024 file, mean of its 6-10 PM readings."""
    try:
        doc = weather.load(path or weather.data_path(SRINAGAR_FILE))
    except FileNotFoundError as exc:
        raise ValueError(f"scenario srinagar-night needs data/{SRINAGAR_FILE}: {exc}") from exc
    ev = weather.coldest_evening(doc)
    return {
        "scenarioName": "srinagar-night",
        "inputs": {"tempC": ev["meanC"], "cutHours": CUT_HOURS_3DEC2024},
        "provenance": SRINAGAR_PROVENANCE,
        "weather": {"source": "Open-Meteo", "place": "Srinagar", "file": f"data/{SRINAGAR_FILE}", **ev},
    }


NAMED = {"srinagar-night": srinagar_night}


def apply(name: str, body: dict) -> tuple[dict, dict]:
    """(body for Scenario.from_api, meta for the payload). Raises ValueError for an unknown name,
    a missing data file, or a request that overrides an input the scenario fixes."""
    if name not in NAMED:
        raise ValueError(f"scenario must be one of {sorted(NAMED)}")
    clash = [k for k in FIXED_KEYS if k in body]
    if clash:
        raise ValueError(f"scenario {name} fixes {', '.join(clash)}; leave them out")
    named = NAMED[name]()
    meta = {k: named[k] for k in ("scenarioName", "provenance", "weather")}
    return {**body, **named["inputs"]}, meta
