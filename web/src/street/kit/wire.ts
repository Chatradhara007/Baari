import { BufferGeometry, CatmullRomCurve3, TubeGeometry, Vector3 } from "three";
import { range, type Rand } from "../rng";

export interface WireOpts {
  /** Mid-span sag as a fraction of span length (plan: 0.02-0.06). */
  sag?: number;
  /** Extra random droop, also a fraction of length, added to sag. */
  droop?: number;
  radius?: number;
  /** Sideways sway at mid-span, metres (wind, slack). */
  sway?: number;
  rand?: Rand;
  /** Low detail for spans out in the fog: half the tube segments, 3 sides instead of 4. */
  far?: boolean;
}

/**
 * A hanging wire from a to b: a catenary approximated by a parabola (mid-point lowered by
 * (sag + droop) x length), sampled and swept as a thin tube. Main lines 0.02 m, service and
 * clutter 0.012 m radius.
 */
export function wire(a: Vector3, b: Vector3, { sag = 0.03, droop = 0, radius = 0.012, sway = 0, rand, far = false }: WireOpts = {}): BufferGeometry {
  const len = a.distanceTo(b);
  const dip = (sag + droop) * len;
  const side = new Vector3().subVectors(b, a).cross(new Vector3(0, 1, 0));
  if (side.lengthSq() > 1e-6) side.normalize();
  const n = Math.max(8, Math.min(28, Math.round(len * 1.2)));
  const jitter = rand ? range(rand, -0.15, 0.15) : 0;
  const pts: Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const bell = 4 * t * (1 - t);
    pts.push(
      new Vector3()
        .lerpVectors(a, b, t)
        .addScaledVector(new Vector3(0, -1, 0), dip * bell * (1 + jitter * (t - 0.5)))
        .addScaledVector(side, sway * Math.sin(Math.PI * t)),
    );
  }
  const g = new TubeGeometry(new CatmullRomCurve3(pts), far ? n : n * 2, radius, far ? 3 : 4, false);
  g.deleteAttribute("uv");
  return g;
}
