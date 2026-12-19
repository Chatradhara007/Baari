/** UI-only state: camera view, hover target, the TX card, capture requests. No telemetry. */
import { create } from "zustand";
import { WORLDS, type World } from "../data/telemetry";
import { DEBUG } from "./debug";

export type View = "hero" | "aerial" | "tx" | "free" | "walk";
export const VIEWS: readonly View[] = ["hero", "aerial", "tx", "free", "walk"];

export type Hover =
  | { kind: "house"; house: string; home: number | null; x: number; y: number }
  | { kind: "tx"; x: number; y: number };

interface UiState {
  view: View;
  /** Which world the street shows (the story switches it; `?world=` pins it). */
  world: World;
  /** Guided story (default) or free exploring. */
  story: boolean;
  /** The landing screen in front of the story (first visit only). */
  intro: boolean;
  /** Bumped on every view request, so pressing the same preset again re-applies it. */
  viewSeq: number;
  hover: Hover | null;
  txOpen: boolean;
  captureSeq: number;
  setView: (v: View) => void;
  setWorld: (w: World) => void;
  setStory: (on: boolean) => void;
  setIntro: (on: boolean) => void;
  reset: () => void;
  setHover: (h: Hover | null) => void;
  setTxOpen: (open: boolean) => void;
  capture: () => void;
}

const initialView = (): View => {
  const v = new URLSearchParams(location.search).get("view") as View | null;
  return v && VIEWS.includes(v) ? v : "hero";
};

const q = new URLSearchParams(location.search);
const initialWorld = (): World => {
  const w = q.get("world") as World | null;
  return w && WORLDS.includes(w) ? w : "baari";
};
/** Shots and tests pin a moment (`t`, `world`, `cam`) or ask for the chrome (`debug`, `explore`): no story then. */
const initialStory = (): boolean => !["t", "world", "cam", "explore", "view", "txcard"].some((k) => q.has(k)) && !DEBUG;

export const useUi = create<UiState>()((set) => ({
  view: initialView(),
  world: initialWorld(),
  story: initialStory(),
  intro: initialStory() && !q.has("nointro"),
  viewSeq: 0,
  hover: null,
  txOpen: new URLSearchParams(location.search).has("txcard"),
  captureSeq: 0,
  setView: (view) => set((s) => ({ view, viewSeq: s.viewSeq + 1 })),
  setWorld: (world) => set({ world }),
  setStory: (story) => set((s) => ({ story, intro: false, view: "hero", viewSeq: s.viewSeq + 1 })),
  setIntro: (intro) => set({ intro }),
  reset: () => set((s) => ({ view: "hero", viewSeq: s.viewSeq + 1 })),
  setHover: (hover) => set({ hover }),
  setTxOpen: (txOpen) => set({ txOpen }),
  capture: () => set((s) => ({ captureSeq: s.captureSeq + 1 })),
}));
