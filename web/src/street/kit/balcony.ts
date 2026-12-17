import { add, box, emptyParts, type Parts } from "./geo";
import { PAINT, WOOD } from "./materials";
import type { Rand } from "../rng";

export type BalconyStyle = "rail" | "carved";

export interface BalconyOpts {
  w: number;
  style: BalconyStyle;
  rand: Rand;
  /** Projection from the wall. */
  depth?: number;
}

/** Diagonal lattice (pinjrakari-like) of thin bars inside a W x H rect at z, x0..x0+W, y0..y0+H. */
export function lattice(p: Parts, W: number, H: number, x0: number, y0: number, z: number, step: number, color: string) {
  const bar = 0.022;
  for (const dir of [1, -1] as const) {
    // dir 1: y = x + c, dir -1: y = -x + c, in rect-local coords.
    const cMin = dir === 1 ? -W : 0;
    const cMax = dir === 1 ? H : W + H;
    for (let c = cMin + step / 2; c < cMax; c += step) {
      const xa = dir === 1 ? Math.max(0, -c) : Math.max(0, c - H);
      const xb = dir === 1 ? Math.min(W, H - c) : Math.min(W, c);
      if (xb - xa < 0.02) continue;
      const len = (xb - xa) * Math.SQRT2;
      const xm = (xa + xb) / 2;
      const ym = dir === 1 ? xm + c : -xm + c;
      add(p, "wood", box([len, bar, bar], [x0 + xm, y0 + ym, z], color, [0, 0, (dir * Math.PI) / 4]));
    }
  }
}

/** Same lattice on a side panel (in the yz plane at x). */
function sideLattice(p: Parts, D: number, H: number, x: number, y0: number, step: number, color: string) {
  const tmp = { geo: {}, panes: [] } as Parts;
  lattice(tmp, D, H, 0, y0, 0, step, color);
  for (const g of tmp.geo.wood ?? []) {
    g.rotateY(-Math.PI / 2); // rect x -> +z
    g.translate(x, 0, 0);
    add(p, "wood", g);
  }
}

/**
 * Balcony on a wall plane z = 0 facing +z, floor level at y = 0, centred on x = 0.
 * "rail": concrete slab and thin steel railing. "carved": the Kashmiri wooden balcony
 * (walnut corbels, lattice panels, slender posts, a little canopy with a fringe of pendants).
 */
export function balcony({ w, style, rand, depth = 0.9 }: BalconyOpts): Parts {
  const p = emptyParts();
  const D = depth;
  if (style === "rail") {
    add(p, "paint", box([w, 0.12, D], [0, -0.06, D / 2], PAINT.concrete), box([w, 0.05, D - 0.05], [0, 0.02, D / 2], PAINT.snow));
    const posts = Math.max(2, Math.round(w / 0.6));
    for (let i = 0; i <= posts; i++) {
      add(p, "paint", box([0.03, 1.0, 0.03], [-w / 2 + (i * w) / posts, 0.5, D - 0.03], PAINT.rail));
    }
    for (const y of [0.5, 1.0]) add(p, "paint", box([w, 0.04, 0.04], [0, y, D - 0.03], PAINT.rail));
    for (const s of [-1, 1]) {
      add(p, "paint", box([0.04, 0.04, D], [(s * w) / 2, 1.0, D / 2], PAINT.rail));
      add(p, "paint", box([0.03, 1.0, 0.03], [(s * w) / 2, 0.5, D / 2], PAINT.rail));
    }
    add(p, "paint", box([w, 0.04, 0.06], [0, 1.04, D - 0.03], PAINT.snow));
    return p;
  }

  const wd = WOOD.walnut;
  const wl = WOOD.deodar;
  // Floor and carved corbels (stepped brackets) under it.
  add(p, "wood", box([w + 0.1, 0.16, D + 0.05], [0, -0.08, D / 2], wd));
  const nCorbel = Math.max(3, Math.round(w / 0.9));
  for (let i = 0; i < nCorbel; i++) {
    const x = -w / 2 + 0.1 + (i * (w - 0.2)) / (nCorbel - 1);
    [0.9, 0.62, 0.36].forEach((dd, k) =>
      add(p, "wood", box([0.14, 0.13, dd * D], [x, -0.16 - 0.065 - k * 0.13, (dd * D) / 2], k % 2 ? wl : wd)),
    );
  }
  // Lower lattice panels: front and both sides, with top and bottom rails.
  const H = 0.85;
  const step = 0.17 + rand() * 0.04;
  lattice(p, w, H, -w / 2, 0.05, D - 0.04, step, wl);
  sideLattice(p, D - 0.06, H, -w / 2 + 0.03, 0.05, step, wl);
  sideLattice(p, D - 0.06, H, w / 2 - 0.03, 0.05, step, wl);
  for (const y of [0.04, H + 0.08]) {
    add(p, "wood", box([w, 0.07, 0.07], [0, y, D - 0.04], wd));
    for (const s of [-1, 1]) add(p, "wood", box([0.07, 0.07, D], [(s * (w - 0.07)) / 2, y, D / 2], wd));
  }
  add(p, "paint", box([w, 0.04, 0.09], [0, H + 0.135, D - 0.04], PAINT.snow));
  // Slender turned posts up to the canopy.
  const postH = 1.55;
  const nPost = Math.max(3, Math.round(w / 0.8) + 1);
  for (let i = 0; i < nPost; i++) {
    const x = -w / 2 + 0.04 + (i * (w - 0.08)) / (nPost - 1);
    add(p, "wood", box([0.07, H + postH, 0.07], [x, (H + postH) / 2, D - 0.04], wd));
    add(p, "wood", box([0.11, 0.1, 0.11], [x, H + 0.35, D - 0.04], wl)); // turned collar
  }
  // Canopy: wooden boards sloping outward, with snow and a fringe of small pendants.
  const cy = H + postH + 0.05;
  const tilt = 0.18;
  add(p, "wood", box([w + 0.35, 0.06, D + 0.35], [0, cy + 0.06, (D + 0.35) / 2], wd, [tilt, 0, 0]));
  add(p, "paint", box([w + 0.1, 0.05, D + 0.05], [0, cy + 0.115, (D + 0.3) / 2], PAINT.snow, [tilt, 0, 0]));
  const fz = D + 0.33;
  const fy = cy + 0.06 - Math.sin(tilt) * ((D + 0.35) / 2) - 0.02;
  add(p, "wood", box([w + 0.35, 0.08, 0.04], [0, fy, fz], wd));
  for (let x = -w / 2 - 0.1; x <= w / 2 + 0.1; x += 0.14) {
    add(p, "wood", box([0.05, 0.14, 0.03], [x, fy - 0.11, fz], wl));
  }
  return p;
}
