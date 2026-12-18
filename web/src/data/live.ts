/**
 * Live frames over MQTT (AWS IoT Core). Loaded lazily (dynamic import) so the replay-only
 * page stays small.
 *
 * wss:// (AWS): guest credentials from the Cognito identity pool in /config, then a SigV4
 * presigned URL for service "iotdevicegateway". IoT wants X-Amz-Security-Token appended
 * after signing, not signed. ws:// (local dev broker, `npm run api`): no auth.
 */
import { Sha256 } from "@aws-crypto/sha256-js";
import { fromCognitoIdentityPool } from "@aws-sdk/credential-providers";
import { SignatureV4 } from "@smithy/signature-v4";
import mqtt, { type MqttClient } from "mqtt";
import type { LiveConfig } from "./api";

export interface RunStatus {
  runId: string;
  state: "cut" | "restoring" | "done" | "error";
  simMin: number;
  totalMin: number;
  timeScale: number;
}

export interface LiveHandlers {
  onTelemetry: (msg: unknown) => void;
  onEvent: (msg: unknown) => void;
  onStatus: (s: RunStatus) => void;
  onConnection: (state: "connected" | "offline" | "error", detail?: string) => void;
}

export interface LiveConnection {
  watchRun: (runId: string) => void;
  close: () => void;
}

const PRESIGN_S = 900;
const RESIGN_MS = 10 * 60_000;

async function signedUrl(cfg: LiveConfig, creds: ReturnType<typeof fromCognitoIdentityPool>): Promise<string> {
  const url = new URL(cfg.mqttUrl);
  const c = await creds();
  const signer = new SignatureV4({
    credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
    region: cfg.region,
    service: "iotdevicegateway",
    sha256: Sha256,
  });
  const req = await signer.presign(
    { method: "GET", protocol: "wss:", hostname: url.hostname, path: url.pathname, headers: { host: url.hostname }, query: {} },
    { expiresIn: PRESIGN_S },
  );
  const q = new URLSearchParams(req.query as Record<string, string>);
  if (c.sessionToken) q.set("X-Amz-Security-Token", c.sessionToken);
  return `wss://${url.hostname}${url.pathname}?${q.toString()}`;
}

const isStatus = (v: unknown): v is RunStatus =>
  typeof v === "object" && v !== null && typeof (v as RunStatus).runId === "string" && typeof (v as RunStatus).state === "string";

export async function connectLive(cfg: LiveConfig, h: LiveHandlers): Promise<LiveConnection> {
  const local = cfg.mqttUrl.startsWith("ws://");
  const creds = local ? null : fromCognitoIdentityPool({ identityPoolId: cfg.identityPoolId, clientConfig: { region: cfg.region } });
  let url = creds ? await signedUrl(cfg, creds) : cfg.mqttUrl;
  // Keep a fresh signature ready for reconnects (transformWsUrl must be synchronous).
  const resign = creds ? setInterval(() => void signedUrl(cfg, creds).then((u) => (url = u)), RESIGN_MS) : 0;

  const topics = {
    telemetry: cfg.topics.telemetry.replace("{dtId}", cfg.dtId),
    event: cfg.topics.event.replace("{dtId}", cfg.dtId),
  };
  const statusTopic = (runId: string) => cfg.topics.status.replace("{runId}", runId);
  const watched = new Set<string>();

  const client: MqttClient = mqtt.connect(url, {
    clientId: `${cfg.clientIdPrefix}${Math.random().toString(36).slice(2, 10)}`,
    protocolVersion: 4,
    clean: true,
    reconnectPeriod: 2000,
    connectTimeout: 5000,
    transformWsUrl: () => url,
  });
  client.on("connect", () => {
    client.subscribe([topics.telemetry, topics.event, ...[...watched].map(statusTopic)], { qos: 0 }, (err) =>
      err ? h.onConnection("error", `subscribe: ${err.message}`) : h.onConnection("connected"),
    );
  });
  client.on("offline", () => h.onConnection("offline"));
  client.on("error", (e) => h.onConnection("error", e.message));
  client.on("message", (topic, payload) => {
    let msg: unknown;
    try {
      msg = JSON.parse(payload.toString());
    } catch {
      return; // not JSON: not ours
    }
    if (topic === topics.telemetry) h.onTelemetry(msg);
    else if (topic === topics.event) h.onEvent(msg);
    else if (isStatus(msg)) h.onStatus(msg);
  });

  return {
    watchRun: (runId) => {
      watched.add(runId);
      if (client.connected) client.subscribe(statusTopic(runId), { qos: 0 });
    },
    close: () => {
      clearInterval(resign);
      client.end(true);
    },
  };
}
