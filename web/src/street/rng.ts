/**
 * Seeded random numbers for the street scene.
 * The same seed always gives the same layout, in every load and in both twin copies.
 * Algorithm: mulberry32 (32-bit state, period 2^32).
 */

export const STREET_SEED = 42;

export type Rand = () => number;

/** Returns a function that gives floats in [0, 1), deterministic for a given seed. */
export function createRng(seed: number = STREET_SEED): Rand {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Float in [min, max). */
export function range(rand: Rand, min: number, max: number): number {
  return min + (max - min) * rand();
}

/** Integer in [min, max], both ends included. */
export function int(rand: Rand, min: number, max: number): number {
  return Math.floor(range(rand, min, max + 1));
}

/** One item of a non-empty list. */
export function pick<T>(rand: Rand, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)];
}

/** value * (1 ± spread), e.g. jitter(rand, 1, 0.08) for the ±8% scale rule. */
export function jitter(rand: Rand, value: number, spread: number): number {
  return value * (1 + range(rand, -spread, spread));
}

/** Fisher-Yates shuffle into a new array (same result in every JS engine, unlike sort). */
export function shuffle<T>(rand: Rand, items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
