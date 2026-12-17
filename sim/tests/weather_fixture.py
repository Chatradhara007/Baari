"""A synthetic Open-Meteo hourly export for tests. Not observed data: the real file is data/srinagar-2024-12.json."""
from __future__ import annotations

import json
from datetime import datetime, timedelta
from pathlib import Path

# Coldest evening by construction: 21 Dec, 6-10 PM readings -6, -7, -8, -9, -10 (mean -8.0).
COLDEST_DATE = "2024-12-21"
COLDEST_MEAN = -8.0


def temp_at(t: datetime) -> float | None:
    if t.day == 21 and 18 <= t.hour <= 22:
        return -6.0 - (t.hour - 18)
    if t.day == 21 and t.hour in (17, 23):
        return -30.0  # just outside the window: must not count
    if t.day == 5 and t.hour == 3:
        return -25.0  # coldest hour of the month, but not in an evening
    if t.day == 9 and t.hour == 20:
        return None  # Open-Meteo gaps are nulls
    return 2.0 - 0.1 * t.day


def doc(utc_offset_s: int = 19800, unit: str = "°C") -> dict:
    """Times written in the export's timezone, as Open-Meteo does."""
    times, temps = [], []
    t = datetime(2024, 12, 1)
    while t < datetime(2025, 1, 1):
        times.append((t - timedelta(seconds=19800 - utc_offset_s)).strftime("%Y-%m-%dT%H:%M"))
        temps.append(temp_at(t))
        t += timedelta(hours=1)
    return {"latitude": 34.08, "longitude": 74.8, "utc_offset_seconds": utc_offset_s,
            "timezone": "Asia/Kolkata" if utc_offset_s else "GMT",
            "hourly_units": {"time": "iso8601", "temperature_2m": unit},
            "hourly": {"time": times, "temperature_2m": temps}}


def write(path: Path, **kw) -> Path:
    path.write_text(json.dumps(doc(**kw)), encoding="utf-8")
    return path
