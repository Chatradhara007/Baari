import { add, addParts, box, cyl, emptyParts, gable, xform, type ColorLike, type Parts, type Slot } from "./geo";
import { PAINT, WOOD } from "./materials";
import { range, type Rand } from "../rng";

export const ROOF_PITCH = (35 * Math.PI) / 180;

export interface RoofOpts {
  w: number;
  d: number;
  /** y of the wall top (eave line). */
  y: number;
  color: ColorLike;
  /** Wall slot and tint for the gable triangles, to match the top floor. */
  gableSlot: Slot;
  gableColor: ColorLike;
  rand: Rand;
  /** Overhang where the planes end (front/back for a side roof). Default 0.4. */
  eave?: number;
  /** Overhang past the gables. Default 0.15 (houses are pressed together). */
  side?: number;
}

/**
 * Pitched tin roof for a house whose facade is at z = 0 and back at z = -d.
 * Two planes at 35 deg, ridge along x, 0.4 m overhang front and back, 0.15 m at the sides
 * (houses are pressed together). Snow caps on both planes and a rounded snow ridge.
 */
export function roof({ w, d, y, color, gableSlot, gableColor, rand, eave = 0.4, side = 0.15 }: RoofOpts): Parts {
  const p = emptyParts();
  const a = ROOF_PITCH;
  const oh = eave;
  const run = d / 2 + oh;
  const slope = run / Math.cos(a);
  const rise = (d / 2) * Math.tan(a);
  const ridgeY = y + rise;
  const zr = -d / 2;
  const lx = w + 2 * side;
  const tinT = 0.05;

  add(
    p,
    gableSlot,
    gable(d, rise, 0.2, -w / 2, y, zr, gableColor),
    gable(d, rise, 0.2, w / 2 - 0.2, y, zr, gableColor),
  );

  for (const s of [1, -1] as const) {
    // s = 1 front plane (falls toward +z), s = -1 back plane.
    const n = [0, Math.cos(a), s * Math.sin(a)];
    const cz = zr + (s * run) / 2;
    const cy = ridgeY - (run / 2) * Math.tan(a) + tinT;
    add(p, "tin", box([lx, tinT, slope], [0, cy, cz], color, [s * a, 0, 0]));
    // Snow cap: thinner near the eave, never quite to the edge.
    // Snow slides off tin: patchy cover near the ridge, rusty corrugations show at the eaves.
    const st = range(rand, 0.04, 0.1);
    const cover = range(rand, 0.35, 0.7);
    const off = tinT / 2 + st / 2;
    const shift = (slope * (1 - cover)) / 2; // toward the ridge
    add(
      p,
      "paint",
      box(
        [lx - range(rand, 0.05, 0.3), st, slope * cover],
        [0, cy + n[1] * off + Math.sin(a) * shift, cz + n[2] * off - s * Math.cos(a) * shift],
        PAINT.snow,
        [s * a, 0, 0],
      ),
    );
    // Carved wooden fascia along the eave.
    const ez = zr + s * run;
    const ey = ridgeY - run * Math.tan(a);
    add(p, "wood", box([lx, 0.22, 0.05], [0, ey - 0.05, ez], WOOD.walnut));
  }
  add(p, "tin", box([lx, 0.08, 0.3], [0, ridgeY + 0.09, zr], color));
  add(p, "paint", cyl(0.13, lx - 0.25, [0, ridgeY + 0.12, zr], PAINT.snow, [0, 0, Math.PI / 2]));
  return p;
}

/** Height of the ridge above the eave for depth d. */
export const roofRise = (d: number) => (d / 2) * Math.tan(ROOF_PITCH);

/**
 * Gable-front roof (ridge across the lane, the gable faces the street), common in old
 * Srinagar lanes. Same frame as roof(): facade at z = 0, body to z = -d, width w along x.
 * The front gable is timber with a lattice attic opening; the eave projects 0.6 m over the lane.
 */
export function gableFrontRoof(o: Omit<RoofOpts, "eave" | "side">): Parts {
  const turned = roof({ ...o, w: o.d, d: o.w, eave: 0.12, side: 0.6 });
  const p = emptyParts();
  // Rotate +90 deg about y: local x (ridge) -> z, then shift so the body spans z in [-d, 0].
  return addParts(p, turned, xform([o.w / 2, 0, -o.d / 2], [0, Math.PI / 2, 0]));
}
