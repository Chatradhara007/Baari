/**
 * Poles P1-P4, the H-frame transformer at x = 22 south, and every wire: the 3-conductor main
 * (TX -> P1, TX -> P2, P2 -> P3 and P2 -> P4 across the lane), 1-2 service drops per home,
 * the incoming HT line, and ~12 TV/internet cables. Main and service wires take their colour
 * from the transformer load of the current telemetry frame (see Live.tsx).
 */
import { useEffect, useMemo } from "react";
import { BoxGeometry, Color, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Vector3, type BufferGeometry, type Material } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { addParts, box, cyl, emptyParts, mergeParts, xform } from "./kit/geo";
import { streetLayout, type Placed } from "./kit/layout";
import type { KitMaterials } from "./kit/materials";
import { floorZ, FLOOR_H } from "./kit/house";
import { pole, poleTilt } from "./kit/pole";
import { transformer } from "./kit/transformer";
import { wire } from "./kit/wire";
import { useStreetRefs } from "./refs";
import { STREET_SEED, createRng, int, pick, range, type Rand } from "./rng";

/** Plan positions. Poles stand on the snowbank lines (lane edge z = +/-3, frontage +/-4). */
export const POLES = [
  { id: "P1", x: 8, z: -3.4, lamp: true },
  { id: "P2", x: 36, z: -3.4, lamp: false },
  { id: "P3", x: 28, z: 3.4, lamp: false },
  { id: "P4", x: 52, z: 3.4, lamp: true },
] as const;
/** Transformer: south side at x = 22, 0.8 m into the lane from the snowbank (z = -3). */
export const TX_POS = { x: 22, z: -2.2 } as const;

/** Load bands for the wire colour (cold blue < 70 %, amber 70-100 %, red > 100 %). */
export const LOAD_COLORS = { cold: "#5B9BFF", amber: "#FFB020", red: "#FF3B30" } as const;
export const loadColor = (pct: number) => (pct < 70 ? LOAD_COLORS.cold : pct <= 100 ? LOAD_COLORS.amber : LOAD_COLORS.red);
/** Wires with no telemetry (normal evening before the recording) or no power. */
export const WIRE_IDLE = "#3A4048";

const toWorld = (m: Matrix4, v: Vector3) => v.clone().applyMatrix4(m);

/** A point on a house facade, in world coordinates: lx across the facade, y up, z out. */
function facadePoint(h: Placed, lx: number, y: number, out = 0.12): Vector3 {
  const f = y > h.spec.plinth + FLOOR_H ? 1 : 0;
  const lz = floorZ(h.spec, f) + out;
  const s = h.row === "south" ? 1 : -1; // rotY 0 or PI
  return new Vector3(h.x + s * lx, y, h.z + s * lz);
}

function eaveOf(h: Placed) {
  return h.spec.plinth + h.spec.floors * FLOOR_H;
}

interface Network {
  root: Group;
  tx: Group;
  spark: Object3D;
  powerMat: MeshStandardMaterial;
  lampGlass: Mesh<never, Material>;
  lamps: Vector3[];
  /** Per home: index ranges of its service drops in the power-wire geometry. */
  drops: Record<string, { start: number; count: number }[]>;
  dispose: () => void;
}

export function buildNetwork(seed: number, mats: KitMaterials): Network {
  const rand = createRng(seed + 101);
  const layout = streetLayout(seed);
  const root = new Group();
  root.name = "infra";

  // Poles, merged into one mesh.
  const poleParts = emptyParts();
  const poleLt: Vector3[][] = [];
  const lamps: Vector3[] = [];
  for (const P of POLES) {
    const laneSide = P.z < 0 ? 1 : -1;
    const built = pole({ rand, laneSide, lamp: P.lamp });
    const m = xform([P.x, 0, P.z], poleTilt(rand));
    addParts(poleParts, built.parts, m);
    poleLt.push(built.lt.map((v) => toWorld(m, v)));
    if (built.lamp) lamps.push(toWorld(m, built.lamp));
  }
  // Service brackets on each facade where drops land: built below, with the wires.
  const brackets = emptyParts();

  // Transformer: its own group and mesh, so it can be picked (click card) and animated.
  const txBuilt = transformer({ rand });
  const txMerged = mergeParts(txBuilt.parts, [0, 0]);
  const txMesh = new Mesh(txMerged.geometry, txMerged.slots.map((s) => mats[s]));
  txMesh.name = "transformer-body";
  txMesh.castShadow = txMesh.receiveShadow = true;
  const tx = new Group();
  tx.name = "transformer";
  tx.position.set(TX_POS.x, 0, TX_POS.z);
  tx.add(txMesh);
  const spark = new Object3D();
  spark.name = "spark-point";
  spark.position.copy(txBuilt.spark);
  const strip = new Object3D();
  strip.name = "health-strip-anchor";
  strip.position.copy(txBuilt.stripAt);
  tx.add(spark, strip);
  tx.userData = { kind: "transformer", id: "DT-07" };
  tx.updateMatrixWorld(true);
  const txM = tx.matrixWorld.clone();
  const txLt = txBuilt.lt.map((v) => toWorld(txM, v));
  const txHt = txBuilt.ht.map((v) => toWorld(txM, v));

  // Power wires: main line (3 conductors per span) and service drops.
  const power: BufferGeometry[] = [];
  const drops: Network["drops"] = {};
  const span = (a: Vector3[], b: Vector3[], sag: number) => {
    for (let k = 0; k < 3; k++) power.push(wire(a[k], b[k], { sag, droop: range(rand, 0, 0.01), radius: 0.02, rand }));
  };
  const [p1, p2, p3, p4] = poleLt;
  span(txLt, p1, 0.025);
  span(txLt, p2, 0.025);
  span(p2, p3, 0.03);
  span(p2, p4, 0.035); // long diagonal across the lane: the far end hangs low

  const sources = [txLt, ...poleLt];
  let indexCount = power.reduce((n, g) => n + (g.index?.count ?? 0), 0);
  for (const h of layout) {
    const nDrops = rand() < 0.5 ? 1 : 2;
    drops[h.id] = [];
    for (let k = 0; k < nDrops; k++) {
      const top = Math.min(7, eaveOf(h) - 0.6);
      const y = range(rand, 4.5, Math.max(4.6, top));
      const lx = range(rand, -h.spec.w / 2 + 0.6, h.spec.w / 2 - 0.6);
      const anchor = facadePoint(h, lx, y);
      // Nearest pole or the TX; take one of its 4 insulators.
      const src = sources
        .map((s) => s[int(rand, 0, 3)])
        .reduce((best, v) => (v.distanceTo(anchor) < best.distanceTo(anchor) ? v : best));
      const g = wire(src, anchor, { sag: range(rand, 0.03, 0.06), droop: range(rand, 0, 0.02), radius: 0.012, sway: range(rand, -0.1, 0.1), rand });
      drops[h.id].push({ start: indexCount, count: g.index?.count ?? 0 });
      indexCount += g.index?.count ?? 0;
      power.push(g);
      addParts(brackets, bracketAt(anchor, h));
    }
  }

  // Unpowered-colour wires: incoming 11 kV, HT jumpers, and TV/internet clutter.
  const dark: BufferGeometry[] = [];
  for (const v of txHt) dark.push(wire(v, new Vector3(-14, v.y + 0.4, v.z + 0.6), { sag: 0.02, radius: 0.018, rand }));
  for (const [k, v] of txLt.slice(0, 3).entries()) {
    dark.push(wire(txHt[k], v, { sag: 0.05, radius: 0.01, rand }));
  }
  const clutter = clutterWires(rand, layout, poleLt);
  dark.push(...clutter);

  const powerMat = new MeshStandardMaterial({ color: WIRE_IDLE, emissive: WIRE_IDLE, emissiveIntensity: 0.6, roughness: 0.5 });
  const darkMat = new MeshStandardMaterial({ color: "#16191C", roughness: 0.6 });
  const powerMesh = new Mesh(mergeGeometries(power), powerMat);
  powerMesh.name = "wires-power";
  const darkMesh = new Mesh(mergeGeometries(dark), darkMat);
  darkMesh.name = "wires-other";
  power.forEach((g) => g.dispose());
  dark.forEach((g) => g.dispose());

  addParts(poleParts, brackets);
  const pm = mergeParts(poleParts, [0, 0]);
  const poleMesh = new Mesh(pm.geometry, pm.slots.map((s) => mats[s]));
  poleMesh.name = "poles";
  poleMesh.castShadow = poleMesh.receiveShadow = true;

  // Sodium lamp glass: one small mesh for both lamps, switched by the live controller.
  const lampGlassMat = new MeshBasicMaterial({ color: new Color("#FFB25A").multiplyScalar(4) });
  const lampGlass = new Mesh(
    mergeGeometries(lamps.map((v) => new BoxGeometry(0.2, 0.03, 0.4).translate(v.x, v.y, v.z))),
    lampGlassMat,
  ) as unknown as Mesh<never, Material>;
  lampGlass.name = "lamp-glass";

  root.add(poleMesh, powerMesh, darkMesh, tx, lampGlass);
  return {
    root,
    tx,
    spark,
    powerMat,
    lampGlass,
    lamps,
    drops,
    dispose: () => {
      root.traverse((o) => (o as Mesh).geometry?.dispose());
      powerMat.dispose();
      darkMat.dispose();
      lampGlassMat.dispose();
    },
  };
}

/** Small steel bracket with an insulator where a service drop meets the facade. */
function bracketAt(at: Vector3, h: Placed) {
  const s = h.row === "south" ? 1 : -1;
  return {
    geo: {
      paint: [
        box([0.04, 0.04, 0.16], [at.x, at.y - 0.02, at.z - s * 0.05], "#3A3F44"),
        cyl(0.03, 0.08, [at.x, at.y + 0.02, at.z], "#D8D2C4", undefined, 6),
      ],
    },
    panes: [],
  };
}

/** ~12 TV / internet cables: across the lane between facades, along rows, pole to facade, some bundled. */
function clutterWires(rand: Rand, layout: Placed[], poleLt: Vector3[][]): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const south = layout.filter((h) => h.row === "south");
  const north = layout.filter((h) => h.row === "north");
  const fp = (h: Placed) => facadePoint(h, range(rand, -h.spec.w / 2 + 0.4, h.spec.w / 2 - 0.4), range(rand, 3.6, Math.min(7.5, eaveOf(h) - 0.4)), 0.05);
  const add = (a: Vector3, b: Vector3, bundle = 1) => {
    const sag = range(rand, 0.035, 0.08);
    const droop = rand() < 0.3 ? range(rand, 0.02, 0.05) : 0;
    for (let k = 0; k < bundle; k++) {
      const o = new Vector3(0, -k * 0.05, k * 0.03);
      out.push(wire(a.clone().add(o), b.clone().add(o), { sag: sag + k * 0.004, droop, radius: 0.01, sway: range(rand, -0.2, 0.2), rand }));
    }
  };
  for (let i = 0; i < 5; i++) add(fp(pick(rand, south)), fp(pick(rand, north)), rand() < 0.4 ? 2 : 1);
  for (let i = 0; i < 3; i++) {
    const row = rand() < 0.5 ? south : north;
    const k = int(rand, 0, row.length - 2);
    add(fp(row[k]), fp(row[k + 1 + (rand() < 0.5 ? 0 : Math.min(1, row.length - k - 2))]));
  }
  for (let i = 0; i < 4; i++) {
    const p = pick(rand, poleLt)[0].clone().add(new Vector3(0, -range(rand, 1.2, 2.4), 0));
    add(p, fp(pick(rand, layout)), rand() < 0.5 ? 3 : 1);
  }
  return out;
}

/** Mounts the network and publishes its live handles (wires, lamps, TX, spark point). */
export function Infra({ mats, seed = STREET_SEED }: { mats: KitMaterials; seed?: number }) {
  const net = useMemo(() => buildNetwork(seed, mats), [seed, mats]);
  useEffect(() => {
    useStreetRefs.getState().set({ tx: net.tx, spark: net.spark, powerWires: net.powerMat, lampGlass: net.lampGlass, lamps: net.lamps });
    return () => {
      useStreetRefs.getState().set({ tx: null, spark: null, powerWires: null, lampGlass: null, lamps: [] });
      net.dispose();
    };
  }, [net]);
  return <primitive object={net.root} />;
}
