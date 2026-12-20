/**
 * Everything around the 12-home street, so the camera can turn a full circle: snow ground to the
 * horizon, the lane continuing both ways, a low-detail neighbourhood (not driven by telemetry: it
 * belongs to other transformers), bare chinar trees, snowbanks, the mountains that ring Srinagar,
 * and a night sky with stars and the moon (in the direction of the moonlight in Street.tsx).
 *
 * Cheap by design: each layer is one merged mesh (vertex colours), about 8 draw calls in all.
 * Sky, stars and mountains ignore the fog; everything else fades into it like the street does.
 */
import { useEffect, useMemo } from "react";
import {
  MathUtils,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createRng, range, type Rand } from "./rng";

const LANE_W = 6;
/** Moon direction: the same as the moonlight in Street.tsx (from target 30,0,0 to light 40,30,-20). */
export const MOON_DIR = new Vector3(10, 30, -20).normalize();
const SKY_R = 1500;
/** FOG_COLOR in Street.tsx (not imported: Street imports this file). Mountain feet fade into it. */
const FOG_HEX = "#7A8DA8";

/** Paints every vertex of a geometry one colour (non-indexed or indexed both fine). */
function tint(g: BufferGeometry, color: Color | string): BufferGeometry {
  const c = new Color(color);
  const n = g.getAttribute("position").count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new BufferAttribute(arr, 3));
  g.deleteAttribute("uv");
  return g;
}

function boxGeo(w: number, h: number, d: number, x: number, y: number, z: number, color: string) {
  return tint(new BoxGeometry(w, h, d).translate(x, y, z), color);
}

/** A gable roof: a triangular prism over a w x d footprint, ridge along x, eaves overhanging. */
function gableRoof(w: number, d: number, rise: number, x: number, y: number, z: number, color: string): BufferGeometry {
  const hw = w / 2 + 0.25;
  const hd = d / 2 + 0.35;
  const v = [
    // two slopes
    [-hw, 0, -hd], [hw, 0, -hd], [hw, rise, 0], [-hw, 0, -hd], [hw, rise, 0], [-hw, rise, 0],
    [-hw, 0, hd], [-hw, rise, 0], [hw, rise, 0], [-hw, 0, hd], [hw, rise, 0], [hw, 0, hd],
    // gable ends
    [-hw + 0.25, 0, -hd + 0.35], [-hw + 0.25, 0, hd - 0.35], [-hw + 0.25, rise * 0.9, 0],
    [hw - 0.25, 0, hd - 0.35], [hw - 0.25, 0, -hd + 0.35], [hw - 0.25, rise * 0.9, 0],
  ].flat();
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  g.translate(x, y, z);
  return tint(g, color);
}

/** Hero camera (30, 46, -22) looking at (30, 0, 5) (CameraRig POSES.hero), in plan. Nothing tall may stand in between. */
const HERO = { x: 30, z: -22, tx: 30, tz: 5 };
function inHeroView(x: number, z: number, r: number): boolean {
  const dx = HERO.tx - HERO.x;
  const dz = HERO.tz - HERO.z;
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  const along = (x - HERO.x) * ux + (z - HERO.z) * uz;
  const across = Math.abs((x - HERO.x) * uz - (z - HERO.z) * ux);
  return along > -10 - r && along < len && across < 6 + r + along * 0.45;
}

interface Lot {
  x: number;
  z: number;
  w: number;
  d: number;
  floors: number;
  /** +1: front faces +z, -1: front faces -z. */
  face: 1 | -1;
}

/** Houses in a row along x from x0 to x1, fronts on z = zFront, facing `face`. */
function rowLots(rand: Rand, x0: number, x1: number, zFront: number, face: 1 | -1, maxFloors: number, skip = 0.1): Lot[] {
  const out: Lot[] = [];
  let x = x0;
  while (x < x1) {
    const w = range(rand, 7, 11);
    const d = range(rand, 7, 9);
    if (rand() > skip) {
      out.push({ x: x + w / 2, z: zFront - (face * d) / 2 - face * range(rand, 0, 0.8), w, d, floors: rand() < 0.5 ? 2 : maxFloors, face });
    }
    x += w + range(rand, 0.7, 1.1) + (rand() < 0.12 ? range(rand, 3, 6) : 0); // eaves never cross; the odd gap or alley
  }
  return out;
}

/** Old brick, lime plaster and timber, light enough to read under the moon. */
const WALLS = ["#8C6E58", "#A08A72", "#9A8F84", "#7E6A5C", "#B0A393", "#8A7868"];
const ROOFS = ["#C9D4DE", "#BAC6D1", "#D3DCE4"]; // snow-covered tin
const DARK_PANE = "#1A2028";

function neighbourhood(seed: number) {
  const rand = createRng(seed + 707);
  const lots: Lot[] = [];
  // The lane carries on past the street: after a 5 m cross-lane at each end.
  for (const [x0, x1] of [[-140, -5], [65, 200]] as const) {
    lots.push(...rowLots(rand, x0, x1, -(LANE_W / 2 + 1.2), 1, 3));
    lots.push(...rowLots(rand, x0, x1, LANE_W / 2 + 1.2, -1, 3));
  }
  // Blocks behind both rows, lanes between them, kept to 2 floors so the street stands out.
  for (const side of [-1, 1] as const) {
    for (const zf of [24, 50, 76]) {
      // Back-to-back pairs: one row faces the lane in front of it, the next faces the lane behind.
      // Each row is at most 9.8 m deep, so a 20.5 m block keeps the two rows from overlapping
      // (overlapping walls and roofs z-fight and flicker once the scene is lit).
      lots.push(...rowLots(rand, -140, 200, side * zf, side === 1 ? -1 : 1, 2, 0.15));
      lots.push(...rowLots(rand, -140, 200, side * (zf + 20.5), side === 1 ? 1 : -1, 2, 0.2));
    }
  }
  const clear = lots.filter((l) => !inHeroView(l.x, l.z, Math.max(l.w, l.d) / 2));

  const walls: BufferGeometry[] = [];
  const roofs: BufferGeometry[] = [];
  const lit: BufferGeometry[] = [];
  for (const l of clear) {
    const h = 0.3 + l.floors * 3.0;
    // Aerial perspective: the neighbourhood is washed toward the fog, more with distance from the
    // street, so it reads as a quiet backdrop and the street and its transformer stand out.
    const haze = MathUtils.clamp(0.45 + Math.hypot(l.x - 30, l.z) / 120, 0.45, 0.9);
    const hazed = (c: string) => "#" + new Color(c).lerp(new Color(FOG_HEX), haze).getHexString();
    walls.push(boxGeo(l.w, h, l.d, l.x, h / 2, l.z, hazed(WALLS[Math.floor(rand() * WALLS.length)])));
    roofs.push(gableRoof(l.w, l.d, range(rand, 2.2, 3.2), l.x, h, l.z, hazed(ROOFS[Math.floor(rand() * ROOFS.length)])));
    // Windows on the front, a few lit (other transformers have power tonight).
    const zf = l.z + (l.face * l.d) / 2 + l.face * 0.06;
    const n = Math.max(2, Math.floor(l.w / 2.6));
    for (let f = 0; f < l.floors; f++) {
      for (let i = 0; i < n; i++) {
        const wx = l.x - l.w / 2 + (l.w / n) * (i + 0.5);
        const wy = 0.3 + f * 3.0 + 1.5;
        // Lit: two panes with a mullion gap, as the old wooden windows have. Dark: one pane.
        const isLit = rand() < 0.1;
        const pane = isLit
          ? mergeGeometries([0.24, -0.24].map((dx) => new PlaneGeometry(0.42, 1.15).translate(wx + dx, wy, zf)))
          : new PlaneGeometry(0.9, 1.15).translate(wx, wy, zf);
        if (l.face < 0) pane.translate(-wx, -wy, -zf).rotateY(Math.PI).translate(wx, wy, zf);
        (isLit ? lit : walls).push(tint(pane, isLit ? "#FFB566" : hazed(DARK_PANE)));
      }
    }
  }
  return { walls, roofs, lit, count: clear.length };
}

/** A bare chinar in winter: trunk and three orders of branches, merged; snow on the upper ones. */
function chinar(rand: Rand, at: Vector3, height: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const bark = "#3B302A";
  const up = new Vector3(0, 1, 0);
  const limb = (from: Vector3, dir: Vector3, len: number, r: number, depth: number) => {
    const g = new CylinderGeometry(r * 0.6, r, len, 5, 1, true);
    g.translate(0, len / 2, 0);
    g.applyMatrix4(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(up, dir.clone().normalize())));
    g.translate(from.x, from.y, from.z);
    out.push(tint(g, depth > 1 && dir.y > 0.4 ? "#8F98A2" : bark));
    if (depth >= 3) return;
    const end = from.clone().addScaledVector(dir.clone().normalize(), len);
    const kids = depth === 0 ? 4 : 3;
    for (let k = 0; k < kids; k++) {
      const a = rand() * Math.PI * 2;
      const tilt = range(rand, 0.35, 0.9);
      const d = new Vector3(Math.cos(a) * tilt, 1 - tilt * 0.5, Math.sin(a) * tilt);
      const start = from.clone().lerp(end, depth === 0 ? range(rand, 0.55, 1) : 1);
      limb(start, d, len * range(rand, 0.45, 0.7), r * 0.55, depth + 1);
    }
  };
  limb(at, new Vector3(range(rand, -0.08, 0.08), 1, range(rand, -0.08, 0.08)), height * 0.45, height * 0.035, 0);
  return out;
}

/** Ridge after ridge of mountains around the valley: a closed strip, snow above the snow line. */
function mountains(seed: number, radius: number, base: number, peak: number, color: { rock: string; snow: string }) {
  const rand = createRng(seed);
  const n = 160;
  const phases = [0, 1, 2, 3].map(() => rand() * Math.PI * 2);
  const pos: number[] = [];
  const col: number[] = [];
  const rock = new Color(color.rock);
  const snow = new Color(color.snow);
  const top = (i: number) => {
    const a = (i / n) * Math.PI * 2;
    const h =
      base +
      peak *
        (0.5 + 0.25 * Math.sin(a * 3 + phases[0]) + 0.15 * Math.sin(a * 7 + phases[1]) + 0.07 * Math.sin(a * 17 + phases[2]) + 0.04 * Math.sin(a * 31 + phases[3]));
    return { a, h: h * range(rand, 0.94, 1.06) };
  };
  const tops = Array.from({ length: n + 1 }, (_, i) => (i === n ? null : top(i)));
  tops[n] = tops[0];
  const snowLine = base + peak * 0.62;
  const haze = new Color(FOG_HEX);
  // Each column: foot (haze, matches the fog over the ground) -> shoulder (rock) -> crest
  // (snow on the high peaks only), so snow caps the ridges instead of streaking down them.
  const col3 = (t: { a: number; h: number }) => {
    const foot = { p: [Math.cos(t.a) * (radius - 40), -20, Math.sin(t.a) * (radius - 40)], c: haze };
    const sh = t.h * 0.7;
    const shoulder = { p: [Math.cos(t.a) * (radius - 12), sh, Math.sin(t.a) * (radius - 12)], c: rock };
    const k = Math.min(1, Math.max(0, (t.h - snowLine) / (peak * 0.25)));
    const crest = { p: [Math.cos(t.a) * radius, t.h, Math.sin(t.a) * radius], c: rock.clone().lerp(snow, 0.25 + 0.75 * k) };
    return [foot, shoulder, crest];
  };
  for (let i = 0; i < n; i++) {
    const L = col3(tops[i]!);
    const R = col3(tops[i + 1]!);
    for (let j = 0; j < 2; j++) {
      for (const v of [L[j], R[j], R[j + 1], L[j], R[j + 1], L[j + 1]]) {
        pos.push(...v.p);
        col.push(v.c.r, v.c.g, v.c.b);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function skyDome(): BufferGeometry {
  const g = new SphereGeometry(SKY_R, 32, 16);
  const pos = g.getAttribute("position");
  const zenith = new Color("#5F7690");
  const horizon = new Color(FOG_HEX); // fogged ground meets the sky without a seam
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, pos.getY(i) / SKY_R);
    const c = horizon.clone().lerp(zenith, Math.pow(t, 0.6));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(col, 3));
  return g;
}

function stars(seed: number): BufferGeometry {
  const rand = createRng(seed + 31);
  const n = 1400;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const y = 0.12 + rand() * 0.88; // above the mountains
    const r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * (SKY_R - 20), y * (SKY_R - 20), Math.sin(a) * r * (SKY_R - 20)], i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  return g;
}

export function buildSurroundings(seed: number) {
  const rand = createRng(seed + 919);
  const root = new Group();
  root.name = "surroundings";
  const materials: Material[] = [];
  const mat = <M extends Material>(m: M) => (materials.push(m), m);
  const add = (g: BufferGeometry, m: Material, name: string, receive = false) => {
    const mesh = new Mesh(g, m);
    mesh.name = name;
    mesh.receiveShadow = receive;
    root.add(mesh);
    return mesh;
  };

  // Snow to the horizon, a shade darker than the lane, under everything.
  add(new PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2).translate(30, -0.03, 0), mat(new MeshStandardMaterial({ color: "#A9B5C0", roughness: 1 })), "snowfield");
  // The lane, trodden, continuing both ways past the street (the street's own lane is 0..60).
  const laneMat = mat(new MeshStandardMaterial({ color: "#C3CDD6", roughness: 0.95 }));
  add(
    mergeGeometries([
      new PlaneGeometry(200, LANE_W).rotateX(-Math.PI / 2).translate(-100, -0.005, 0),
      new PlaneGeometry(200, LANE_W).rotateX(-Math.PI / 2).translate(160, -0.005, 0),
    ]),
    laneMat,
    "lane-beyond",
    true,
  );

  const hood = neighbourhood(seed);
  const vc = (o: object = {}) => mat(new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, ...o }));
  add(mergeGeometries(hood.walls), vc(), "hood-walls");
  add(mergeGeometries(hood.roofs), vc({ roughness: 0.8 }), "hood-roofs");
  // Lit windows: warm, dimmer than the street's own (no bloom), fade with the fog.
  add(mergeGeometries(hood.lit), mat(new MeshBasicMaterial({ color: new Color("#F2A25A").multiplyScalar(0.7) })), "hood-windows");

  // Bare chinars at the lane ends and in the gaps behind.
  const trees: BufferGeometry[] = [];
  const spots: [number, number, number][] = [
    [-2.5, 9.5, 11], [62.5, -10, 12], [62.5, 8.5, 14], [-14, -9.5, 12],
    [-30, 14, 15], [45, 15, 13], [90, -14, 14], [-60, -14, 12], [120, 14, 13], [70, -16, 13],
  ];
  for (const [x, z, h] of spots.filter(([x, z]) => !inHeroView(x, z, 3))) trees.push(...chinar(rand, new Vector3(x, 0, z), h));
  add(mergeGeometries(trees), vc({ roughness: 1 }), "chinars");

  // Snowbanks shovelled to the lane edges, in pieces, low enough not to hide doors.
  const banks: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    let x = -140;
    while (x < 200) {
      const len = range(rand, 2, 7);
      if (rand() < 0.6) {
        const h = range(rand, 0.15, 0.35);
        const g = new SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(len / 2, h, 0.45);
        banks.push(tint(g.translate(x + len / 2, 0, side * (LANE_W / 2 - 0.15)), "#DCE3EA"));
      }
      x += len + range(rand, 1, 5);
    }
  }
  add(mergeGeometries(banks), vc({ roughness: 1 }), "snowbanks", true);

  // Mountains (no fog: they are what you see beyond it), two ridges for depth.
  const far = mergeGeometries([
    mountains(seed + 1, 620, 60, 170, { rock: "#7D8C9C", snow: "#E4E9EE" }),
  ]);
  const near = mountains(seed + 2, 430, 10, 95, { rock: "#5F6E7E", snow: "#D2DAE2" });
  add(far, mat(new MeshBasicMaterial({ vertexColors: true, fog: false })), "mountains-far");
  add(near, mat(new MeshBasicMaterial({ vertexColors: true, fog: false })), "mountains-near");

  // Sky, stars, moon.
  const sky = add(skyDome(), mat(new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false })), "sky");
  sky.renderOrder = -1;
  const starPts = new Points(stars(seed), mat(new PointsMaterial({ color: "#DDE6F0", size: 1.6, sizeAttenuation: false, fog: false, depthWrite: false })));
  starPts.name = "stars";
  starPts.visible = false; // dusk: too light for stars
  root.add(starPts);
  const moon = add(
    new SphereGeometry(28, 24, 12).translate(...(MOON_DIR.clone().multiplyScalar(SKY_R - 80).toArray() as [number, number, number])),
    mat(new MeshBasicMaterial({ color: new Color("#F4F6F8").multiplyScalar(1.1), fog: false })),
    "moon",
  );
  moon.renderOrder = -1;

  root.position.set(30, 0, 0); // sky, stars and mountains centre on the street's middle
  // The houses, lane, trees and banks were built in street coordinates: shift them back.
  for (const name of ["snowfield", "lane-beyond", "hood-walls", "hood-roofs", "hood-windows", "chinars", "snowbanks"]) {
    root.getObjectByName(name)!.position.x = -30;
  }

  return {
    root,
    houses: hood.count,
    dispose: () => {
      root.traverse((o) => (o as Mesh).geometry?.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export function Surroundings({ seed }: { seed: number }) {
  const s = useMemo(() => buildSurroundings(seed), [seed]);
  useEffect(() => () => s.dispose(), [s]);
  return <primitive object={s.root} />;
}
