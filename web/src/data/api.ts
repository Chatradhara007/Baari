/**
 * Client for the Baari HTTP API (docs/contracts.md). The base URL comes from VITE_API_BASE
 * (e.g. the API Gateway URL, or http://127.0.0.1:8787 for `npm run api`). Responses are
 * checked against the contract before the UI sees them.
 */
import { WORLDS, type Source, type World } from "./telemetry";

export const API_BASE: string | undefined = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/+$/, "") || undefined;

/** The /whatif fields the UI sends. All optional in the contract; the server clamps them. */
export interface WhatifRequest {
  tempC: number;
  cutHours: number;
  adoptionPct: number;
  homes: number;
  ratedKva: number;
  seed: number;
}

/** Contract input ranges for the form (docs/contracts.md, POST /whatif). */
export const WHATIF_RANGES: Record<keyof WhatifRequest, { min: number; max: number; step: number }> = {
  tempC: { min: -15, max: 10, step: 0.5 },
  cutHours: { min: 0.5, max: 12, step: 0.5 },
  adoptionPct: { min: 0, max: 100, step: 5 },
  homes: { min: 1, max: 300, step: 1 },
  ratedKva: { min: 10, max: 1000, step: 1 },
  seed: { min: 0, max: 1_000_000, step: 1 },
};

export interface PolicyMetrics {
  peakPct: number;
  overloadMin100: number;
  overloadMin150: number;
  trips: number;
  firstTripMin: number | null;
  peakHotSpotC: number;
  lossOfLifeMin: number;
  minIndoorC: number;
  maxWaitMin: number;
  lastHomeWarmMin: number | null;
  homesNeverWarm: number;
}

/** One value per simulated minute after restoration (docs/contracts.md, `trace`). */
export interface PolicyTrace {
  tMin: number[];
  loadPct: number[];
  powerOn: boolean[];
}

export interface WhatifResponse {
  source: Source;
  scenario: Record<string, unknown>;
  elapsedMs: number;
  policies: Partial<Record<World, { metrics: PolicyMetrics; trace: PolicyTrace | null }>>;
}

function parseTrace(v: unknown): PolicyTrace | null {
  if (!isObj(v) || !Array.isArray(v.tMin) || !Array.isArray(v.loadPct)) return null;
  if (!v.tMin.every(isNum) || !v.loadPct.every(isNum) || v.tMin.length !== v.loadPct.length) return null;
  const powerOn = Array.isArray(v.powerOn) && v.powerOn.length === v.tMin.length ? v.powerOn.map(Boolean) : v.tMin.map(() => true);
  return { tMin: v.tMin as number[], loadPct: v.loadPct as number[], powerOn };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const numOrNull = (v: unknown) => v === null || isNum(v);

function isMetrics(v: unknown): v is PolicyMetrics {
  if (!isObj(v)) return false;
  const nums = ["peakPct", "overloadMin100", "overloadMin150", "trips", "peakHotSpotC", "lossOfLifeMin", "minIndoorC", "maxWaitMin", "homesNeverWarm"];
  return nums.every((k) => isNum(v[k])) && numOrNull(v.firstTripMin) && numOrNull(v.lastHomeWarmMin);
}

export function parseWhatif(raw: unknown): WhatifResponse {
  if (!isObj(raw)) throw new Error("response is not a JSON object");
  if (raw.source !== "sim" && raw.source !== "real") throw new Error("response has no valid source field");
  if (!isObj(raw.policies)) throw new Error("response has no policies");
  const policies: WhatifResponse["policies"] = {};
  for (const w of WORLDS) {
    const p = raw.policies[w];
    if (p === undefined) continue;
    if (!isObj(p) || !isMetrics(p.metrics)) throw new Error(`policies.${w}.metrics does not match the contract`);
    policies[w] = { metrics: p.metrics, trace: parseTrace(p.trace) };
  }
  if (!Object.keys(policies).length) throw new Error("response has no known policies");
  return {
    source: raw.source,
    scenario: isObj(raw.scenario) ? raw.scenario : {},
    elapsedMs: isNum(raw.elapsedMs) ? raw.elapsedMs : NaN,
    policies,
  };
}

const TIMEOUT_MS = 30_000;

/** POST /whatif. Throws an Error with a message fit to show the user. */
export async function postWhatif(req: WhatifRequest & { scenario?: string }, signal?: AbortSignal): Promise<WhatifResponse> {
  if (!API_BASE) throw new Error("VITE_API_BASE is not set: add it to web/.env.local (see web/.env.example)");
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/whatif`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    if (timeout.aborted) throw new Error(`no answer from ${API_BASE} in ${TIMEOUT_MS / 1000} s`);
    throw new Error(`cannot reach ${API_BASE} (${e instanceof Error ? e.message : String(e)})`);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Handled below: a non-JSON body is an error either way.
  }
  if (!res.ok) {
    const msg = isObj(body) && typeof body.error === "string" ? body.error : res.statusText;
    throw new Error(`HTTP ${res.status}: ${msg}`);
  }
  return parseWhatif(body);
}

/** GET /config: what the browser needs for live frames (docs/contracts.md). */
export interface LiveConfig {
  source: Source;
  region: string;
  mqttUrl: string;
  identityPoolId: string;
  clientIdPrefix: string;
  dtId: string;
  topics: { telemetry: string; event: string; status: string };
}

export function parseConfig(raw: unknown): LiveConfig {
  const str = (v: unknown, k: string) => {
    if (typeof v !== "string" || !v) throw new Error(`/config has no ${k}`);
    return v;
  };
  if (!isObj(raw)) throw new Error("/config is not a JSON object");
  if (raw.source !== "sim" && raw.source !== "real") throw new Error("/config has no valid source field");
  const t = isObj(raw.topics) ? raw.topics : {};
  return {
    source: raw.source,
    region: str(raw.region, "region"),
    mqttUrl: str(raw.mqttUrl, "mqttUrl"),
    identityPoolId: str(raw.identityPoolId, "identityPoolId"),
    clientIdPrefix: str(raw.clientIdPrefix, "clientIdPrefix"),
    dtId: str(raw.dtId, "dtId"),
    topics: { telemetry: str(t.telemetry, "topics.telemetry"), event: str(t.event, "topics.event"), status: str(t.status, "topics.status") },
  };
}

async function call(path: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  if (!API_BASE) throw new Error("VITE_API_BASE is not set: add it to web/.env.local (see web/.env.example)");
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new Error(`cannot reach ${API_BASE}${path} (${e instanceof Error ? e.message : String(e)})`);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}: ${isObj(body) && typeof body.error === "string" ? body.error : res.statusText}`);
  return body;
}

export const getConfig = async (): Promise<LiveConfig> => parseConfig(await call("/config", { method: "GET" }, 5_000));

export interface LiveStartRequest {
  scenario?: string;
  overrides?: Record<string, number>;
  worlds?: string[];
  timeScale?: number;
}

/** POST /live/start: returns the runId; progress arrives on MQTT. */
export async function postLiveStart(req: LiveStartRequest): Promise<string> {
  const body = await call("/live/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) }, 15_000);
  if (!isObj(body) || typeof body.runId !== "string") throw new Error("/live/start returned no runId");
  return body.runId;
}

/** One metric across the study's evenings: mean and 5th/95th percentiles (null when undefined). */
export interface Stat {
  mean: number | null;
  p05: number | null;
  p95: number | null;
}
/** policy -> metric -> Stat. */
export type EvidenceTable = Record<string, Record<string, Stat>>;

/** /evidence `headline`: the study's one result at one adoption level, per policy, with `line` + `caveat`. */
export interface Headline {
  adoptionPct: number;
  evenings: number;
  tripRatePct: Partial<Record<World, number>>;
  darkHomeMinMean: Partial<Record<World, number>>;
  overloadMin100Mean: Partial<Record<World, number>>;
  homesNeverHeatedMean: Partial<Record<World, number>>;
  peakHotSpotCMean: Partial<Record<World, number>>;
  tripHotSpotC: number;
  line: string;
  caveat: string;
}

const perPolicy = (v: unknown): Partial<Record<World, number>> =>
  isObj(v) ? Object.fromEntries(WORLDS.filter((w) => isNum(v[w])).map((w) => [w, v[w] as number])) : {};

function parseHeadline(h: unknown): Headline | null {
  if (!isObj(h) || typeof h.line !== "string" || typeof h.caveat !== "string") return null;
  if (!isNum(h.adoptionPct) || !isNum(h.evenings) || !isNum(h.tripHotSpotC)) return null;
  return {
    adoptionPct: h.adoptionPct,
    evenings: h.evenings,
    tripRatePct: perPolicy(h.tripRatePct),
    darkHomeMinMean: perPolicy(h.darkHomeMinMean),
    overloadMin100Mean: perPolicy(h.overloadMin100Mean),
    homesNeverHeatedMean: perPolicy(h.homesNeverHeatedMean),
    peakHotSpotCMean: perPolicy(h.peakHotSpotCMean),
    tripHotSpotC: h.tripHotSpotC,
    line: h.line,
    caveat: h.caveat,
  };
}

/** POST /restore-check (docs/contracts.md): all at once vs with Baari, and a verdict. */
export type Verdict = "trip_unless_staged" | "safe" | "trips_anyway";
export interface RestoreSide {
  trips: number;
  firstTripMin: number | null;
  peakPct: number;
  overloadMin100: number;
  darkHomeMin: number;
  heatDeliveredKwh: number;
  maxWaitMin: number;
  homesNeverHeated: number;
}
export interface RestoreCheck {
  source: Source;
  scenario: Record<string, unknown>;
  verdict: Verdict;
  allAtOnce: RestoreSide;
  withBaari: RestoreSide;
  summary: string;
}

function parseSide(v: unknown, where: string): RestoreSide {
  if (!isObj(v)) throw new Error(`/restore-check: no ${where}`);
  const keys = ["trips", "peakPct", "overloadMin100", "darkHomeMin", "heatDeliveredKwh", "maxWaitMin", "homesNeverHeated"] as const;
  for (const k of keys) if (!isNum(v[k])) throw new Error(`/restore-check: ${where}.${k} is missing`);
  if (!numOrNull(v.firstTripMin)) throw new Error(`/restore-check: ${where}.firstTripMin is not a number or null`);
  return v as unknown as RestoreSide;
}

export function parseRestoreCheck(raw: unknown): RestoreCheck {
  if (!isObj(raw)) throw new Error("/restore-check is not a JSON object");
  if (raw.source !== "sim" && raw.source !== "real") throw new Error("/restore-check has no valid source field");
  const verdict = raw.verdict;
  if (verdict !== "trip_unless_staged" && verdict !== "safe" && verdict !== "trips_anyway") throw new Error("/restore-check has no verdict");
  return {
    source: raw.source,
    scenario: isObj(raw.scenario) ? raw.scenario : {},
    verdict,
    allAtOnce: parseSide(raw.allAtOnce, "allAtOnce"),
    withBaari: parseSide(raw.withBaari, "withBaari"),
    summary: typeof raw.summary === "string" ? raw.summary : "",
  };
}

export type CheckRequest = Partial<Omit<WhatifRequest, "seed">> & { scenario?: string };

export const postRestoreCheck = async (req: CheckRequest): Promise<RestoreCheck> =>
  parseRestoreCheck(await call("/restore-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) }, 20_000));

/** GET /evidence (docs/contracts.md): the Monte Carlo study, blended and split by adoption level. */
export interface Evidence {
  source: Source;
  studyId: string;
  seeds: number;
  table: EvidenceTable;
  byAdoption: Record<string, { n: number; table: EvidenceTable }>;
  /** The study's one result at 30 % adoption, written by its aggregate step (absent on older studies). */
  headline: Headline | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function parseTable(raw: unknown, where: string): EvidenceTable {
  if (!isObj(raw)) throw new Error(`/evidence: ${where} has no table`);
  const out: EvidenceTable = {};
  for (const [policy, metrics] of Object.entries(raw)) {
    if (!isObj(metrics)) continue;
    out[policy] = {};
    for (const [m, s] of Object.entries(metrics)) {
      if (isObj(s)) out[policy][m] = { mean: num(s.mean), p05: num(s.p05), p95: num(s.p95) };
    }
  }
  return out;
}

export function parseEvidence(raw: unknown): Evidence {
  if (!isObj(raw)) throw new Error("/evidence is not a JSON object");
  if (raw.source !== "sim" && raw.source !== "real") throw new Error("/evidence has no valid source field");
  if (typeof raw.studyId !== "string" || typeof raw.seeds !== "number") throw new Error("/evidence has no studyId or seeds");
  const byAdoption: Evidence["byAdoption"] = {};
  if (isObj(raw.byAdoption)) {
    for (const [level, v] of Object.entries(raw.byAdoption)) {
      if (isObj(v) && typeof v.n === "number") byAdoption[level] = { n: v.n, table: parseTable(v.table, `byAdoption.${level}`) };
    }
  }
  const headline = parseHeadline(raw.headline);
  return { source: raw.source, studyId: raw.studyId, seeds: raw.seeds, table: parseTable(raw.table, "table"), byAdoption, headline };
}

export const getEvidence = async (): Promise<Evidence> => parseEvidence(await call("/evidence", { method: "GET" }, 20_000));

/** GET /validation (docs/contracts.md): model checks and the sensitivity sweep. */
export interface ValidationCheck {
  id: string;
  group: string;
  claim: string;
  value: unknown;
  expected: string;
  pass: boolean | null;
  reference: string;
}
export interface SensitivityCell {
  adoptionPct: number;
  homes: number;
  tripRate: Record<string, number>;
  peakPct: Record<string, number>;
}
export interface Validation {
  source: Source;
  modelVersion: string;
  passed: number;
  total: number;
  checks: ValidationCheck[];
  coldLoadPickup: { cutHours: number; restoreLoadPct: number; ratio: number }[];
  sensitivity: { seedsPerCell: number; homes: number[]; adoptions: number[]; ratedKva: number; cells: SensitivityCell[] } | null;
}

export function parseValidation(raw: unknown): Validation {
  if (!isObj(raw) || (raw.source !== "sim" && raw.source !== "real")) throw new Error("/validation has no valid source field");
  const v = raw.validation;
  if (!isObj(v) || !Array.isArray(v.checks) || !isNum(v.passed) || !isNum(v.total)) throw new Error("/validation has no checks");
  const checks = v.checks.filter(isObj).map((c) => ({
    id: String(c.id),
    group: String(c.group),
    claim: String(c.claim),
    value: c.value,
    expected: String(c.expected),
    pass: c.pass === true ? true : c.pass === false ? false : null,
    reference: String(c.reference),
  }));
  const s = raw.sensitivity;
  const sensitivity =
    isObj(s) && Array.isArray(s.cells) && Array.isArray(s.homes) && Array.isArray(s.adoptions)
      ? {
          seedsPerCell: Number(s.seedsPerCell),
          homes: s.homes.map(Number),
          adoptions: s.adoptions.map(Number),
          ratedKva: Number(s.ratedKva),
          cells: s.cells.filter(isObj) as unknown as SensitivityCell[],
        }
      : null;
  return {
    source: raw.source,
    modelVersion: String(raw.modelVersion),
    passed: v.passed,
    total: v.total,
    checks,
    coldLoadPickup: Array.isArray(v.coldLoadPickup) ? (v.coldLoadPickup.filter(isObj) as unknown as Validation["coldLoadPickup"]) : [],
    sensitivity,
  };
}

export const getValidation = async (): Promise<Validation> => parseValidation(await call("/validation", { method: "GET" }, 60_000));
