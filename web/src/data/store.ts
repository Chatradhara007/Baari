/**
 * The one source of truth for what the street shows. The street reads only from here.
 * Clock `t` is in simulated minutes. Speed is simulated seconds per real second.
 */
import { create } from "zustand";
import { adaptRecording, streetFrameAt, type StreetFrame, type StreetRecording } from "./adapt";
import { loadMock, type World } from "./telemetry";

/** The recording the street plays: 12 homes on 15 kVA, all four worlds (see web/scripts/mock_live.py). */
export const DEFAULT_MOCK = "street12";

export const SPEEDS = [1, 10, 60] as const;

/**
 * The recording starts at restoration (t = 0). Before it the timeline shows two short,
 * compressed stages that carry no telemetry: a normal evening, then the cut.
 */
export const PRE_ROLL_MIN = 2;
export type Stage = "normal" | "cut" | "restore";
export const stageAt = (t: number): Stage => (t < -1 ? "normal" : t < 0 ? "cut" : "restore");
export type Speed = (typeof SPEEDS)[number];

type Status = "idle" | "loading" | "ready" | "error";

export interface TelemetryState {
  status: Status;
  error: string | null;
  recording: StreetRecording | null;
  t: number;
  stage: Stage;
  playing: boolean;
  speed: Speed;
  /** Current frame per world at time t. */
  frames: Partial<Record<World, StreetFrame | null>>;

  load: (name?: string) => Promise<void>;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  scrub: (t: number) => void;
  setSpeed: (s: Speed) => void;
  /** Moves the clock by dtSec real seconds when playing. Stops at the end. */
  advance: (dtSec: number) => void;
}

function framesAt(rec: StreetRecording | null, t: number): TelemetryState["frames"] {
  if (!rec) return {};
  if (t < 0) return Object.fromEntries(rec.worlds.map((w) => [w, null]));
  // From the restore (t = 0) up to the first frame (t = 1 min) the street shows the first frame.
  return Object.fromEntries(rec.worlds.map((w) => [w, streetFrameAt(rec.frames[w], t) ?? rec.frames[w]?.[0] ?? null]));
}

/** Only replaces frames whose identity changed, so subscribers to one world don't re-render. */
function sameFrames(a: TelemetryState["frames"], b: TelemetryState["frames"]): boolean {
  const keys = Object.keys(b) as World[];
  return keys.length === Object.keys(a).length && keys.every((w) => a[w] === b[w]);
}

export const useTelemetry = create<TelemetryState>()((set, get) => ({
  status: "idle",
  error: null,
  recording: null,
  t: -PRE_ROLL_MIN,
  stage: "normal",
  playing: false,
  speed: 60,
  frames: {},

  load: async (name) => {
    set({ status: "loading", error: null, playing: false });
    try {
      const recording = adaptRecording(await loadMock(name ?? DEFAULT_MOCK));
      set({ status: "ready", recording, t: -PRE_ROLL_MIN, stage: "normal", frames: framesAt(recording, -PRE_ROLL_MIN) });
    } catch (e) {
      set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  },

  play: () => {
    const { recording, t } = get();
    if (!recording) return;
    // Pressing play at the end starts again from the beginning.
    if (t >= recording.durationMin) get().scrub(-PRE_ROLL_MIN);
    set({ playing: true });
  },
  pause: () => set({ playing: false }),
  toggle: () => (get().playing ? get().pause() : get().play()),

  scrub: (t) => {
    const { recording, frames } = get();
    const clamped = Math.min(Math.max(t, -PRE_ROLL_MIN), recording?.durationMin ?? 0);
    const next = framesAt(recording, clamped);
    set({ t: clamped, stage: stageAt(clamped), ...(sameFrames(frames, next) ? {} : { frames: next }) });
  },

  setSpeed: (speed) => set({ speed }),

  advance: (dtSec) => {
    const { playing, recording, t, speed } = get();
    if (!playing || !recording) return;
    const next = t + (dtSec * speed) / 60;
    get().scrub(next);
    if (next >= recording.durationMin) set({ playing: false });
  },
}));

/** Selector hook for one world's current frame. */
export const useWorldFrame = (world: World): StreetFrame | null =>
  useTelemetry((s) => s.frames[world] ?? null);

/** Drives `advance` from requestAnimationFrame. Returns a stop function. */
export function startClock(): () => void {
  let last = performance.now();
  let id = requestAnimationFrame(function tick(now) {
    // Cap a single step so a backgrounded tab does not jump to the end.
    useTelemetry.getState().advance(Math.min((now - last) / 1000, 0.25));
    last = now;
    id = requestAnimationFrame(tick);
  });
  return () => cancelAnimationFrame(id);
}
