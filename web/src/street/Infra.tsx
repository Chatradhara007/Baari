/**
 * Poles P1-P4, the H-frame transformer at x = 22 south, and every wire, laid out as an
 * organised overhead LT distribution line: 4 level, parallel conductors (3 phases + neutral)
 * on matching arms, TX -> P1 -> west, TX -> P2 -> P3 (one crossing) -> P4 -> east; one
 * two-wire service drop per house from the nearest pole's service arm; one telecom cable per
 * pole line; the incoming 11 kV line and short HT jumpers at the transformer. Main and service
 * wires take their colour from the transformer load of the current telemetry frame (Live.tsx).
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
import { DomLabels, type DomLabel } from "./DomLabels";
import { useUi } from "../ui/uiStore";
import { STREET_SEED, createRng } from "./rng";

/**
 * Plan positions (x). Poles stand on the lane edge (z = +/-3) so the line runs straight and
 * parallel to the lane. P2 -> P4 from the plan is replaced by P3 -> P4 along the north side:
 * one lane crossing (P2 -> P3) instead of two keeps the network readable.
 */
export const POLES = [
  { id: "P1", x: 8, z: -3, lamp: true },
  { id: "P2", x: 36, z: -3, lamp: false },
  { id: "P3", x: 28, z: 3, lamp: false },
  { id: "P4", x: 52, z: 3, lamp: true },
] as const;
/** Transformer: south side at x = 22, 0.8 m into the lane from the snowbank (z = -3). */
export const TX_POS = { x: 22, z: -2.2 } as const;
/**
 * Sag as a fraction of span length. All conductors of one span hang together (same sag), but
 * each span gets its own small variation so the line does not look ruler-straight.
 */
const MAIN_SAG = 0.035;
const DROP_SAG = 0.06;
const TELECOM_SAG = 0.05;
const vary = (rand: () => number, sag: number) => sag * (0.85 + rand() * 0.3);

/** Load bands for the wire colour (cold blue < 70 %, amber 70-100 %, red > 100 %). */
export const LOAD_COLORS = { cold: "#5B9BFF", amber: "#FFB020", red: "#FF3B30" } as const;
export const loadColor = (pct: number) => (pct < 70 ? LOAD_COLORS.cold : pct <= 100 ? LOAD_COLORS.amber : LOAD_COLORS.red);
/** Wires with no telemetry (normal evening before the recording) or no power. */
export const WIRE_IDLE = "#3A4048";

const toWorld = (m: Matrix4, v: Vector3) => v.clone().applyMatrix4(m);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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
  /** P1-P4 and TX labels, shown in the aerial plan view. */
  labels: DomLabel[];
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
  const poleService: Vector3[][] = [];
  const poleTel: Vector3[] = [];
  const lamps: Vector3[] = [];
  for (const P of POLES) {
    const laneSide = P.z < 0 ? 1 : -1;
    const built = pole({ rand, laneSide, lamp: P.lamp });
    const m = xform([P.x, 0, P.z], poleTilt(rand));
    addParts(poleParts, built.parts, m);
    poleLt.push(built.lt.map((v) => toWorld(m, v)));
    poleService.push(built.service.map((v) => toWorld(m, v)));
    poleTel.push(toWorld(m, built.telecom));
    if (built.lamp) lamps.push(toWorld(m, built.lamp));
  }
  // Service brackets on each facade where drops land: built below, with the wires.
  const brackets = emptyParts();

  // Transformer: its own group and mesh, so it can be picked (click card) and animated.
  const txBuilt = transformer({ rand, lineZ: POLES[0].z - TX_POS.z });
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
  const w = (vs: Vector3[]) => vs.map((v) => toWorld(txM, v));
  const [txWest, txEast, txHt, txFuse, txBush] = [w(txBuilt.ltWest), w(txBuilt.ltEast), w(txBuilt.ht), w(txBuilt.fuses), w(txBuilt.bushings)];

  // Power wires: the 4-conductor main, then service drops.
  const power: BufferGeometry[] = [];
  const drops: Network["drops"] = {};
  const span = (a: Vector3[], b: Vector3[]) => {
    const sag = vary(rand, MAIN_SAG);
    for (let k = 0; k < a.length; k++) power.push(wire(a[k], b[k], { sag: sag * (1 + k * 0.03), radius: 0.02 }));
  };
  const shift = (vs: Vector3[], dx: number) => vs.map((v) => v.clone().add(new Vector3(dx, 0, 0)));
  const [p1, p2, p3, p4] = poleLt;
  span(shift(p1, 8 - 26), p1); // continues west, out of the street
  span(txWest, p1);
  span(txEast, p2);
  span(p2, p3); // the one lane crossing
  span(p3, p4);
  span(p4, shift(p4, 18)); // continues east

  let indexCount = power.reduce((n, g) => n + (g.index?.count ?? 0), 0);
  for (const h of layout) {
    // Nearest pole (in plan) feeds the house; the drop lands at the facade edge nearest it.
    const k = POLES.map((P, i) => ({ i, d: Math.hypot(P.x - h.x, P.z - h.z) })).sort((a, b) => a.d - b.d)[0].i;
    const P = POLES[k];
    const s = h.row === "south" ? 1 : -1;
    const lx = clamp(s * (P.x - h.x), -h.spec.w / 2 + 0.5, h.spec.w / 2 - 0.5);
    const anchor = facadePoint(h, lx, clamp(eaveOf(h) - 1.4, 4.8, 7.6));
    const src = poleService[k].reduce((best, v) => (v.distanceTo(anchor) < best.distanceTo(anchor) ? v : best));
    drops[h.id] = [];
    const sag = vary(rand, DROP_SAG);
    // Two-wire service (phase + neutral), 7 cm apart, hanging together.
    for (const dy of [0, -0.07]) {
      const off = new Vector3(0, dy, 0);
      const g = wire(src.clone().add(off), anchor.clone().add(off), { sag, radius: 0.011 });
      drops[h.id].push({ start: indexCount, count: g.index?.count ?? 0 });
      indexCount += g.index?.count ?? 0;
      power.push(g);
    }
    addParts(brackets, bracketAt(anchor, h));
  }

  // Unpowered-colour wires: incoming 11 kV, HT jumpers, and one telecom cable per pole line.
  const dark: BufferGeometry[] = [];
  for (const v of txHt) dark.push(wire(v, new Vector3(-14, v.y, v.z), { sag: 0.025, radius: 0.018 }));
  for (let k = 0; k < 3; k++) {
    dark.push(wire(txHt[k], txFuse[k], { sag: 0.04, radius: 0.01 }));
    dark.push(wire(txFuse[k], txBush[k], { sag: 0.04, radius: 0.01 }));
  }
  const [t1, t2, t3, t4] = poleTel;
  const tel = (a: Vector3, b: Vector3) => dark.push(wire(a, b, { sag: vary(rand, TELECOM_SAG), radius: 0.014 }));
  tel(t1.clone().setX(-18), t1);
  tel(t1, t2);
  tel(t2, t3);
  tel(t3, t4);
  tel(t4, t4.clone().setX(70));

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
  const labels: DomLabel[] = [
    ...POLES.map((P) => ({ id: P.id, text: P.id, at: new Vector3(P.x, 11.6, P.z), className: "label-pole" })),
    { id: "TX", text: "TX", at: new Vector3(TX_POS.x, 12, TX_POS.z), className: "label-tx" },
  ];
  return {
    labels,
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
        cyl(0.03, 0.08, [at.x, at.y - 0.05, at.z], "#D8D2C4", undefined, 6),
      ],
    },
    panes: [],
  };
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
  const view = useUi((s) => s.view);
  return (
    <>
      <primitive object={net.root} />
      <DomLabels items={net.labels} visible={view === "aerial"} />
    </>
  );
}
