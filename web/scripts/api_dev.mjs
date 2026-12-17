// Local stand-in for the Baari HTTP API + IoT Core, for web development without AWS:
//   http://127.0.0.1:8787  GET /config, POST /whatif, POST /live/start   (open CORS)
//   ws://127.0.0.1:8788/mqtt  MQTT broker (no auth; /config's ws:// URL tells the web to skip SigV4)
// /whatif and /live/start run the real Lambda code (scripts/whatif_dev.py, scripts/live_dev_run.py).
//
//   npm run api                      # then VITE_API_BASE=http://127.0.0.1:8787 in web/.env.local
//   npm run api -- --autostart       # also start one run at boot (live frames without clicking)
//   npm run api -- --real-home tg-devtest   # seat a test stand-in as a "real" home (dev only)
//   env BAARI_DEV_TICK_S=0.2 ...     # faster ticks (tests)
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Aedes } from "aedes";
import { WebSocketServer, createWebSocketStream } from "ws";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? null : (process.argv[i + 1] ?? "");
};
const HTTP_PORT = Number(arg("--port") ?? 8787);
const MQTT_PORT = Number(arg("--mqtt-port") ?? 8788);
const REAL_HOME = arg("--real-home");

const broker = await Aedes.createBroker();
const wss = new WebSocketServer({ port: MQTT_PORT, path: "/mqtt" });
wss.on("connection", (ws) => broker.handle(createWebSocketStream(ws)));
const publish = (topic, payload) => broker.publish({ topic, payload: Buffer.from(JSON.stringify(payload)), qos: 0, retain: false }, () => {});

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type" };
const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json", ...CORS });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};
const readBody = (req) => new Promise((ok) => {
  let s = "";
  req.on("data", (c) => (s += c));
  req.on("end", () => ok(s));
});

function startRun(body) {
  return new Promise((ok, fail) => {
    const env = { ...process.env, ...(REAL_HOME ? { BAARI_DEV_REAL_HOME: REAL_HOME } : {}) };
    const p = spawn("python3", ["scripts/live_dev_run.py"], { cwd: root, env, stdio: ["pipe", "pipe", "pipe"] });
    let buf = "";
    let err = "";
    let runId = null;
    p.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = JSON.parse(buf.slice(0, i));
        buf = buf.slice(i + 1);
        if (line.runId) {
          runId = line.runId;
          console.log(`run ${runId} started`);
          ok(runId);
        } else publish(line.topic, line.payload);
      }
    });
    p.stderr.on("data", (c) => (err += c));
    p.on("close", (code) => {
      if (!runId) fail(new Error(err.trim().split("\n").at(-1) || `live run exited ${code}`));
      else console.log(`run ${runId} finished (${code})`);
    });
    p.stdin.end(body);
  });
}

createServer(async (req, res) => {
  const path = req.url.split("?")[0].replace(/\/+$/, "");
  if (req.method === "OPTIONS") return send(res, 204, "");
  if (req.method === "GET" && path === "/config") {
    return send(res, 200, {
      source: "sim", region: "local", iotEndpoint: `127.0.0.1:${MQTT_PORT}`, mqttUrl: `ws://127.0.0.1:${MQTT_PORT}/mqtt`,
      identityPoolId: "local-dev", clientIdPrefix: "baari-web-", dtId: "DT-07",
      topics: { telemetry: "baari/dt/{dtId}/telemetry", event: "baari/dt/{dtId}/event", status: "baari/run/{runId}/status" },
      note: "Local dev broker: no auth.",
    });
  }
  if (req.method === "POST" && path === "/whatif") {
    const p = spawn("python3", ["scripts/whatif_dev.py", "--once"], { cwd: root });
    let out = "";
    p.stdout.on("data", (c) => (out += c));
    p.on("close", () => {
      try {
        const r = JSON.parse(out);
        send(res, r.statusCode, r.body);
      } catch {
        send(res, 500, { error: "whatif failed" });
      }
    });
    p.stdin.end(await readBody(req));
    return;
  }
  if (req.method === "POST" && path === "/live/start") {
    try {
      return send(res, 202, { runId: await startRun(await readBody(req)) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }
  send(res, 404, { error: "not found" });
}).listen(HTTP_PORT, "127.0.0.1", () => {
  console.log(`local API http://127.0.0.1:${HTTP_PORT} · MQTT ws://127.0.0.1:${MQTT_PORT}/mqtt (simulated, real Lambda code)`);
  if (process.argv.includes("--autostart")) void startRun(JSON.stringify(JSON.parse(arg("--autostart-body") || "{}")));
});
