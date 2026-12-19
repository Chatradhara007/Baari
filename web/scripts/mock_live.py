"""Records a simulated live evening into web/public/mock/ for the street to replay.

It drives the real live Lambda (lambdas/live/live.py: build_request, init, tick) with a
publish function that captures messages instead of sending them to IoT Core. So every frame
has the exact shape of `baari/dt/{dtId}/telemetry` in docs/contracts.md. Never hand-edit
the output: run this again instead.

    python web/scripts/mock_live.py                 # writes live.json and index.json
    python web/scripts/mock_live.py --name cold --tempC -10 --cutHours 6
    npm run mock -- --name street12 --homes 12 --ratedKva 15 --worlds uncontrolled,stagger,roundrobin,baari

Output is deterministic: runId comes from the name and `ts` from the simulated clock.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from lambdas.live import live  # noqa: E402

OUT = ROOT / "web" / "public" / "mock"
EPOCH = datetime(2026, 12, 18, 13, 0, tzinfo=timezone.utc)  # recording start; only labels `ts`


def record(name: str, overrides: dict, worlds: list[str], time_scale: float) -> dict:
    req = live.build_request({"scenario": "default", "overrides": overrides,
                              "worlds": worlds, "timeScale": time_scale})
    req["runId"] = f"r-mock-{name}"
    req["realHomes"] = []
    msgs: dict[str, list[dict]] = {"telemetry": [], "event": [], "status": []}
    clock = {"t": EPOCH}

    def publish(topic: str, payload: dict) -> None:
        msgs[topic.rsplit("/", 1)[1]].append(payload)

    live._now = lambda: clock["t"].isoformat(timespec="milliseconds").replace("+00:00", "Z")
    state = live.init(req)
    while not state["done"]:
        state = live.tick(state, publish=publish)
        clock["t"] += timedelta(seconds=req["tickSeconds"])
    return {
        "source": "sim",
        "generatedBy": "web/scripts/mock_live.py",
        "runId": req["runId"], "dtId": req["dtId"], "scenario": req["scenario"],
        "worlds": req["worlds"], "timeScale": req["timeScale"],
        "telemetry": msgs["telemetry"], "events": msgs["event"], "status": msgs["status"],
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="live")
    ap.add_argument("--worlds", default="uncontrolled,baari")
    # 60x: one telemetry frame per simulated minute keeps the file small.
    ap.add_argument("--timeScale", type=float, default=60.0)
    for key in ("tempC", "cutHours", "adoptionPct", "ignorePct", "seed", "homes", "ratedKva", "recloseAfterMin"):
        ap.add_argument(f"--{key}", type=float)
    args = ap.parse_args()
    overrides = {k: v for k, v in vars(args).items()
                 if k not in ("name", "worlds", "timeScale") and v is not None}

    rec = record(args.name, overrides, args.worlds.split(","), args.timeScale)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{args.name}.json").write_text(json.dumps(rec, separators=(",", ":")) + "\n")
    index = sorted(p.stem for p in OUT.glob("*.json") if p.stem != "index")
    (OUT / "index.json").write_text(json.dumps({"source": "sim", "recordings": index}) + "\n")
    print(f"wrote {OUT / (args.name + '.json')}: {len(rec['telemetry'])} frames, {len(rec['events'])} events",
          file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
