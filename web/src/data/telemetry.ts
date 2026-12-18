/**
 * Telemetry frames as defined in docs/contracts.md (topic `baari/dt/{dtId}/telemetry`),
 * and the loader for recorded evenings in public/mock/*.json.
 *
 * Recordings are written by web/scripts/mock_live.py, which runs the real live Lambda.
 * They are simulated (`source: "sim"`). Never hand-edit them.
 */

export type Source = "sim" | "real";
export type World = "uncontrolled" | "stagger" | "roundrobin" | "baari";
export const WORLDS: readonly World[] = ["uncontrolled", "stagger", "roundrobin", "baari"];

export interface HomeState {
  id: string;
  tIn: number;
  heaterOn: boolean;
  /** Thermostat is calling for heat. */
  want: boolean;
  /** Modelled voltage at this home (null while the power is out). */
  voltV: number | null;
  /** null for policies that never hand out turns (uncontrolled, stagger, roundrobin). */
  granted: boolean | null;
  /** Place in Baari's waiting line, 1 = next; null when not waiting and outside Baari. */
  queuePos: number | null;
  source: Source | "telegram";
}

export interface TelemetryFrame {
  ts: string;
  seq: number;
  runId: string;
  source: Source;
  world: World;
  simMin: number;
  loadKva: number;
  ratedKva: number;
  loadPct: number;
  ambientC: number;
  topOilC: number;
  hotSpotC: number;
  powerOn: boolean;
  /** Modelled LV voltage at the transformer (null while the power is out). Never a measurement. */
  voltageV: number | null;
  ratedV: number;
  voltageSource: "modelled";
  homes: HomeState[];
}

/** Event types from `baari/dt/{dtId}/event` (docs/contracts.md). */
export type EventType = "power_cut" | "power_restored" | "trip" | "grant" | "revoke" | "served";
const EVENT_TYPES: readonly EventType[] = ["power_cut", "power_restored", "trip", "grant", "revoke", "served"];

export interface SimEvent {
  world: World;
  simMin: number;
  type: EventType;
  homeId?: string;
  reason?: string;
}

export function isSimEvent(v: unknown): v is SimEvent {
  return (
    isObj(v) &&
    isWorld(v.world) &&
    isNum(v.simMin) &&
    EVENT_TYPES.includes(v.type as EventType) &&
    (v.homeId === undefined || isStr(v.homeId)) &&
    (v.reason === undefined || isStr(v.reason))
  );
}

/** One recorded live run, as written by web/scripts/mock_live.py. */
export interface Recording {
  source: Source;
  runId: string;
  dtId: string;
  scenario: Record<string, unknown>;
  worlds: World[];
  /** Frames per world, sorted by simMin. */
  frames: Partial<Record<World, TelemetryFrame[]>>;
  /** Events per world, sorted by simMin. Empty when the file has none. */
  events: Partial<Record<World, SimEvent[]>>;
  /** Last simMin over all worlds. */
  durationMin: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isWorld = (v: unknown): v is World => WORLDS.includes(v as World);
const isSource = (v: unknown): v is Source => v === "sim" || v === "real";

export function isHomeState(v: unknown): v is HomeState {
  return (
    isObj(v) &&
    isStr(v.id) &&
    isNum(v.tIn) &&
    isBool(v.heaterOn) &&
    isBool(v.want) &&
    (v.voltV === null || isNum(v.voltV)) &&
    (v.granted === null || isBool(v.granted)) &&
    (v.queuePos === null || isNum(v.queuePos)) &&
    (isSource(v.source) || v.source === "telegram")
  );
}

/** Runtime check of one frame against the contract. */
export function isTelemetryFrame(v: unknown): v is TelemetryFrame {
  return (
    isObj(v) &&
    isStr(v.ts) &&
    isNum(v.seq) &&
    isStr(v.runId) &&
    isSource(v.source) &&
    isWorld(v.world) &&
    isNum(v.simMin) &&
    isNum(v.loadKva) &&
    isNum(v.ratedKva) &&
    isNum(v.loadPct) &&
    isNum(v.ambientC) &&
    isNum(v.topOilC) &&
    isNum(v.hotSpotC) &&
    isBool(v.powerOn) &&
    (v.voltageV === null || isNum(v.voltageV)) &&
    isNum(v.ratedV) &&
    v.voltageSource === "modelled" &&
    Array.isArray(v.homes) &&
    v.homes.every(isHomeState)
  );
}

/** Builds a Recording from the raw file. Throws with the first bad frame index. */
export function parseRecording(raw: unknown): Recording {
  if (!isObj(raw) || !Array.isArray(raw.telemetry)) throw new Error("recording has no telemetry array");
  if (!isSource(raw.source)) throw new Error("recording has no valid source field");
  const frames: Partial<Record<World, TelemetryFrame[]>> = {};
  raw.telemetry.forEach((f, i) => {
    if (!isTelemetryFrame(f)) throw new Error(`telemetry[${i}] does not match the contract frame`);
    (frames[f.world] ??= []).push(f);
  });
  let durationMin = 0;
  for (const list of Object.values(frames)) {
    list.sort((a, b) => a.simMin - b.simMin);
    durationMin = Math.max(durationMin, list[list.length - 1].simMin);
  }
  const worlds = WORLDS.filter((w) => frames[w]);
  const events: Recording["events"] = {};
  (Array.isArray(raw.events) ? raw.events : []).forEach((e, i) => {
    if (!isSimEvent(e)) throw new Error(`events[${i}] does not match the contract event`);
    (events[e.world] ??= []).push(e);
  });
  for (const list of Object.values(events)) list.sort((a, b) => a.simMin - b.simMin);
  return {
    source: raw.source,
    runId: isStr(raw.runId) ? raw.runId : "unknown",
    dtId: isStr(raw.dtId) ? raw.dtId : "unknown",
    scenario: isObj(raw.scenario) ? raw.scenario : {},
    worlds,
    frames,
    events,
    durationMin,
  };
}

const MOCK_BASE = `${import.meta.env.BASE_URL}mock/`;

/** Names of the recordings in public/mock (from index.json, written by the generator). */
export async function listMocks(): Promise<string[]> {
  const res = await fetch(`${MOCK_BASE}index.json`);
  if (!res.ok) throw new Error(`mock index: HTTP ${res.status}`);
  const body: unknown = await res.json();
  if (!isObj(body) || !Array.isArray(body.recordings)) throw new Error("mock index has no recordings");
  return body.recordings.filter(isStr);
}

export async function loadMock(name: string): Promise<Recording> {
  const res = await fetch(`${MOCK_BASE}${encodeURIComponent(name)}.json`);
  if (!res.ok) throw new Error(`mock ${name}: HTTP ${res.status}`);
  return parseRecording(await res.json());
}

/** Latest frame at or before simMin t (binary search). Null before the first frame. */
export function frameAt(frames: readonly TelemetryFrame[] | undefined, t: number): TelemetryFrame | null {
  if (!frames?.length || t < frames[0].simMin) return null;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].simMin <= t) lo = mid;
    else hi = mid - 1;
  }
  return frames[lo];
}

/** First event at or after simMin t that matches, or null. */
export function nextEvent(events: readonly SimEvent[] | undefined, t: number, match: (e: SimEvent) => boolean): SimEvent | null {
  return events?.find((e) => e.simMin >= t && match(e)) ?? null;
}

/** Last event at or before simMin t that matches, or null. */
export function lastEvent(events: readonly SimEvent[] | undefined, t: number, match: (e: SimEvent) => boolean): SimEvent | null {
  if (!events) return null;
  for (let i = events.length - 1; i >= 0; i--) if (events[i].simMin <= t && match(events[i])) return events[i];
  return null;
}
