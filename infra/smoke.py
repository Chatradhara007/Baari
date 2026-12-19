"""Post-deploy smoke check for the Baari API. Standard library only.

    python infra/smoke.py https://<api-id>.execute-api.ap-south-1.amazonaws.com
    python infra/smoke.py "$API" --live      # also starts one demo live run (counts toward the run cap)

Checks the routes and the contract fields the demo depends on. Prints what it found; never prints a number it
didn't read from the API. Exit code 1 if a check fails.
"""
from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request

NEW_METRICS = ("darkHomeMin", "heatDeliveredKwh", "homesNeverHeated")


def call(api: str, method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(api.rstrip("/") + path, data=data, method=method,
                                 headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except ValueError:
            return e.code, {}


def main(argv: list[str]) -> int:
    if not argv or argv[0].startswith("-"):
        print(__doc__)
        return 2
    api, live = argv[0], "--live" in argv
    failed: list[str] = []

    def check(name: str, ok: bool, detail: str = "") -> None:
        print(f"{'ok  ' if ok else 'FAIL'} {name}{': ' + detail if detail else ''}")
        if not ok:
            failed.append(name)

    st, cfg = call(api, "GET", "/config")
    check("GET /config", st == 200, f"status {st}")

    st, w = call(api, "POST", "/whatif", {})
    m = (w.get("policies") or {}).get("baari", {}).get("metrics", {})
    check("POST /whatif", st == 200 and w.get("source") == "sim", f"status {st}, elapsedMs {w.get('elapsedMs')}")
    check("whatif has trip-cost metrics", all(k in m for k in NEW_METRICS), ", ".join(k for k in NEW_METRICS if k not in m))

    st, r = call(api, "POST", "/restore-check", {})
    check("POST /restore-check", st == 200 and "verdict" in r, f"status {st}, verdict {r.get('verdict')}")
    if r.get("summary"):
        print("     " + r["summary"])

    st, sn = call(api, "POST", "/whatif", {"scenario": "srinagar-night"})
    check("srinagar-night scenario", st == 200 and "provenance" in sn,
          f"status {st}" + (f", {sn.get('error')}" if st != 200 else f", tempC {sn['scenario']['tempC']}"))

    st, ev = call(api, "GET", "/evidence")
    check("GET /evidence", st == 200, f"status {st}, study {ev.get('studyId')}, seeds {ev.get('seeds')}")
    t = (ev.get("table") or {}).get("baari", {})
    check("study has trip-cost metrics (rerun the study if not)", all(k in t for k in NEW_METRICS))
    check("study has headline (rerun the study if not)", "headline" in ev)
    if "headline" in ev:
        print("     " + ev["headline"]["line"])
        print("     " + ev["headline"]["caveat"])

    st, _ = call(api, "GET", "/validation")
    check("GET /validation", st == 200, f"status {st}")

    if live:
        st, s = call(api, "POST", "/live/start", {"preset": "demo"})
        check("POST /live/start demo", st == 202 and "runId" in s, f"status {st}, {s}")
        if "runId" in s:
            st, run = call(api, "GET", f"/runs/{s['runId']}")
            check("GET /runs/{runId}", st == 200, f"state {run.get('state')}, timeScale {run.get('timeScale')}")

    print(f"\n{'all checks passed' if not failed else str(len(failed)) + ' failed: ' + ', '.join(failed)}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
