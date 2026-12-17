/**
 * Handles to scene objects that the live controller and UI code need (click cards, effects).
 * These are outputs of the built street, never inputs: the street still reads telemetry only
 * from the telemetry store.
 */
import type { Group, InstancedMesh, Material, Mesh, MeshStandardMaterial, Object3D, Vector3 } from "three";
import { create } from "zustand";

export interface PaneRef {
  /** Instance index in the glass InstancedMesh. */
  instance: number;
  /** Home index in telemetry `homes[]`, or -1 for panes not mapped to a home (rear, extra). */
  home: number;
  house: string;
  /** World position of the pane centre, and the outward normal (toward the lane). */
  at: Vector3;
  normal: Vector3;
}

interface StreetRefs {
  /** The transformer group (H-frame + tank); userData.kind === "transformer". */
  tx: Group | null;
  /** Root of all house groups (userData.id = "B1".."B12") and the shared glass mesh. */
  houses: Group | null;
  /** Label point above each building's roof, by id ("B1".."B12"). */
  houseTops: Record<string, Vector3>;
  spark: Object3D | null;
  glass: InstancedMesh | null;
  panes: PaneRef[];
  powerWires: MeshStandardMaterial | null;
  lampGlass: Mesh<never, Material> | null;
  lamps: Vector3[];
  set: (p: Partial<Omit<StreetRefs, "set">>) => void;
}

export const useStreetRefs = create<StreetRefs>()((set) => ({
  tx: null,
  houses: null,
  houseTops: {},
  spark: null,
  glass: null,
  panes: [],
  powerWires: null,
  lampGlass: null,
  lamps: [],
  set: (p) => set(p),
}));
