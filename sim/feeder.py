"""Scenario definition and seeded generation of one simulated street (one DT and its homes)."""
from __future__ import annotations

import math

from dataclasses import asdict, dataclass, field, replace

import numpy as np

from .home import ThermalParams
from .transformer import SERVICE_OHM_RANGE

HEATER_SIZES_KW = np.array([1.0, 1.5, 2.0])
# A registered priority (P0) device, such as a home oxygen concentrator: about 300 W, always wanted (assumed).
P0_KW = 0.3


@dataclass(frozen=True)
class Scenario:
    """Inputs for one simulated evening. Field names match the /whatif request (camelCase there)."""

    temp_c: float = -3.0
    cut_hours: float = 3.0
    adoption_pct: float = 100.0
    ignore_pct: float = 0.0
    heater_mix: tuple[float, float, float] = (0.3, 0.5, 0.2)
    homes: int = 80
    rated_kva: float = 100.0
    seed: int = 7
    horizon_min: float = 120.0
    dt_s: float = 10.0
    pre_cut_load_pct: float = 80.0
    reclose_after_min: float | None = None  # None: a tripped DT stays dark for the horizon (the study's assumption)
    priority_homes: int = 0                 # homes with a registered P0 device (oxygen concentrator)
    pole_offline_at_min: float | None = None  # the pole unit falls silent at this minute (None: never)
    pole_back_at_min: float | None = None     # and speaks again at this minute (None: stays silent)

    def clamped(self) -> "Scenario":
        mix = np.clip(np.asarray(self.heater_mix, dtype=float), 0.0, None)
        if mix.sum() <= 0:
            mix = np.array([0.3, 0.5, 0.2])
        mix = mix / mix.sum()
        off = None if self.pole_offline_at_min is None else float(np.clip(self.pole_offline_at_min, 0.0, 480.0))
        back = None
        if off is not None and self.pole_back_at_min is not None:
            back = float(np.clip(self.pole_back_at_min, off, 480.0))
        return Scenario(
            temp_c=float(np.clip(self.temp_c, -15.0, 10.0)),
            cut_hours=float(np.clip(self.cut_hours, 0.5, 12.0)),
            adoption_pct=float(np.clip(self.adoption_pct, 0.0, 100.0)),
            ignore_pct=float(np.clip(self.ignore_pct, 0.0, 100.0)),
            heater_mix=(float(mix[0]), float(mix[1]), float(mix[2])),
            homes=int(np.clip(self.homes, 1, 300)),
            rated_kva=float(np.clip(self.rated_kva, 10.0, 1000.0)),
            seed=int(self.seed),
            horizon_min=float(np.clip(self.horizon_min, 10.0, 480.0)),
            dt_s=float(np.clip(self.dt_s, 1.0, 60.0)),
            pre_cut_load_pct=float(np.clip(self.pre_cut_load_pct, 0.0, 150.0)),
            reclose_after_min=None if self.reclose_after_min is None else float(np.clip(self.reclose_after_min, 1.0, 480.0)),
            priority_homes=int(np.clip(self.priority_homes, 0, int(np.clip(self.homes, 1, 300)))),
            pole_offline_at_min=off,
            pole_back_at_min=back,
        )

    def to_api(self) -> dict:
        d = asdict(self)
        return {
            "tempC": d["temp_c"],
            "cutHours": d["cut_hours"],
            "adoptionPct": d["adoption_pct"],
            "ignorePct": d["ignore_pct"],
            "heaterMix": list(d["heater_mix"]),
            "homes": d["homes"],
            "ratedKva": d["rated_kva"],
            "seed": d["seed"],
            "horizonMin": d["horizon_min"],
            "recloseAfterMin": d["reclose_after_min"],
            "priorityHomes": d["priority_homes"],
            "poleOfflineAtMin": d["pole_offline_at_min"],
            "poleBackAtMin": d["pole_back_at_min"],
        }

    @staticmethod
    def from_api(body: dict) -> "Scenario":
        """Parse API input. Raises ValueError on anything that isn't a finite number (NaN and
        infinity would otherwise slip through np.clip and produce invalid JSON), a seed outside
        0..2**32-1, or a heaterMix that isn't a list of three numbers."""
        base = Scenario()

        def num(key: str, default: float) -> float:
            v = body.get(key, default)
            if isinstance(v, bool) or not isinstance(v, (int, float, str)):
                raise ValueError(f"{key} must be a number")
            f = float(v)
            if not math.isfinite(f):
                raise ValueError(f"{key} must be a finite number")
            return f

        mix = body.get("heaterMix", base.heater_mix)
        if not isinstance(mix, (list, tuple)) or len(mix) != 3:
            raise ValueError("heaterMix must be a list of three numbers")
        mix_f = tuple(float(x) for x in mix)
        if not all(math.isfinite(x) for x in mix_f):
            raise ValueError("heaterMix must be finite numbers")
        reclose = body.get("recloseAfterMin")
        reclose_f = None if reclose is None else num("recloseAfterMin", 0.0)
        off = body.get("poleOfflineAtMin")
        off_f = None if off is None else num("poleOfflineAtMin", 0.0)
        back = body.get("poleBackAtMin")
        back_f = None if back is None else num("poleBackAtMin", 0.0)
        prio = num("priorityHomes", base.priority_homes)
        if prio != int(prio):
            raise ValueError("priorityHomes must be a whole number")
        seed = num("seed", base.seed)
        if seed != int(seed) or not 0 <= seed < 2**32:
            raise ValueError("seed must be a whole number from 0 to 4294967295")
        return Scenario(
            temp_c=num("tempC", base.temp_c),
            cut_hours=num("cutHours", base.cut_hours),
            adoption_pct=num("adoptionPct", base.adoption_pct),
            ignore_pct=num("ignorePct", base.ignore_pct),
            heater_mix=mix_f,  # type: ignore[arg-type]
            homes=int(num("homes", base.homes)),
            rated_kva=num("ratedKva", base.rated_kva),
            seed=int(seed),
            horizon_min=num("horizonMin", base.horizon_min),
            reclose_after_min=reclose_f,
            priority_homes=int(prio),
            pole_offline_at_min=off_f,
            pole_back_at_min=back_f,
        ).clamped()


@dataclass
class Street:
    """One DT and its homes. Arrays are indexed by home."""

    ids: list[str]
    heater_kw: np.ndarray
    thermal: ThermalParams
    comfort_lo: np.ndarray
    comfort_hi: np.ndarray
    base_kw_mean: np.ndarray
    controlled: np.ndarray       # adopted Baari (follows grants)
    ignorer: np.ndarray          # adopted but ignores grants
    x_at_cut: np.ndarray         # (n, 2) air and mass temperature when the power went out
    wants_at_cut: np.ndarray
    stagger_delay_min: np.ndarray
    base_kw_noise: np.ndarray = field(repr=False)  # (steps, homes), added to base_kw_mean
    sources: list[str] | None = None              # "sim" or "real" (a Telegram home); None = all sim
    priority_c: np.ndarray | None = None          # extra degC of priority (a real home said /cold)
    p0: np.ndarray | None = None                  # home has a registered P0 device; None = no P0 homes

    def source(self, i: int) -> str:
        return "sim" if self.sources is None else self.sources[i]

    @property
    def n(self) -> int:
        return len(self.ids)


def generate_street(sc: Scenario) -> Street:
    """Deterministic for a given scenario (including seed)."""
    rng = np.random.default_rng(sc.seed)
    n = sc.homes
    heater_kw = rng.choice(HEATER_SIZES_KW, size=n, p=np.asarray(sc.heater_mix))
    # Labelled assumptions, see home.py.
    ua = rng.uniform(0.025, 0.040, n)
    thermal = ThermalParams(
        ua=ua,
        ca=rng.uniform(0.04, 0.07, n),
        hm=rng.uniform(0.08, 0.15, n),
        cm=ua * rng.uniform(4.0, 8.0, n),
    )
    lo = rng.choice(np.array([16.0, 17.0, 18.0, 19.0, 20.0]), size=n)
    hi = lo + 2.0
    base_mean = rng.uniform(0.3, 0.5, n)
    adopt = rng.random(n) < sc.adoption_pct / 100.0
    ignorer = adopt & (rng.random(n) < sc.ignore_pct / 100.0)
    t_air = rng.uniform(lo, hi)
    x_cut = np.stack((t_air, t_air - rng.uniform(0.5, 2.0, n)), axis=1)
    wants = rng.random(n) < 0.6
    delay = rng.uniform(0.0, 10.0, n)
    steps = int(round(sc.horizon_min * 60.0 / sc.dt_s))
    noise = rng.normal(0.0, 0.05, size=(steps, n))
    return Street(
        ids=[f"h{i:03d}" for i in range(n)],
        heater_kw=heater_kw,
        thermal=thermal,
        comfort_lo=lo,
        comfort_hi=hi,
        base_kw_mean=base_mean,
        controlled=adopt,
        ignorer=ignorer,
        x_at_cut=x_cut,
        wants_at_cut=wants,
        stagger_delay_min=delay,
        base_kw_noise=noise,
        p0=priority_mask(n, sc.priority_homes),
    )


def priority_mask(n: int, k: int) -> np.ndarray | None:
    """Which homes register a P0 device: k homes spread evenly along the street (no random draw, so the
    street is the same with or without them). None when k is 0."""
    k = int(np.clip(k, 0, n))
    if k == 0:
        return None
    mask = np.zeros(n, dtype=bool)
    mask[((np.arange(k) + 0.5) * n / k).astype(int)] = True
    return mask


def line_params(sc: Scenario, n: int) -> tuple[np.ndarray, np.ndarray]:
    """(position along the distributor 0..1, service-line ohms) per home, for the voltage model.

    Homes stand in id order from the transformer outwards. Service lines come from their own seeded stream,
    so adding the voltage model never changes the street."""
    pos = (np.arange(n) + 0.5) / n
    ohm = np.random.default_rng([0x766F, int(sc.seed)]).uniform(*SERVICE_OHM_RANGE, size=n)
    return pos, ohm


MAX_REAL_HOMES = 40


def with_real_homes(street: Street, real: list[dict]) -> Street:
    """Seat Telegram homes in the first places of the simulated street.

    Each entry: {"homeId": str, "comfortLo": float, "cold": bool}. A real home keeps the
    simulated room physics of the place it takes (we can't measure a judge's room), but uses
    the comfort band its person chose, always follows Baari, and is labelled `source: "real"`.
    """
    real = real[:min(MAX_REAL_HOMES, street.n)]
    if not real:
        return street
    ids = list(street.ids)
    sources = ["sim"] * street.n
    lo = street.comfort_lo.copy()
    controlled = street.controlled.copy()
    ignorer = street.ignorer.copy()
    prio = np.zeros(street.n)
    for i, h in enumerate(real):
        ids[i] = str(h["homeId"])
        sources[i] = "real"
        lo[i] = float(np.clip(float(h.get("comfortLo", 18.0)), 14.0, 22.0))
        controlled[i] = True
        ignorer[i] = False
        prio[i] = 2.0 if h.get("cold") else 0.0
    return replace(street, ids=ids, sources=sources, comfort_lo=lo, comfort_hi=lo + 2.0,
                   controlled=controlled, ignorer=ignorer, priority_c=prio)
