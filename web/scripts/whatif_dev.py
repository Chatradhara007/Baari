"""Local POST /whatif for web development: serves the real Lambda handler
(lambdas/whatif/whatif.py) on http://127.0.0.1:8787 with open CORS, like API Gateway.

    npm run api          # then VITE_API_BASE=http://127.0.0.1:8787 in web/.env.local
"""
from __future__ import annotations

import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from lambdas.whatif import whatif  # noqa: E402

CORS = {"access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type"}


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, headers: dict, body: str = "") -> None:
        self.send_response(status)
        for k, v in {**headers, **CORS}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body.encode())

    def do_OPTIONS(self) -> None:  # noqa: N802 (http.server naming)
        self._send(204, {})

    def do_POST(self) -> None:  # noqa: N802
        if self.path.rstrip("/") != "/whatif":
            self._send(404, {"content-type": "application/json"}, json.dumps({"error": "not found"}))
            return
        raw = self.rfile.read(int(self.headers.get("content-length") or 0)).decode()
        res = whatif.handler({"body": raw})
        self._send(res["statusCode"], res["headers"], res["body"])


if __name__ == "__main__":
    if sys.argv[1:] == ["--once"]:  # one request: body on stdin, Lambda result JSON on stdout
        print(json.dumps(whatif.handler({"body": sys.stdin.read()})))
        raise SystemExit(0)
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8787
    print(f"POST http://127.0.0.1:{port}/whatif (simulated, real handler)", file=sys.stderr)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
