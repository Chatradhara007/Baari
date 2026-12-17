"""Speed check for the What-if lab: all four policies on one evening."""
from __future__ import annotations

import statistics
import time

from .engine import run_evening
from .feeder import Scenario


def main() -> None:
    times = []
    for seed in range(10):
        t = time.perf_counter()
        run_evening(Scenario(seed=seed))
        times.append(time.perf_counter() - t)
    print(f"run_evening, 4 policies, 80 homes, 120 min at 10 s: "
          f"median {statistics.median(times) * 1000:.0f} ms, max {max(times) * 1000:.0f} ms")


if __name__ == "__main__":
    main()
