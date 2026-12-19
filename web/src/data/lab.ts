/**
 * Client for the lab page: POST /whatif with the hardware-protocol fields and the `events` and
 * `homeFrames` switches (docs/contracts.md, "Hardware protocol fields"). Every number the lab shows
 * comes from this response; nothing is computed or typed in the browser except the playback clock.
 */
import { API_BASE } from "./api";

export const LAB_POLICIES = ["uncontrolled", "baari", "baari_fallback"] as const;
export type LabPolicy = (typeof LAB_POLICIES)[number];

export interface LabRequest {
  homes: number;
  ratedKva: number;
  tempC: number;
  cutHours: number;
  adoptionPct: number;
  priorityHomes: number;
  seed: number;
  recloseAfterMin: number | null;
  poleOfflineAtMin: number | null;
  poleBackAtMin: number | null;
}

export interface LabEvent {
  type: string;
  tMin: number;
  homeId?: string | null;
  reason?: string;
  [k: string]: unknown;
}

export interface LabMetrics {
  trips: number;
  firstTripMin: number | null;
  peakPct: number;
  overloadMin100: number;
  peakHotSpotC: number;
  maxWaitMin: number;
  meanWaitMin: number;
  jainWait: number;
  homesNeverHeated: number;
  heatDeliveredKwh: number;
  p0Homes: number;
  p0StartMin: number | null;
  p0DarkMin: number | null;
}

export interface HomeFrames {
  ids: string[];
  p0: number[];
  controlled: boolean[];
  /** One string per simulated minute, one character per home: d dark, h heater on, w waiting, o off; upper case = P0 device powered. */
  state: string[];
  /** Waiting homes by index, next first, per minute; null for policies without turns. */
  queue: number[][] | null;
}

export interface LabRun {
  trace: { tMin: number[]; loadPct: number[]; powerOn: boolean[]; heatersOn: number[] };
  metrics: LabMetrics;
  events: LabEvent[];
  homeFrames: HomeFrames;
}

export interface LabResponse {
  source: "sim" | "real";
  scenario: Record<string, unknown>;
  elapsedMs: number;
  policies: Record<LabPolicy, LabRun>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const METRIC_KEYS = ["trips", "peakPct", "overloadMin100", "peakHotSpotC", "maxWaitMin", "meanWaitMin", "jainWait",
  "homesNeverHeated", "heatDeliveredKwh", "p0Homes"] as const;

export function parseLab(raw: unknown): LabResponse {
  if (!isObj(raw)) throw new Error("response is not a JSON object");
  if (raw.source !== "sim" && raw.source !== "real") throw new Error("response has no valid source field");
  if (!isObj(raw.policies)) throw new Error("response has no policies");
  const policies = {} as Record<LabPolicy, LabRun>;
  for (const p of LAB_POLICIES) {
    const r = raw.policies[p];
    if (!isObj(r) || !isObj(r.metrics) || !isObj(r.trace)) {
      throw new Error(`the API did not return ${p}: it predates the lab (needs the 19 Dec protocol fields)`);
    }
    if (!isObj(r.homeFrames) || !Array.isArray(r.events)) {
      throw new Error("the API returned no homeFrames or events: it predates the lab (needs the 19 Dec protocol fields)");
    }
    const m = r.metrics;
    if (!METRIC_KEYS.every((k) => isNum(m[k]))) throw new Error(`policies.${p}.metrics does not match the contract`);
    const t = r.trace;
    const hf = r.homeFrames;
    if (!Array.isArray(t.loadPct) || !Array.isArray(hf.state) || !Array.isArray(hf.ids)) {
      throw new Error(`policies.${p} trace or homeFrames does not match the contract`);
    }
    policies[p] = {
      trace: {
        tMin: t.tMin as number[],
        loadPct: t.loadPct as number[],
        powerOn: (t.powerOn as boolean[]) ?? [],
        heatersOn: (t.heatersOn as number[]) ?? [],
      },
      metrics: m as unknown as LabMetrics,
      events: r.events as LabEvent[],
      homeFrames: hf as unknown as HomeFrames,
    };
  }
  return { source: raw.source, scenario: isObj(raw.scenario) ? raw.scenario : {}, elapsedMs: isNum(raw.elapsedMs) ? raw.elapsedMs : NaN, policies };
}

/** POST /whatif for the lab. Throws an Error with a message fit to show the user. */
export async function postLab(req: LabRequest, signal?: AbortSignal): Promise<LabResponse> {
  if (!API_BASE) throw new Error("VITE_API_BASE is not set: add it to web/.env.local (see web/.env.example)");
  const timeout = AbortSignal.timeout(30_000);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/whatif`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...req, policies: LAB_POLICIES, events: true, homeFrames: true }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    if (timeout.aborted) throw new Error(`no answer from ${API_BASE} in 30 s`);
    throw new Error(`cannot reach ${API_BASE} (${e instanceof Error ? e.message : String(e)})`);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // A non-JSON body is an error either way.
  }
  if (!res.ok) {
    const msg = isObj(body) && typeof body.error === "string" ? body.error : res.statusText;
    throw new Error(`HTTP ${res.status}: ${msg}`);
  }
  return parseLab(body);
}
