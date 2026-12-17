import { add, box, emptyParts, type Parts } from "./geo";
import { PAINT, SHUTTER_COLORS, AWNING_COLORS } from "./materials";
import { pick, range, type Rand } from "../rng";

export interface ShopOpts {
  /** Shutter centres (x) on the wall plane z = 0, facing +z, ground at y = 0. */
  xs: number[];
  shutterW: number;
  /** Awning span along x: [from, to]. */
  span: [number, number];
  rand: Rand;
}

export const SHUTTER_H = 2.5;

/**
 * Evening-market shop front: rolling steel shutters (ribbed tin), a shutter box above each,
 * and a 1.2 m deep tin or tarpaulin awning with snow on it. One shutter may be half up,
 * showing a dark interior (lit later by telemetry, step 6).
 */
export function shopFront({ xs, shutterW, span, rand }: ShopOpts): Parts {
  const p = emptyParts();
  const halfUp = rand() < 0.35 ? Math.floor(rand() * xs.length) : -1;
  for (const [k, x] of xs.entries()) {
    const c = pick(rand, SHUTTER_COLORS);
    if (k === halfUp) {
      const open = range(rand, 0.9, 1.3);
      add(p, "tin", box([shutterW, SHUTTER_H - open, 0.05], [x, open + (SHUTTER_H - open) / 2, 0.03], c));
      add(p, "paint", box([shutterW, open, 0.05], [x, open / 2, -0.4], "#0A0C0E"));
    } else {
      add(p, "tin", box([shutterW, SHUTTER_H, 0.05], [x, SHUTTER_H / 2, 0.03], c));
    }
    add(p, "paint", box([shutterW + 0.12, 0.32, 0.3], [x, SHUTTER_H + 0.16, 0.12], PAINT.darkMetal));
    add(p, "paint", box([shutterW + 0.2, 0.06, 0.25], [x, 0.03, 0.15], PAINT.concrete));
  }
  // Awning: sloped toward the lane, on two thin brackets.
  const [a, b] = span;
  const aw = b - a;
  const depth = range(rand, 1.0, 1.3);
  const y = SHUTTER_H + 0.45;
  const tilt = 0.22;
  const color = pick(rand, AWNING_COLORS);
  add(p, "tin", box([aw, 0.03, depth], [(a + b) / 2, y - Math.sin(tilt) * (depth / 2), depth / 2], color, [tilt, 0, 0]));
  add(p, "paint", box([aw - 0.1, 0.06, depth * 0.85], [(a + b) / 2, y - Math.sin(tilt) * (depth / 2) + 0.05, depth / 2 - 0.05], PAINT.snow, [tilt, 0, 0]));
  for (const x of [a + 0.1, b - 0.1]) {
    add(p, "paint", box([0.03, 0.03, depth], [x, y - Math.sin(tilt) * (depth / 2) - 0.08, depth / 2], PAINT.darkMetal, [tilt, 0, 0]));
  }
  return p;
}
