import { Vector3 } from "three";
import { add, box, cyl, emptyParts, type Parts } from "./geo";
import { PAINT } from "./materials";
import type { Rand } from "../rng";
import { ARM, LINE_OFFSETS } from "./pole";

export interface TransformerBuilt {
  parts: Parts;
  /** 3 HT pin-insulator tops on the top channel (incoming 11 kV), local. */
  ht: Vector3[];
  /** 3 drop-out fuse tops (HT jumpers go insulator -> fuse -> bushing), local. */
  fuses: Vector3[];
  /** 3 HT bushing tops, local. */
  bushings: Vector3[];
  /** LT arm insulator tops feeding the street main west (-x) and east (+x), 4 each, local. */
  ltWest: Vector3[];
  ltEast: Vector3[];
  /** Top of the centre HT bushing: where the trip spark starts. */
  spark: Vector3;
  /** Front face centre of the tank, for the health strip (step 6). */
  stripAt: Vector3;
}

const SPAN = 2.4; // distance between the two poles
const POLE_H = 11;
const PLATFORM_Y = 3.2;

/**
 * Pole-mounted distribution transformer on a two-pole H-frame (double-pole structure):
 * two PSC poles, a channel platform at 3.2 m with cross bracing below, the tank with
 * 12 radiator fins per side, conservator, 3 HT and 4 LT bushings, an HT channel with pin
 * insulators, drop-out fuses and lightning arresters, an LT arm, a distribution fuse box on
 * one leg, a red DANGER plate and anti-climb rings. Local frame: poles along x at
 * x = +/-1.2, z = 0; the lane is on +z. Two LT arms (one on each leg) run across the lane at
 * the poles' main-arm height, centred on `lineZ`, so the street main leaves the transformer
 * parallel to the pole line. This is the hero object.
 */
export function transformer({ rand, lineZ }: { rand: Rand; lineZ: number }): TransformerBuilt {
  const p = emptyParts();
  const metal = PAINT.darkMetal;
  for (const s of [-1, 1]) {
    const x = (s * SPAN) / 2;
    add(p, "paint", cyl(0.19, POLE_H, [x, POLE_H / 2, 0], PAINT.pole, [0, Math.PI / 4, 0], 4, 0.1));
    add(p, "paint", box([0.55, 0.3, 0.55], [x, 0.15, 0], PAINT.concrete));
    // Barbed anti-climb rings.
    for (const y of [2.55, 2.7]) add(p, "paint", cyl(0.26, 0.03, [x, y, 0], "#3B3F43", undefined, 10));
  }
  // Platform: two channels along x, cross members, grating.
  for (const z of [-0.42, 0.42]) add(p, "paint", box([SPAN + 0.5, 0.16, 0.07], [0, PLATFORM_Y, z], metal));
  for (const x of [-0.7, 0, 0.7]) add(p, "paint", box([0.07, 0.07, 0.95], [x, PLATFORM_Y + 0.1, 0], metal));
  add(p, "paint", box([1.7, 0.04, 0.9], [0, PLATFORM_Y + 0.15, 0], "#4A4F54"));
  // X bracing between the poles under the platform.
  const bh = PLATFORM_Y - 0.9;
  const blen = Math.hypot(SPAN, bh);
  const bang = Math.atan2(bh, SPAN);
  for (const s of [-1, 1]) add(p, "paint", box([blen, 0.06, 0.04], [0, 0.6 + bh / 2, 0.12 * s], metal, [0, 0, s * bang]));

  // Tank with radiator fins on the two long faces (+/- z).
  const tw = 1.2;
  const th = 1.1;
  const td = 0.8;
  const ty = PLATFORM_Y + 0.17 + th / 2;
  add(p, "paint", box([tw, th, td], [0, ty, 0], PAINT.tank));
  add(p, "paint", box([tw + 0.08, 0.06, td + 0.08], [0, ty + th / 2 + 0.03, 0], PAINT.tank));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const x = -tw / 2 + 0.07 + (i * (tw - 0.14)) / 11;
      add(p, "paint", box([0.022, th * 0.82, 0.2], [x, ty - 0.03, s * (td / 2 + 0.1)], PAINT.tank));
    }
  }
  add(p, "paint", box([0.32, 0.22, 0.02], [0.3, ty + 0.15, td / 2 + 0.205], "#C9C4B5")); // rating plate
  // Conservator on two legs, with a breather pipe.
  const cy = ty + th / 2 + 0.42;
  add(p, "paint", cyl(0.16, 0.9, [0, cy, -0.2], PAINT.tank, [0, 0, Math.PI / 2], 12));
  for (const x of [-0.3, 0.3]) add(p, "paint", box([0.05, 0.3, 0.05], [x, cy - 0.22, -0.2], PAINT.tank));
  add(p, "paint", cyl(0.025, 0.35, [0.5, cy - 0.15, -0.2], metal, undefined, 6));

  // HT bushings (brown porcelain, stacked sheds) and LT bushings (small, white).
  const top = ty + th / 2 + 0.06;
  let spark = new Vector3();
  const bushings: Vector3[] = [];
  for (const x of [-0.38, 0, 0.38]) {
    bushings.push(new Vector3(x, top + 0.44, 0.12));
    for (let k = 0; k < 4; k++) add(p, "paint", cyl(0.075 - k * 0.006, 0.05, [x, top + 0.05 + k * 0.09, 0.12], PAINT.htPorcelain, undefined, 8));
    add(p, "paint", cyl(0.03, 0.42, [x, top + 0.21, 0.12], PAINT.htPorcelain, undefined, 6));
    if (x === 0) spark = new Vector3(x, top + 0.44, 0.12);
  }
  for (const x of [-0.39, -0.13, 0.13, 0.39]) {
    for (let k = 0; k < 2; k++) add(p, "paint", cyl(0.045, 0.05, [x, top + 0.04 + k * 0.07, 0.3], PAINT.porcelain, undefined, 6));
  }

  // HT channel on top with pin insulators; drop-out fuses and arresters below it.
  const htY = POLE_H - 0.35;
  add(p, "paint", box([SPAN + 0.7, 0.12, 0.08], [0, htY, 0], metal));
  const ht: Vector3[] = [];
  for (const x of [-1.05, 0, 1.05]) {
    for (let k = 0; k < 3; k++) add(p, "paint", cyl(0.07, 0.05, [x, htY + 0.1 + k * 0.07, 0], PAINT.htPorcelain, undefined, 8));
    ht.push(new Vector3(x, htY + 0.32, 0));
  }
  const fuseY = htY - 0.75;
  add(p, "paint", box([SPAN + 0.4, 0.1, 0.07], [0, fuseY, 0.25], metal));
  const fuses: Vector3[] = [];
  for (const x of [-0.6, 0, 0.6]) {
    add(p, "paint", cyl(0.035, 0.45, [x, fuseY + 0.25, 0.33], "#2C2C2C", [0.35, 0, 0], 6)); // DO fuse barrel
    add(p, "paint", cyl(0.05, 0.12, [x, fuseY + 0.06, 0.31], PAINT.porcelain, undefined, 6));
    for (let k = 0; k < 3; k++) add(p, "paint", cyl(0.05, 0.05, [x + 0.25, fuseY + 0.1 + k * 0.06, 0.25], "#8C9095", undefined, 8)); // arrester
    fuses.push(new Vector3(x, fuseY + 0.02, 0.4));
  }
  // LT arms: one per leg, across the lane at the main-arm height, centred on lineZ.
  const ltArm = (x: number) => {
    add(p, "paint", box([0.1, 0.1, 1.9], [x, ARM.main, lineZ], metal));
    return LINE_OFFSETS.map((dz) => {
      add(p, "paint", cyl(0.056, 0.1, [x, ARM.main + 0.1, lineZ + dz], PAINT.porcelain, undefined, 8));
      add(p, "paint", cyl(0.075, 0.04, [x, ARM.main + 0.17, lineZ + dz], PAINT.porcelain, undefined, 8));
      return new Vector3(x, ARM.main + 0.22, lineZ + dz);
    });
  };
  const ltWest = ltArm(-SPAN / 2);
  const ltEast = ltArm(SPAN / 2);
  // LT cable risers from the tank up each leg to its arm.
  for (const s of [-1, 1]) add(p, "paint", cyl(0.05, ARM.main - ty, [s * (SPAN / 2 - 0.2), (ARM.main + ty) / 2, -0.15], "#151719", undefined, 6));

  // Distribution fuse box on one leg, LT cable riser, DANGER plate on the lane side.
  const leg = rand() < 0.5 ? -1 : 1;
  const lx = (leg * SPAN) / 2;
  add(p, "paint", box([0.6, 0.8, 0.3], [lx, 1.8, 0.3], "#7D8287"));
  add(p, "paint", box([0.62, 0.05, 0.34], [lx, 2.23, 0.3], PAINT.snow));
  add(p, "paint", cyl(0.04, ty - 2.2, [lx * 0.75, (ty + 2.2) / 2, 0.32], "#151719", undefined, 6));
  add(p, "paint", box([0.34, 0.26, 0.02], [-lx, 2.2, 0.2], PAINT.danger));
  add(p, "paint", box([0.24, 0.04, 0.025], [-lx, 2.2, 0.2], "#F2EFE8"));

  return { parts: p, ht, fuses, bushings, ltWest, ltEast, spark, stripAt: new Vector3(0, ty, td / 2 + 0.21) };
}

export const TX_POLE_H = POLE_H;
