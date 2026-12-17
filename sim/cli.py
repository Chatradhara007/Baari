"""Command line entry points. Mocks for the web are generated here, never typed by hand.

    python -m sim.cli whatif [--tempC -5 --cutHours 4 ...]   # prints a /whatif response
    python -m sim.cli summary                                 # prints a metrics table
"""
from __future__ import annotations

import argparse
import json
import sys

from .engine import run_evening
from .feeder import Scenario


def _scenario(argv: list[str]) -> Scenario:
    ap = argparse.ArgumentParser()
    for name in ("tempC", "cutHours", "adoptionPct", "ignorePct", "ratedKva", "horizonMin"):
        ap.add_argument(f"--{name}", type=float)
    ap.add_argument("--homes", type=int)
    ap.add_argument("--seed", type=int)
    args = {k: v for k, v in vars(ap.parse_args(argv)).items() if v is not None}
    return Scenario.from_api(args)


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    cmd = argv.pop(0) if argv else "summary"
    res = run_evening(_scenario(argv))
    if cmd == "whatif":
        json.dump(res, sys.stdout, separators=(",", ":"))
        sys.stdout.write("\n")
    elif cmd == "summary":
        keys = ("peakPct", "trips", "firstTripMin", "minIndoorC", "degreeMinBelowComfort", "maxWaitMin")
        print(f"simulated evening {res['scenario']}  ({res['elapsedMs']} ms)")
        print(f"{'policy':<13}" + "".join(f"{k:>22}" for k in keys))
        for name, r in res["policies"].items():
            print(f"{name:<13}" + "".join(f"{str(r['metrics'][k]):>22}" for k in keys))
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
