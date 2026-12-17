import { add, box, emptyParts, xform, type Parts } from "./geo";
import { WOOD, PAINT } from "./materials";
import { range, type Rand } from "../rng";
import { lattice } from "./balcony";

export interface WindowOpts {
  w: number;
  h: number;
  side: "front" | "rear";
  floor: number;
  rand: Rand;
  shutters?: boolean;
  /** Pinjrakari lattice screen over the upper part of the window, instead of shutters. */
  lattice?: boolean;
  /** Small sloped tin hood over the window (common on lane facades), in this colour. */
  hood?: string;
}

/**
 * A window on a wall plane at z = 0, facing +z, centred on the origin.
 * The frame sits 0.12 m proud of the glass so the pane reads as recessed.
 * Two wooden shutters hang slightly ajar. The glass is a Pane (instanced and live later).
 */
export function window({ w, h, side, floor, rand, shutters = true, lattice: screen = false, hood }: WindowOpts): Parts {
  const p = emptyParts();
  const t = 0.08;
  const d = 0.14;
  const wood = rand() < 0.5 ? WOOD.deodar : WOOD.painted;
  add(
    p,
    "wood",
    box([w + 2 * t, t, d], [0, h / 2 + t / 2, d / 2 - 0.02], wood),
    box([w + 2 * t, t, d], [0, -h / 2 - t / 2, d / 2 - 0.02], wood),
    box([t, h, d], [-w / 2 - t / 2, 0, d / 2 - 0.02], wood),
    box([t, h, d], [w / 2 + t / 2, 0, d / 2 - 0.02], wood),
    // Muntins: the Kashmiri window is split into small lights.
    box([0.035, h, 0.035], [0, 0, 0.04], wood),
    box([w, 0.035, 0.035], [0, h * 0.18, 0.04], wood),
  );
  add(p, "paint", box([w + 0.36, 0.06, 0.22], [0, -h / 2 - t - 0.03, 0.09], PAINT.concrete));
  // A little snow on the sill.
  add(p, "paint", box([w + 0.2, range(rand, 0.03, 0.07), 0.16], [0, -h / 2 - t + 0.02, 0.1], PAINT.snow));

  if (screen) {
    const lh = h * 0.45;
    lattice(p, w, lh, -w / 2, h / 2 - lh, 0.07, 0.11, WOOD.deodar);
    add(p, "wood", box([w, 0.05, 0.06], [0, h / 2 - lh, 0.07], wood));
  } else if (shutters) {
    const lw = w / 2 + 0.02;
    for (const s of [-1, 1] as const) {
      const ang = range(rand, 0.15, 0.6); // ajar, opening outward
      const leaf = box([lw, h + 0.04, 0.03], [(-s * lw) / 2, 0, 0], wood);
      leaf.applyMatrix4(xform([s * (w / 2 + t), 0, d], [0, s * ang, 0]));
      add(p, "wood", leaf);
    }
  }
  if (hood) {
    const hd = range(rand, 0.45, 0.6);
    add(p, "tin", box([w + 0.5, 0.025, hd], [0, h / 2 + 0.28, hd / 2], hood, [0.38, 0, 0]));
    add(p, "paint", box([w + 0.3, 0.04, hd * 0.7], [0, h / 2 + 0.33, hd / 2 - 0.05], PAINT.snow, [0.38, 0, 0]));
  }
  p.panes.push({ matrix: xform([0, 0, 0.02]).scale({ x: w, y: h, z: 1 } as never), side, floor });
  return p;
}
