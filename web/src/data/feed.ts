/**
 * Where the street's frames come from. On load: GET /config, connect to IoT Core, subscribe to
 * this DT's telemetry and events. Once this page has started a run with Go live, the first frame
 * switches the store to live (other visitors' runs are ignored). If no frame
 * arrives within 3 s (or /config or the connection fails), the street plays the street12
 * replay and shows a "Replay" badge; a later live frame still switches it to live.
 * "Go live" posts /live/start with the street12 overrides and watches the run's status.
 */
import { create } from "zustand";
import { API_BASE, getConfig, postLiveStart } from "./api";
import { DEFAULT_MOCK, useTelemetry } from "./store";
import { loadMock } from "./telemetry";
import type { LiveConnection, RunStatus } from "./live";

export const FALLBACK_MS = 3000;

export type FeedMode = "connecting" | "live" | "replay";

interface FeedState {
  mode: FeedMode;
  /** Why the street is on replay (shown on the badge). */
  reason: string | null;
  connection: "none" | "connected" | "offline" | "error";
  /** The run this page started with Go live, and its latest status. */
  runId: string | null;
  run: RunStatus | null;
  starting: boolean;
  error: string | null;
  goLive: () => Promise<void>;
}

let conn: LiveConnection | null = null;

export const useFeed = create<FeedState>()((set, get) => ({
  mode: "connecting",
  reason: null,
  connection: "none",
  runId: null,
  run: null,
  starting: false,
  error: null,
  goLive: async () => {
    if (get().starting) return;
    set({ starting: true, error: null });
    try {
      // Same street as the replay: its recorded overrides (homes, ratedKva, recloseAfterMin) and worlds.
      const rec = await loadMock(DEFAULT_MOCK);
      const overrides = Object.fromEntries(
        ["homes", "ratedKva", "recloseAfterMin"].flatMap((k) => (typeof rec.scenario[k] === "number" ? [[k, rec.scenario[k] as number]] : [])),
      );
      const runId = await postLiveStart({ scenario: "default", overrides, worlds: rec.worlds });
      conn?.watchRun(runId);
      set({ runId, run: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      set({ starting: false });
    }
  },
}));

export interface FeedOptions {
  /** Skip live (`?replay`): shots and tests. */
  forceReplay: boolean;
  /** Load and position the replay (store.load + scrub/play). */
  replay: () => Promise<void>;
}

/** Starts the feed once per page. Returns a stop function. */
export function startFeed({ forceReplay, replay }: FeedOptions): () => void {
  let stopped = false;
  let replaying = false;
  const fallBack = (reason: string) => {
    if (stopped || replaying || useFeed.getState().mode === "live") return;
    replaying = true;
    useFeed.setState({ mode: "replay", reason });
    void replay();
  };
  if (forceReplay) {
    fallBack("replay requested (?replay)");
    return () => void (stopped = true);
  }
  const timer = setTimeout(() => fallBack(`no live frame within ${FALLBACK_MS / 1000} s`), FALLBACK_MS);

  void (async () => {
    try {
      if (!API_BASE) throw new Error("VITE_API_BASE is not set");
      const cfg = await getConfig();
      const { connectLive } = await import("./live");
      if (stopped) return;
      const c = await connectLive(cfg, {
        onTelemetry: (msg) => {
          // Only a run this page started takes over the street. Another visitor's run must not
          // skip this visitor's landing and story.
          if (stopped || !useFeed.getState().runId) return;
          if (!useTelemetry.getState().ingestFrame(msg)) return;
          if (useFeed.getState().mode !== "live") {
            clearTimeout(timer);
            useFeed.setState({ mode: "live", reason: null });
          }
        },
        onEvent: (msg) => void (stopped || !useFeed.getState().runId || useTelemetry.getState().ingestEvent(msg)),
        onStatus: (s) => {
          if (s.runId === useFeed.getState().runId) useFeed.setState({ run: s });
        },
        onConnection: (connection, detail) => {
          useFeed.setState({ connection, ...(detail ? { error: detail } : {}) });
          if (connection === "error") fallBack(`live connection failed: ${detail ?? "error"}`);
        },
      });
      if (stopped) c.close();
      else conn = c;
    } catch (e) {
      clearTimeout(timer);
      fallBack(`live unavailable: ${e instanceof Error ? e.message : String(e)}`);
    }
  })();

  return () => {
    stopped = true;
    clearTimeout(timer);
    conn?.close();
    conn = null;
  };
}
