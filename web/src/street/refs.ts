/**
 * Handles to scene objects that UI code needs (click cards, effects). Output of the street,
 * never an input: the street still reads only the telemetry store.
 */
import type { Group } from "three";
import { create } from "zustand";

interface StreetRefs {
  /** The transformer group (H-frame + tank); userData.kind === "transformer". */
  tx: Group | null;
  setTx: (tx: Group | null) => void;
}

export const useStreetRefs = create<StreetRefs>()((set) => ({
  tx: null,
  setTx: (tx) => set({ tx }),
}));
