/**
 * The one source of truth for what the street shows. The street reads only from here.
 * Clock `t` is in simulated minutes. Speed is simulated seconds per real second.
 */
import { create } from "zustand";
import { adaptFrame, adaptRecording, streetFrameAt, type StreetFrame, type StreetRecording } from "./adapt";
import { isSimEvent, isTelemetryFrame, loadMock, WORLDS, type World } from "./telemetry";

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

/** replay: a recorded file on its own clock; live: frames from MQTT, the clock follows them. */
export type Mode = "replay" | "live";

export interface TelemetryState {
  mode: Mode;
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
  /** Live: one contract telemetry message (checked here). Starts a new live run on a new runId. */
  ingestFrame: (msg: unknown) => boolean;
  /** Live: one contract event message (checked here). */
  ingestEvent: (msg: unknown) => boolean;
}

function emptyLive(runId: string, dtId: string): StreetRecording {
  return { source: "sim", runId, dtId, scenario: {}, worlds: [], frames: {}, events: {}, durationMin: 0 };
}

function framesAt(rec: StreetRecording | null, t: number): TelemetryState["frames"] {
  if (!rec) return {};
  if (t < 0) return Object.fromEntries(rec.worlds.map((w) => [w, null]));
  // The frame at t = 0 is the instant power returns, before any heater has switched on (contracts.md).
  // Just after it, show the first stepped frame: the surge happens in the first 10 s step, and holding
  // the "0%" snapshot for a whole recorded minute read as a frozen street.
  return Object.fromEntries(
    rec.worlds.map((w) => {
      const fr = rec.frames[w];
      const at = streetFrameAt(fr, t) ?? fr?.[0] ?? null;
      return [w, at && at.t === 0 && t > 0 && fr && fr.length > 1 ? fr[1] : at];
    }),
  );
}

/** Only replaces frames whose identity changed, so subscribers to one world don't re-render. */
function sameFrames(a: TelemetryState["frames"], b: TelemetryState["frames"]): boolean {
  const keys = Object.keys(b) as World[];
  return keys.length === Object.keys(a).length && keys.every((w) => a[w] === b[w]);
}

export const useTelemetry = create<TelemetryState>()((set, get) => ({
  mode: "replay",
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
      set({ mode: "replay", status: "ready", recording, t: -PRE_ROLL_MIN, stage: "normal", frames: framesAt(recording, -PRE_ROLL_MIN) });
    } catch (e) {
      set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  },

  play: () => {
    const { recording, t, mode } = get();
    if (!recording || mode === "live") return;
    // Pressing play at the end starts again from the beginning.
    if (t >= recording.durationMin) get().scrub(-PRE_ROLL_MIN);
    set({ playing: true });
  },
  pause: () => set({ playing: false }),
  toggle: () => (get().playing ? get().pause() : get().play()),

  scrub: (t) => {
    const { recording, frames, mode } = get();
    if (mode === "live") return; // the live clock follows the frames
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

  ingestFrame: (msg) => {
    if (!isTelemetryFrame(msg)) return false;
    const st = get();
    const prev = st.mode === "live" && st.recording?.runId === msg.runId ? st.recording : null;
    const rec = prev ?? emptyLive(msg.runId, st.recording?.dtId ?? "");
    const w = msg.world;
    const f = adaptFrame(msg, rec.events[w]);
    const list = [...(rec.frames[w] ?? []).filter((x) => x.t < f.t), f];
    const worlds = WORLDS.filter((x) => x === w || rec.worlds.includes(x));
    const next: StreetRecording = { ...rec, source: msg.source, worlds, frames: { ...rec.frames, [w]: list }, durationMin: Math.max(rec.durationMin, f.t) };
    // The live clock is the newest frame; each world shows its latest frame.
    const t = Math.max(prev ? st.t : 0, f.t);
    set({
      mode: "live",
      status: "ready",
      error: null,
      playing: false,
      recording: next,
      t,
      stage: stageAt(t),
      frames: Object.fromEntries(worlds.map((x) => [x, next.frames[x]?.at(-1) ?? null])),
    });
    return true;
  },

  ingestEvent: (msg) => {
    if (!isSimEvent(msg)) return false;
    const { recording, mode } = get();
    // Frames start a run; events of other runs (or before the first frame) are not needed.
    if (mode !== "live" || !recording || (msg as { runId?: unknown }).runId !== recording.runId) return true;
    const w = msg.world;
    set({ recording: { ...recording, events: { ...recording.events, [w]: [...(recording.events[w] ?? []), msg] } } });
    return true;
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
