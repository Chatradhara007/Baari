import { Vector3 } from "three";
import { add, box, cyl, emptyParts, type Parts, type Vec3 } from "./geo";
import { PAINT } from "./materials";
import { range, type Rand } from "../rng";

export interface PoleOpts {
  h?: number;
  rand: Rand;
  /** Which way the lane is from the pole (+1: +z, -1: -z). Arms and the lamp lean over it. */
  laneSide: 1 | -1;
  lamp?: boolean;
}

export interface PoleBuilt {
  parts: Parts;
  /** Tops of the 4 LT insulators (3 phases + neutral), pole-local. */
  lt: Vector3[];
  /** Underside of the sodium lamp head (where the glass goes), pole-local, if any. */
  lamp?: Vector3;
}

/**
 * A 9 m PSC distribution pole (tapered, square section) as used across J&K, with an LT
 * crossarm and 4 pin insulators, an optional second arm, a junction box, sometimes a meter
 * or a coil of spare cable, an anti-climb ring, and a sodium street-lamp arm over the lane.
 * Origin at the foot; the caller applies position and the random 0-3 deg tilt.
 */
export function pole({ h = 11, rand, laneSide, lamp = false }: PoleOpts): PoleBuilt {
  const p = emptyParts();
  // Square tapered shaft: a 4-sided cylinder turned 45 deg. 11 m so the tops clear the
  // 3-storey eaves (~10 m) and read against the sky; weathered light concrete.
  add(p, "paint", cyl(0.22, h, [0, h / 2, 0], PAINT.pole, [0, Math.PI / 4, 0], 4, 0.12));
  add(p, "paint", box([0.6, 0.3, 0.6], [0, 0.15, 0], PAINT.concrete));
  add(p, "paint", box([0.2, 0.08, 0.2], [0, h + 0.04, 0], PAINT.darkMetal)); // cap
  // Steel clamp bands where arms and boxes are bolted on.
  for (const y of [h - 0.55, h - 1.45, 2.85, 4.1]) add(p, "paint", box([0.3, 0.06, 0.3], [0, y, 0], "#6A6F74", [0, Math.PI / 4, 0]));

  // LT crossarm across the line direction (along z), insulators on top.
  const armY = h - 0.35;
  add(p, "paint", box([0.1, 0.1, 1.9], [0, armY, 0], "#4A4F55"));
  add(p, "paint", box([0.05, 0.05, 0.9], [0, armY - 0.35, 0.35], PAINT.darkMetal, [0.75, 0, 0]));
  const lt: Vector3[] = [];
  for (const z of [-0.7, -0.25, 0.25, 0.7]) {
    add(p, "paint", cyl(0.055, 0.1, [0, armY + 0.1, z], PAINT.porcelain, undefined, 8));
    add(p, "paint", cyl(0.075, 0.04, [0, armY + 0.17, z], PAINT.porcelain, undefined, 8));
    lt.push(new Vector3(0, armY + 0.22, z));
  }
  {
    // Second arm with insulators for service connections (always: it gives the pole its read).
    const y2 = armY - 0.9;
    add(p, "paint", box([0.09, 0.09, 1.4], [0, y2, 0], "#4A4F55"));
    for (const z of [-0.55, 0, 0.55]) add(p, "paint", cyl(0.05, 0.13, [0, y2 + 0.11, z], PAINT.porcelain, undefined, 8));
  }

  // Junction box, maybe a meter, maybe a coil of spare cable, anti-climb ring.
  add(p, "paint", box([0.35, 0.5, 0.22], [0.2, range(rand, 2.4, 3.2), 0], "#7D8287"));
  if (rand() < 0.6) add(p, "paint", box([0.22, 0.3, 0.14], [-0.18, range(rand, 3.4, 4.2), 0.05], "#C9C4B5"));
  if (rand() < 0.6) {
    const y = range(rand, 4.5, 6);
    for (let k = 0; k < 4; k++) add(p, "paint", cyl(0.26 - k * 0.012, 0.025, [0.1, y + k * 0.03, 0], "#151719", [0, 0, 0], 10));
  }
  add(p, "paint", cyl(0.2, 0.05, [0, 2.7, 0], PAINT.darkMetal, undefined, 8));

  let lampAt: Vector3 | undefined;
  if (lamp) {
    // Pipe arm out over the lane, rising 0.5 m, and a sodium lamp head.
    const y = h - 1.6;
    const reach = 1.6;
    const ang = Math.atan2(0.5, reach);
    add(p, "paint", cyl(0.035, Math.hypot(reach, 0.5), [0, y + 0.25, (laneSide * reach) / 2], PAINT.darkMetal, [laneSide * (Math.PI / 2 - ang), 0, 0], 6));
    add(p, "paint", box([0.25, 0.12, 0.5], [0, y + 0.5, laneSide * (reach + 0.15)], PAINT.lampHead));
    // The glass under the head is a separate mesh in the street (it switches with power).
    lampAt = new Vector3(0, y + 0.42, laneSide * (reach + 0.15));
  }
  return { parts: p, lt, lamp: lampAt };
}

/** Random tilt of 0-3 deg about a random horizontal axis, as Euler x/z. */
export function poleTilt(rand: Rand): Vec3 {
  const t = (range(rand, 0, 3) * Math.PI) / 180;
  const a = rand() * Math.PI * 2;
  return [t * Math.cos(a), 0, t * Math.sin(a)];
}
