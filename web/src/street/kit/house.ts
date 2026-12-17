import { Color, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Vector3 } from "three";
import { add, addParts, box, cyl, emptyParts, mergeParts, xform, type Pane, type Parts, type Slot } from "./geo";
import { PAINT, WOOD } from "./materials";
import type { KitMaterials } from "./materials";
import { gableFrontRoof, roof, roofRise } from "./roof";
import { shopFront } from "./shopFront";
import { window } from "./window";
import { door } from "./door";
import { balcony, type BalconyStyle } from "./balcony";
import { range, type Rand } from "../rng";

export const FLOOR_H = 3.2;
export const SLAB_LIP = 0.15;

export type WallStyle = "plaster" | "brick" | "brickGround";
export type RoofFacing = "side" | "gable";

export interface HouseSpec {
  w: number;
  d: number;
  floors: number;
  plinth: number;
  wall: WallStyle;
  plasterTint: string;
  roofColor: string;
  balcony: BalconyStyle | null;
  /** Ground floor is a shop (rolling shutters, awning) with a narrow door to the flats above. */
  shop: boolean;
  /** Upper floors project this far over the lane on timber joists (0 = flush). */
  overhang: number;
  /** "side": ridge along the lane. "gable": ridge across it, timber gable facing the lane. */
  roofFacing: RoofFacing;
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

/** Facade z of a floor: upper floors sit forward by the overhang. */
export const floorZ = (spec: HouseSpec, f: number) => (f > 0 ? spec.overhang : 0);

/** Ridge height above the eave. */
export const houseRoofRise = (spec: HouseSpec) =>
  roofRise(spec.roofFacing === "gable" ? spec.w : spec.d + spec.overhang);

/**
 * Builds the parts of one house. Local frame: facade at z = 0 facing +z (the lane),
 * body from z = -d to 0, x centred, ground at y = 0.
 */
export function houseParts(spec: HouseSpec, rand: Rand): Parts {
  const { w, d, floors, plinth, overhang: ov } = spec;
  const p = emptyParts();
  add(p, "paint", box([w + 0.06, plinth, d + 0.06], [0, plinth / 2, -d / 2], PAINT.concrete));

  for (let f = 0; f < floors; f++) {
    const y0 = plinth + f * FLOOR_H;
    const zf = floorZ(spec, f);
    const dd = d + zf;
    const jx = range(rand, -0.05, 0.05);
    const jz = range(rand, -0.05, 0.05);
    const { slot, color } = wallFor(spec, f);
    add(p, slot, box([w + jx, FLOOR_H - SLAB_LIP, dd], [jx / 2, y0 + (FLOOR_H - SLAB_LIP) / 2, -d + dd / 2 + jz], color));
    add(p, "paint", box([w + 0.1, SLAB_LIP, dd + 0.1], [0, y0 + FLOOR_H - SLAB_LIP / 2, -d + dd / 2], PAINT.concrete));
    // Timber bands in brick walls (taq construction), at heights that clear every opening:
    // floor line and above the lintels; over the shutter boxes on a shop floor.
    if (slot === "brick") {
      const ys = f === 0 && spec.shop ? [2.95] : [0.08, 2.45];
      for (const y of ys) add(p, "wood", box([w + 0.02, 0.11, 0.07], [0, y0 + y, zf + 0.02], WOOD.walnut));
    }
  }
  // Projecting upper floors rest on a beam and a row of joist ends.
  if (ov > 0) {
    const y1 = plinth + FLOOR_H;
    add(p, "wood", box([w, 0.2, 0.16], [0, y1 - 0.1, ov - 0.08], WOOD.walnut));
    for (let x = -w / 2 + 0.25; x < w / 2; x += 0.55) {
      add(p, "wood", box([0.11, 0.15, ov + 0.12], [x, y1 - 0.26, ov / 2 + 0.02], WOOD.deodar));
    }
  }

  // Lane facade: 2-3 openings per floor.
  // 3-4 bays: enough lane-facing windows that every home in the frame (80) has one.
  const n = Math.max(3, Math.round(w / 2.7));
  const xs = slots(w, n, rand);
  const balAt = Math.floor(n / 2);
  const latticeWindows = spec.balcony === "carved" || rand() < 0.3;
  if (spec.shop) {
    // Door to the flats at one end, shutters across the rest.
    const doorLeft = rand() < 0.5;
    const doorX = doorLeft ? -w / 2 + 0.85 : w / 2 - 0.85;
    addParts(p, door({ w: 0.9, rand }), xform([doorX, plinth, 0]));
    const from = doorLeft ? -w / 2 + 1.6 : -w / 2 + 0.3;
    const to = doorLeft ? w / 2 - 0.3 : w / 2 - 1.6;
    const count = Math.max(1, Math.round((to - from) / 2.6));
    const sw = (to - from) / count - 0.35;
    const sx = Array.from({ length: count }, (_, k) => from + ((to - from) * (k + 0.5)) / count);
    addParts(p, shopFront({ xs: sx, shutterW: sw, span: [from - 0.1, to + 0.1], rand }), xform([0, plinth, 0]));
  } else {
    const doorAt = Math.floor(rand() * n);
    xs.forEach((x, k) => {
      if (k === doorAt) {
        addParts(p, door({ rand }), xform([x, plinth, 0]));
        return;
      }
      const ww = range(rand, 0.85, 1.05);
      const wh = range(rand, 1.2, 1.4);
      addParts(p, window({ w: ww, h: wh, side: "front", floor: 0, rand, shutters: rand() < 0.8 }), xform([x, plinth + 0.9 + wh / 2, 0]));
    });
  }
  for (let f = 1; f < floors; f++) {
    const y0 = plinth + f * FLOOR_H;
    const zf = floorZ(spec, f);
    xs.forEach((x, k) => {
      const isBal = f === 1 && spec.balcony && k === balAt;
      const ww = range(rand, 0.85, 1.05);
      const wh = isBal ? 2.1 : range(rand, 1.2, 1.4);
      const sill = isBal ? 0.05 : 0.9;
      const lat = latticeWindows && !isBal && rand() < 0.7;
      addParts(
        p,
        window({ w: ww, h: wh, side: "front", floor: f, rand, shutters: !lat && rand() < 0.8, lattice: lat, hood: !isBal && rand() < 0.3 ? spec.roofColor : undefined }),
        xform([x, y0 + sill + wh / 2, zf]),
      );
    });
  }
  if (spec.balcony && floors >= 2) {
    const bw = spec.balcony === "carved" ? range(rand, 2.4, 3.0) : range(rand, 1.8, 2.3);
    addParts(p, balcony({ w: bw, style: spec.balcony, rand }), xform([xs[balAt], plinth + FLOOR_H, ov]));
  }

  // Rear: one or two small windows per floor (unlit, not driven by telemetry).
  for (let f = 0; f < floors; f++) {
    const y0 = plinth + f * FLOOR_H;
    for (const x of slots(w, rand() < 0.5 ? 1 : 2, rand)) {
      addParts(p, window({ w: 0.8, h: 1.1, side: "rear", floor: f, rand, shutters: false }), xform([x, y0 + 1.5, -d], [0, Math.PI, 0]));
    }
  }

  // Drainpipe on one front corner, following the top floor line.
  const eave = plinth + floors * FLOOR_H;
  const top = floorZ(spec, floors - 1);
  const cx = (rand() < 0.5 ? -1 : 1) * (w / 2 - 0.12);
  add(p, "paint", cyl(0.05, eave, [cx, eave / 2, top + 0.12], PAINT.darkMetal, undefined, 6));

  const topWall = wallFor(spec, floors - 1);
  const roofOpts = { w, d: d + top, y: eave, color: spec.roofColor, gableSlot: topWall.slot, gableColor: topWall.color, rand };
  if (spec.roofFacing === "gable") {
    addParts(p, gableFrontRoof({ ...roofOpts, gableSlot: "wood", gableColor: WOOD.deodar }), xform([0, 0, top]));
    // Attic opening in the timber gable, with a lattice screen, and a small finial.
    const rise = roofRise(w);
    addParts(p, window({ w: 1.1, h: 1.0, side: "front", floor: floors, rand, shutters: false, lattice: true }), xform([0, eave + rise * 0.32, top]));
    add(p, "wood", box([0.08, 0.6, 0.08], [0, eave + rise + 0.35, top + 0.5], WOOD.walnut));
  } else {
    addParts(p, roof(roofOpts), xform([0, 0, top]));
  }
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
  const height = spec.plinth + spec.floors * FLOOR_H + houseRoofRise(spec) + 0.2;
  return { group, panes: parts.panes, height };
}

/** One placed pane: instance index plus world position, outward normal and what it belongs to. */
export interface PlacedPane {
  instance: number;
  house: number;
  side: Pane["side"];
  floor: number;
  at: Vector3;
  normal: Vector3;
}

/** All panes of the street in one InstancedMesh, with a per-instance colour (driven live). */
export function glassInstances(
  houses: { panes: Pane[]; world: Matrix4 }[],
  mats: KitMaterials,
): { mesh: InstancedMesh; ranges: { start: number; count: number }[]; placed: PlacedPane[] } {
  const total = houses.reduce((n, h) => n + h.panes.length, 0);
  const mesh = new InstancedMesh(new PlaneGeometry(1, 1), mats.glass, total);
  mesh.name = "glass";
  const ranges: { start: number; count: number }[] = [];
  const placed: PlacedPane[] = [];
  const m = new Matrix4();
  const dark = new Color("#05080B");
  let i = 0;
  houses.forEach((h, hi) => {
    ranges.push({ start: i, count: h.panes.length });
    for (const pane of h.panes) {
      m.multiplyMatrices(h.world, pane.matrix);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, dark);
      const at = new Vector3().setFromMatrixPosition(m);
      const normal = new Vector3(0, 0, 1).transformDirection(m);
      placed.push({ instance: i, house: hi, side: pane.side, floor: pane.floor, at, normal });
      i++;
    }
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { mesh, ranges, placed };
}
