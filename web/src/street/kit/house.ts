import { Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry } from "three";
import { add, addParts, box, cyl, emptyParts, mergeParts, xform, type Pane, type Parts, type Slot } from "./geo";
import { PAINT } from "./materials";
import type { KitMaterials } from "./materials";
import { roof, roofRise } from "./roof";
import { window } from "./window";
import { door } from "./door";
import { balcony, type BalconyStyle } from "./balcony";
import { range, type Rand } from "../rng";

export const FLOOR_H = 3.2;
export const SLAB_LIP = 0.15;

export type WallStyle = "plaster" | "brick" | "brickGround";

export interface HouseSpec {
  w: number;
  d: number;
  floors: number;
  plinth: number;
  wall: WallStyle;
  plasterTint: string;
  roofColor: string;
  balcony: BalconyStyle | null;
}

export interface BuiltHouse {
  group: Group;
  /** Panes in house-local coordinates, front ones first in floor order. */
  panes: Pane[];
  /** Top of the ridge, for labels and badges. */
  height: number;
}

const wallFor = (spec: HouseSpec, floor: number): { slot: Slot; color: string } =>
  spec.wall === "brick" || (spec.wall === "brickGround" && floor === 0)
    ? { slot: "brick", color: "#FFFFFF" }
    : { slot: "plaster", color: spec.plasterTint };

/** x positions of the lane-facing openings, spread over the facade with a little jitter. */
function slots(w: number, n: number, rand: Rand): number[] {
  return Array.from({ length: n }, (_, k) => -w / 2 + (w * (k + 0.5)) / n + range(rand, -0.25, 0.25));
}

/**
 * Builds the parts of one house. Local frame: facade at z = 0 facing +z (the lane),
 * body from z = -d to 0, x centred, ground at y = 0.
 */
export function houseParts(spec: HouseSpec, rand: Rand): Parts {
  const { w, d, floors, plinth } = spec;
  const p = emptyParts();
  add(p, "paint", box([w + 0.06, plinth, d + 0.06], [0, plinth / 2, -d / 2], PAINT.concrete));

  for (let f = 0; f < floors; f++) {
    const y0 = plinth + f * FLOOR_H;
    const jx = range(rand, -0.05, 0.05);
    const jz = range(rand, -0.05, 0.05);
    const { slot, color } = wallFor(spec, f);
    add(p, slot, box([w + jx, FLOOR_H - SLAB_LIP, d], [jx / 2, y0 + (FLOOR_H - SLAB_LIP) / 2, -d / 2 + jz], color));
    add(p, "paint", box([w + 0.1, SLAB_LIP, d + 0.1], [0, y0 + FLOOR_H - SLAB_LIP / 2, -d / 2], PAINT.concrete));
  }

  // Lane facade: 2-3 openings per floor; the door takes one slot on the ground floor.
  const n = w > 9.5 ? 3 : rand() < 0.5 ? 2 : 3;
  const xs = slots(w, n, rand);
  const doorAt = Math.floor(rand() * n);
  const balAt = n === 3 ? 1 : Math.floor(rand() * n);
  for (let f = 0; f < floors; f++) {
    const y0 = plinth + f * FLOOR_H;
    xs.forEach((x, k) => {
      if (f === 0 && k === doorAt) {
        addParts(p, door({ rand }), xform([x, y0, 0]));
        return;
      }
      const ww = range(rand, 0.85, 1.05);
      const wh = f === 1 && spec.balcony && k === balAt ? 2.1 : range(rand, 1.2, 1.4);
      const sill = f === 1 && spec.balcony && k === balAt ? 0.05 : 0.9;
      addParts(p, window({ w: ww, h: wh, side: "front", floor: f, rand, shutters: rand() < 0.8 }), xform([x, y0 + sill + wh / 2, 0]));
    });
  }
  if (spec.balcony && floors >= 2) {
    const bw = spec.balcony === "carved" ? range(rand, 2.4, 3.0) : range(rand, 1.8, 2.3);
    addParts(p, balcony({ w: bw, style: spec.balcony, rand }), xform([xs[balAt], plinth + FLOOR_H, 0]));
  }

  // Rear: one or two small windows per floor (unlit, not driven by telemetry).
  for (let f = 0; f < floors; f++) {
    const y0 = plinth + f * FLOOR_H;
    for (const x of slots(w, rand() < 0.5 ? 1 : 2, rand)) {
      addParts(p, window({ w: 0.8, h: 1.1, side: "rear", floor: f, rand, shutters: false }), xform([x, y0 + 1.5, -d], [0, Math.PI, 0]));
    }
  }

  // Drainpipe on one front corner.
  const eave = plinth + floors * FLOOR_H;
  const cx = (rand() < 0.5 ? -1 : 1) * (w / 2 - 0.12);
  add(p, "paint", cyl(0.05, eave, [cx, eave / 2, 0.12], PAINT.darkMetal, undefined, 6));

  const top = wallFor(spec, floors - 1);
  addParts(p, roof({ w, d, y: eave, color: spec.roofColor, gableSlot: top.slot, gableColor: top.color, rand }));
  return p;
}

/**
 * One house as a Group with a single merged Mesh (one group per material slot).
 * Glass panes are returned separately so the street can instance all of them in one draw call.
 */
export function house(spec: HouseSpec, rand: Rand, mats: KitMaterials): BuiltHouse {
  const parts = houseParts(spec, rand);
  const { geometry, slots: used } = mergeParts(parts, [rand() * 10, rand() * 10]);
  const mesh = new Mesh(geometry, used.map((s) => mats[s]));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = "house-body";
  const group = new Group();
  group.add(mesh);
  const height = spec.plinth + spec.floors * FLOOR_H + roofRise(spec.d) + 0.2;
  return { group, panes: parts.panes, height };
}

/** All panes of the street in one InstancedMesh. `placed` gives each house's world matrix. */
export function glassInstances(
  houses: { panes: Pane[]; world: Matrix4 }[],
  mats: KitMaterials,
): { mesh: InstancedMesh; ranges: { start: number; count: number }[] } {
  const total = houses.reduce((n, h) => n + h.panes.length, 0);
  const mesh = new InstancedMesh(new PlaneGeometry(1, 1), mats.glass, total);
  mesh.name = "glass";
  const ranges: { start: number; count: number }[] = [];
  const m = new Matrix4();
  let i = 0;
  for (const h of houses) {
    ranges.push({ start: i, count: h.panes.length });
    for (const pane of h.panes) mesh.setMatrixAt(i++, m.multiplyMatrices(h.world, pane.matrix));
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { mesh, ranges };
}
