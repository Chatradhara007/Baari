import { add, box, emptyParts, type Parts } from "./geo";
import { PAINT, WOOD } from "./materials";
import { pick, type Rand } from "../rng";

/** A panelled wooden door, bottom at y = 0 on a wall plane z = 0 facing +z, with a step and lintel. */
export function door({ w = 1.0, h = 2.2, rand }: { w?: number; h?: number; rand: Rand }): Parts {
  const p = emptyParts();
  const t = 0.1;
  const leaf = pick(rand, [WOOD.walnut, WOOD.painted, "#5B3B2B"]);
  add(
    p,
    "wood",
    box([t, h, 0.16], [-w / 2 - t / 2, h / 2, 0.06], WOOD.deodar),
    box([t, h, 0.16], [w / 2 + t / 2, h / 2, 0.06], WOOD.deodar),
    box([w, h, 0.06], [0, h / 2, 0.01], leaf),
    // Raised panels: two per leaf half.
    ...[-1, 1].flatMap((s) => [
      box([w / 2 - 0.16, h * 0.32, 0.03], [(s * w) / 4, h * 0.27, 0.05], leaf),
      box([w / 2 - 0.16, h * 0.38, 0.03], [(s * w) / 4, h * 0.7, 0.05], leaf),
    ]),
  );
  add(
    p,
    "paint",
    box([w + 0.5, 0.18, 0.22], [0, h + 0.09, 0.08], PAINT.concrete),
    box([w + 0.6, 0.16, 0.45], [0, 0.08, 0.22], PAINT.concrete),
    box([w + 0.5, 0.05, 0.4], [0, 0.18, 0.22], PAINT.snow),
  );
  return p;
}
