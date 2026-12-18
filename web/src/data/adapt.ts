/**
 * Maps contract frames (docs/contracts.md, `baari/dt/{dtId}/telemetry` + events) to what the
 * street and its cards read. This is the only place that knows contract field names.
 *
 *   simMin -> t, tIn -> roomC, heaterOn -> on, queuePos (null outside Baari),
 *   tripped = powerOn === false, or a trip event at or before t (not followed by a re-close).
 *   voltageV / voltV are modelled, never measured: the UI labels them "modelled".
 */
import { lastEvent, type Recording, type SimEvent, type Source, type TelemetryFrame, type World } from "./telemetry";

export interface StreetHome {
  id: string;
  on: boolean;
  roomC: number;
  want: boolean;
  /** Place in Baari's line, 1 = next. Always null outside Baari. */
  queuePos: number | null;
  voltV: number | null;
  source: Source | "telegram";
}

export interface StreetFrame {
  t: number;
  world: World;
  source: Source;
  loadPct: number;
  loadKva: number;
  ratedKva: number;
  hotSpotC: number;
  topOilC: number;
  voltageV: number | null;
  ratedV: number;
  voltageSource: "modelled";
  powerOn: boolean;
  tripped: boolean;
  /** simMin of the trip in effect, if tripped by a trip event. */
  tripAt: number | null;
  homes: StreetHome[];
}

export interface StreetRecording {
  source: Source;
  runId: string;
  dtId: string;
  /** The scenario the engine ran (contract /whatif field names, after clamping). */
  scenario: Record<string, unknown>;
  worlds: World[];
  frames: Partial<Record<World, StreetFrame[]>>;
  events: Partial<Record<World, SimEvent[]>>;
  durationMin: number;
}

export function adaptFrame(f: TelemetryFrame, events: readonly SimEvent[] | undefined): StreetFrame {
  const last = lastEvent(events, f.simMin, (e) => e.type === "trip" || e.type === "power_restored");
  const tripAt = last?.type === "trip" ? last.simMin : null;
  return {
    t: f.simMin,
    world: f.world,
    source: f.source,
    loadPct: f.loadPct,
    loadKva: f.loadKva,
    ratedKva: f.ratedKva,
    hotSpotC: f.hotSpotC,
    topOilC: f.topOilC,
    voltageV: f.voltageV,
    ratedV: f.ratedV,
    voltageSource: f.voltageSource,
    powerOn: f.powerOn,
    tripped: !f.powerOn || tripAt !== null,
    tripAt,
    homes: f.homes.map((h) => ({
      id: h.id,
      on: h.heaterOn,
      roomC: h.tIn,
      want: h.want,
      queuePos: f.world === "baari" ? h.queuePos : null,
      voltV: h.voltV,
      source: h.source,
    })),
  };
}

export function adaptRecording(rec: Recording): StreetRecording {
  const frames: StreetRecording["frames"] = {};
  for (const w of rec.worlds) frames[w] = (rec.frames[w] ?? []).map((f) => adaptFrame(f, rec.events[w]));
  return { source: rec.source, runId: rec.runId, dtId: rec.dtId, scenario: rec.scenario, worlds: rec.worlds, frames, events: rec.events, durationMin: rec.durationMin };
}

/** Latest adapted frame at or before t (same rule as frameAt, keyed by t). */
export function streetFrameAt(frames: readonly StreetFrame[] | undefined, t: number): StreetFrame | null {
  if (!frames?.length || t < frames[0].t) return null;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return frames[lo];
}

export const homesOn = (f: StreetFrame | null): number => (f ? f.homes.reduce((n, h) => n + (h.on ? 1 : 0), 0) : 0);

/**
 * Which telemetry home a lane-facing pane shows. With one home per building (12 homes, the
 * plan's rule) every front pane of B(i+1) shows homes[i]; with more homes than buildings each
 * pane is its own home (paneHome, counted B1..B12). Null: no home (stairwell/rear rules).
 */
export function homeForPane(house: string, paneHome: number, homes: number, buildings: number): number | null {
  if (paneHome < 0) return null;
  const k = homes <= buildings ? Number(house.slice(1)) - 1 : paneHome;
  return k >= 0 && k < homes ? k : null;
}
