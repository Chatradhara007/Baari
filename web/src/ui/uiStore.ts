/** UI-only state: camera view, hover target, the TX card, capture requests. No telemetry. */
import { create } from "zustand";

export type View = "hero" | "aerial" | "tx" | "free";
export const VIEWS: readonly View[] = ["hero", "aerial", "tx", "free"];

export type Hover =
  | { kind: "house"; house: string; home: number | null; x: number; y: number }
  | { kind: "tx"; x: number; y: number };

interface UiState {
  view: View;
  /** Bumped on every view request, so pressing the same preset again re-applies it. */
  viewSeq: number;
  hover: Hover | null;
  txOpen: boolean;
  captureSeq: number;
  setView: (v: View) => void;
  reset: () => void;
  setHover: (h: Hover | null) => void;
  setTxOpen: (open: boolean) => void;
  capture: () => void;
}

const initialView = (): View => {
  const v = new URLSearchParams(location.search).get("view") as View | null;
  return v && VIEWS.includes(v) ? v : "hero";
};

export const useUi = create<UiState>()((set) => ({
  view: initialView(),
  viewSeq: 0,
  hover: null,
  txOpen: new URLSearchParams(location.search).has("txcard"),
  captureSeq: 0,
  setView: (view) => set((s) => ({ view, viewSeq: s.viewSeq + 1 })),
  reset: () => set((s) => ({ view: "hero", viewSeq: s.viewSeq + 1 })),
  setHover: (hover) => set({ hover }),
  setTxOpen: (txOpen) => set({ txOpen }),
  capture: () => set((s) => ({ captureSeq: s.captureSeq + 1 })),
}));
