/**
 * Seeded layout of the 12 homes, B1-B12 (docs/3d-plan.md, "Scene layout").
 * South row B1-B6 with frontage z = -4, north row B7-B12 with frontage z = +4, both from
 * x = 0 to x = 60, west to east. Houses are pressed together (gaps 0-0.3 m) and set back
 * 0-0.8 m. To fill 60 m with 6 houses, widths are ~8.5-11.5 m (team decision, 17 Dec:
 * the plan's 4-6.5 m only fills ~32 m and would leave no homes at x = 50-60).
 */
import { createRng, int, pick, range, shuffle, type Rand } from "../rng";
import type { HouseSpec, WallStyle } from "./house";
import { PLASTER_TINTS, ROOF_COLORS } from "./materials";

export const ROW_START = 0;
export const ROW_END = 60;
export const FRONTAGE_Z = 4;

export interface Placed {
  id: string;
  /** 0-based home index; homes[i] in telemetry maps to B(i+1). */
  index: number;
  row: "south" | "north";
  /** Centre of the facade along the lane. */
  x: number;
  /** Facade line (frontage plus setback), signed. */
  z: number;
  /** Yaw: south row faces +z, north row faces -z. */
  rotY: number;
  setback: number;
  spec: HouseSpec;
  seed: number;
}

function pickNot<T>(rand: Rand, items: readonly T[], not: T | undefined): T {
  const pool = items.filter((i) => i !== not);
  return pick(rand, pool.length ? pool : items);
}

function row(rand: Rand, name: "south" | "north", first: number): Placed[] {
  const n = 6;
  const raw = Array.from({ length: n }, () => range(rand, 8.5, 11.5));
  const gaps = Array.from({ length: n - 1 }, () => range(rand, 0, 0.3));
  const k = (ROW_END - ROW_START - gaps.reduce((a, b) => a + b, 0)) / raw.reduce((a, b) => a + b, 0);
  const widths = raw.map((w) => w * k);
  const out: Placed[] = [];
  let x = ROW_START;
  let prev: HouseSpec | undefined;
  for (let i = 0; i < n; i++) {
    const w = widths[i];
    const setback = range(rand, 0, 0.8);
    let floors = int(rand, 2, 3);
    let plinth = range(rand, 0.15, 0.6);
    // B1 sits ~5 m in front of the hero camera (-6, 14, -16): keep it low so the view clears it.
    if (name === "south" && i === 0) [floors, plinth] = [2, 0.2];
    // Never two equal heights side by side: equal storeys must differ in plinth by >= 0.3 m.
    if (prev && prev.floors === floors && Math.abs(prev.plinth - plinth) < 0.3) {
      if (rand() < 0.5) floors = floors === 2 ? 3 : 2;
      else plinth = prev.plinth < 0.35 ? prev.plinth + 0.3 : prev.plinth - 0.3;
    }
    const wall = pick<WallStyle>(rand, ["plaster", "plaster", "brickGround", "brickGround", "brick"]);
    const spec: HouseSpec = {
      w,
      d: range(rand, 6, 8),
      floors,
      plinth,
      wall,
      plasterTint: pickNot(rand, PLASTER_TINTS, prev?.plasterTint as never),
      roofColor: pickNot(rand, ROOF_COLORS, prev?.roofColor as never),
      balcony: null,
      shop: false,
      overhang: rand() < 0.55 ? range(rand, 0.3, 0.6) : 0,
      roofFacing: "side",
    };
    const sign = name === "south" ? -1 : 1;
    out.push({
      id: `B${first + i + 1}`,
      index: first + i,
      row: name,
      x: x + w / 2,
      z: sign * (FRONTAGE_Z + setback),
      rotY: name === "south" ? 0 : Math.PI,
      setback,
      spec,
      seed: Math.floor(rand() * 2 ** 31),
    });
    x += w + (gaps[i] ?? 0);
    prev = spec;
  }
  return out;
}

/** About a third of homes get the carved Kashmiri balcony; a couple more get a plain rail. */
function assignBalconies(rand: Rand, houses: Placed[]) {
  const order = shuffle(rand, houses.map((_, i) => i));
  // The hero camera sees the north facades, so 3 of the 4 carved ones go there.
  const north = order.filter((i) => houses[i].row === "north");
  const south = order.filter((i) => houses[i].row === "south");
  const carved = [...north.slice(0, 3), ...south.slice(0, 1)];
  const rail = [...north.slice(3, 4), ...south.slice(1, 2)];
  carved.forEach((i) => (houses[i].spec.balcony = "carved"));
  rail.forEach((i) => (houses[i].spec.balcony = "rail"));
}

/**
 * Evening-market lane (reference photos of old Srinagar): half the ground floors are shops
 * (plan said 4; the references show most lanes lined with shutters), and 4 houses turn a
 * timber gable to the lane. Spread over both rows.
 */
function assignShopsAndGables(rand: Rand, houses: Placed[]) {
  for (const r of ["south", "north"] as const) {
    const idx = shuffle(rand, houses.flatMap((h, i) => (h.row === r ? [i] : [])));
    idx.slice(0, 3).forEach((i) => (houses[i].spec.shop = true));
    // Not B1: it stands right in front of the hero camera and must stay low.
    shuffle(rand, idx.filter((i) => i !== 0)).slice(0, 2).forEach((i) => (houses[i].spec.roofFacing = "gable"));
  }
}

export function streetLayout(seed: number): Placed[] {
  const rand = createRng(seed);
  const houses = [...row(rand, "south", 0), ...row(rand, "north", 6)];
  assignBalconies(rand, houses);
  assignShopsAndGables(rand, houses);
  return houses;
}
