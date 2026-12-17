"""Observed weather from an Open-Meteo hourly export (pure Python, no network).

The file is what Open-Meteo returns for `hourly=temperature_2m`:
    {"utc_offset_seconds": 19800, "hourly_units": {"temperature_2m": "°C"},
     "hourly": {"time": ["2024-12-01T00:00", ...], "temperature_2m": [1.2, ...]}}
Times are local to the export's own timezone (`utc_offset_seconds`). We shift them to Srinagar
local time (IST, UTC+5:30) before picking evening hours, so a UTC export reads the same evening.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta
from pathlib import Path

IST_OFFSET_S = 19800
EVENING_FROM_H = 18  # 6 PM local, inclusive
EVENING_TO_H = 22  # 10 PM local, inclusive
MIN_READINGS = 4  # an evening with fewer usable readings is skipped


def data_path(name: str) -> Path:
    """The file inside the SimLayer (sim/data/, copied at build) or, in the repo, data/."""
    here = Path(__file__).resolve().parent
    for p in (here / "data" / name, here.parent / "data" / name):
        if p.is_file():
            return p
    raise FileNotFoundError(f"data/{name} not found")


def load(path: str | Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def local_readings(doc: dict, offset_s: int = IST_OFFSET_S) -> list[tuple[datetime, float]]:
    """(local time, °C) pairs, nulls dropped. Rejects files that are not hourly °C temperatures."""
    hourly = doc.get("hourly") or {}
    times, temps = hourly.get("time"), hourly.get("temperature_2m")
    if not isinstance(times, list) or not isinstance(temps, list) or len(times) != len(temps):
        raise ValueError("expected hourly.time and hourly.temperature_2m of equal length")
    unit = (doc.get("hourly_units") or {}).get("temperature_2m", "°C")
    if unit not in ("°C", "C", "degC"):
        raise ValueError(f"temperature unit must be °C, got {unit!r}")
    shift = timedelta(seconds=offset_s - int(doc.get("utc_offset_seconds", 0)))
    return [(datetime.fromisoformat(t) + shift, float(v)) for t, v in zip(times, temps) if v is not None]


def evenings(readings: list[tuple[datetime, float]]) -> dict[str, list[float]]:
    """Readings between 6 PM and 10 PM local, both ends included, grouped by local date."""
    out: dict[str, list[float]] = {}
    for t, v in readings:
        mins = t.hour * 60 + t.minute
        if EVENING_FROM_H * 60 <= mins <= EVENING_TO_H * 60:
            out.setdefault(t.date().isoformat(), []).append(v)
    return out


def coldest_evening(doc: dict) -> dict:
    """The evening with the lowest mean 6-10 PM temperature (earliest date on a tie)."""
    ev = {d: vs for d, vs in evenings(local_readings(doc)).items() if len(vs) >= MIN_READINGS}
    if not ev:
        raise ValueError(f"no evening with at least {MIN_READINGS} readings between 6 PM and 10 PM")
    date = min(sorted(ev), key=lambda d: sum(ev[d]) / len(ev[d]))
    vals = ev[date]
    return {
        "date": date,
        "meanC": round(sum(vals) / len(vals), 1),
        "minC": min(vals),
        "readings": len(vals),
        "window": "18:00-22:00 IST",
        "eveningsInFile": len(ev),
    }
