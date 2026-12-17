import { Vector3 } from "three";
import { add, box, cyl, emptyParts, type Parts, type Vec3 } from "./geo";
import { PAINT } from "./materials";
import { range, type Rand } from "../rng";

/**
 * Standard arm heights, the same on every pole and on the transformer frame, so the
 * conductors run level and parallel from pole to pole (an organised distribution line).
 */
export const ARM = { top: 10.6, main: 9.3, service: 8.4, lamp: 7.4, telecom: 6.6 } as const;
/** Conductor positions across the main arm (3 phases + neutral), relative to the pole. */
export const LINE_OFFSETS = [-0.7, -0.25, 0.25, 0.7] as const;
const SERVICE_OFFSETS = [-0.45, 0, 0.45] as const;

export interface PoleOpts {
  h?: number;
  rand: Rand;
  /** Which way the lane is from the pole (+1: +z, -1: -z). The lamp leans over it. */
  laneSide: 1 | -1;
  lamp?: boolean;
}

export interface PoleBuilt {
  parts: Parts;
  /** Main LT arm insulator tops (4 conductors), pole-local. */
  lt: Vector3[];
  /** Service arm insulator tops, where house drops are taken from, pole-local. */
  service: Vector3[];
  /** Telecom cable clamp, pole-local. */
  telecom: Vector3;
  /** Underside of the sodium lamp head (where the glass goes), pole-local, if any. */
  lamp?: Vector3;
}

function arm(p: Parts, y: number, len: number, offsets: readonly number[], r: number): Vector3[] {
  add(p, "paint", box([0.1, 0.1, len], [0, y, 0], "#4A4F55"));
  // Two diagonal braces from the pole to the arm.
  for (const s of [-1, 1]) add(p, "paint", box([0.04, 0.04, 0.75], [0, y - 0.25, s * 0.28], "#4A4F55", [s * -0.85, 0, 0]));
  return offsets.map((z) => {
    add(p, "paint", cyl(r * 0.75, 0.1, [0, y + 0.1, z], PAINT.porcelain, undefined, 8));
    add(p, "paint", cyl(r, 0.04, [0, y + 0.17, z], PAINT.porcelain, undefined, 8));
    return new Vector3(0, y + 0.22, z);
  });
}

/**
 * An 11 m PSC distribution pole (tapered, square section) as used across J&K: a top arm,
 * the main LT arm (4 insulators), a service arm for house drops, clamp bands, a junction
 * box, sometimes a meter or a coil of cable, an anti-climb ring and an optional sodium
 * street lamp over the lane. Arms run across the lane (z), so the line runs along x.
 * Origin at the foot; the caller applies position and a small tilt.
 */
export function pole({ h = 11, rand, laneSide, lamp = false }: PoleOpts): PoleBuilt {
  const p = emptyParts();
  add(p, "paint", cyl(0.22, h, [0, h / 2, 0], PAINT.pole, [0, Math.PI / 4, 0], 4, 0.12));
  add(p, "paint", box([0.6, 0.3, 0.6], [0, 0.15, 0], PAINT.concrete));
  add(p, "paint", box([0.2, 0.08, 0.2], [0, h + 0.04, 0], PAINT.darkMetal));
  for (const y of [ARM.top, ARM.main, ARM.service, ARM.telecom, 2.85]) {
    add(p, "paint", box([0.3, 0.06, 0.3], [0, y - 0.12, 0], "#6A6F74", [0, Math.PI / 4, 0]));
  }

  arm(p, ARM.top, 1.0, [-0.3, 0.3], 0.06);
  const lt = arm(p, ARM.main, 1.9, LINE_OFFSETS, 0.075);
  const service = arm(p, ARM.service, 1.3, SERVICE_OFFSETS, 0.06);
  const telecom = new Vector3(0, ARM.telecom, laneSide * 0.25);
  add(p, "paint", box([0.06, 0.06, 0.3], [0, ARM.telecom, laneSide * 0.13], "#4A4F55"));

  // Junction box, maybe a meter, maybe a coil of spare cable, anti-climb ring.
  add(p, "paint", box([0.35, 0.5, 0.22], [0.2, range(rand, 2.4, 3.2), 0], "#7D8287"));
  if (rand() < 0.6) add(p, "paint", box([0.22, 0.3, 0.14], [-0.18, range(rand, 3.4, 4.2), 0.05], "#C9C4B5"));
  if (rand() < 0.5) {
    const y = range(rand, 4.5, 5.6);
    for (let k = 0; k < 4; k++) add(p, "paint", cyl(0.26 - k * 0.012, 0.025, [0.1, y + k * 0.03, 0], "#151719", [0, 0, 0], 10));
  }
  add(p, "paint", cyl(0.22, 0.05, [0, 2.7, 0], PAINT.darkMetal, undefined, 8));

  let lampAt: Vector3 | undefined;
  if (lamp) {
    // Pipe arm out over the lane, rising 0.5 m, and a sodium lamp head.
    const y = ARM.lamp;
    const reach = 1.6;
    const ang = Math.atan2(0.5, reach);
    add(p, "paint", cyl(0.035, Math.hypot(reach, 0.5), [0, y + 0.25, (laneSide * reach) / 2], PAINT.darkMetal, [laneSide * (Math.PI / 2 - ang), 0, 0], 6));
    add(p, "paint", box([0.25, 0.12, 0.5], [0, y + 0.5, laneSide * (reach + 0.15)], PAINT.lampHead));
    lampAt = new Vector3(0, y + 0.42, laneSide * (reach + 0.15));
  }
  return { parts: p, lt, service, telecom, lamp: lampAt };
}

/**
 * Small tilt about a random horizontal axis. The plan says 0-3 deg; kept to 0-1 deg so the
 * parallel conductors stay visibly parallel (organised network, team feedback 17 Dec).
 */
export function poleTilt(rand: Rand): Vec3 {
  const t = (range(rand, 0, 1) * Math.PI) / 180;
  const a = rand() * Math.PI * 2;
  return [t * Math.cos(a), 0, t * Math.sin(a)];
}
