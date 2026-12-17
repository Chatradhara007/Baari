/**
 * Small geometry helpers for the kit. Every piece is a plain BufferGeometry with
 * position, normal, uv and a per-vertex `color` (the tint), so pieces that share a
 * material can be merged into one draw call.
 */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Matrix4,
  Shape,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Material slots. One slot is one shared material, so one draw call per house. */
export const SLOTS = ["plaster", "brick", "wood", "tin", "paint"] as const;
export type Slot = (typeof SLOTS)[number];

export type Vec3 = [number, number, number];
export type ColorLike = string | Color;

/** One glass pane. The street puts all panes in one InstancedMesh, driven by telemetry later. */
export interface Pane {
  /** Transform of a 1 x 1 plane facing +z, in the coordinates of the part that made it. */
  matrix: Matrix4;
  side: "front" | "rear";
  floor: number;
}

export interface Parts {
  geo: Partial<Record<Slot, BufferGeometry[]>>;
  panes: Pane[];
}

export const emptyParts = (): Parts => ({ geo: {}, panes: [] });

export function add(parts: Parts, slot: Slot, ...geos: BufferGeometry[]): Parts {
  (parts.geo[slot] ??= []).push(...geos);
  return parts;
}

/** Adds every piece of `src` to `dst`, moved by `m`. */
export function addParts(dst: Parts, src: Parts, m?: Matrix4): Parts {
  for (const slot of SLOTS) {
    for (const g of src.geo[slot] ?? []) add(dst, slot, m ? g.applyMatrix4(m) : g);
  }
  for (const p of src.panes) dst.panes.push({ ...p, matrix: m ? p.matrix.clone().premultiply(m) : p.matrix });
  return dst;
}

export function tint(g: BufferGeometry, color: ColorLike): BufferGeometry {
  const c = new Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new Float32BufferAttribute(arr, 3));
  return g;
}

/** Rotation (Euler XYZ), then position. */
export function xform(pos: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 0]): Matrix4 {
  const m = new Matrix4().makeRotationFromEuler(new Euler(rot[0], rot[1], rot[2]));
  return m.setPosition(pos[0], pos[1], pos[2]);
}

export function box(size: Vec3, pos: Vec3, color: ColorLike, rot?: Vec3): BufferGeometry {
  const g = new BoxGeometry(size[0], size[1], size[2]);
  if (rot) g.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(rot[0], rot[1], rot[2])));
  g.translate(pos[0], pos[1], pos[2]);
  return tint(g, color);
}

/** Vertical cylinder unless `rot` is given. `rTop` tapers it (e.g. a pole). */
export function cyl(r: number, h: number, pos: Vec3, color: ColorLike, rot?: Vec3, seg = 8, rTop = r): BufferGeometry {
  const g = new CylinderGeometry(rTop, r, h, seg, 1);
  if (rot) g.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(rot[0], rot[1], rot[2])));
  g.translate(pos[0], pos[1], pos[2]);
  return tint(g, color);
}

/** Triangular gable wall: base `run` along z centred on `zc`, apex `rise` above `y`, `t` thick in x from `x`. */
export function gable(run: number, rise: number, t: number, x: number, y: number, zc: number, color: ColorLike) {
  const s = new Shape();
  s.moveTo(-run / 2, 0);
  s.lineTo(run / 2, 0);
  s.lineTo(0, rise);
  s.closePath();
  const g = new ExtrudeGeometry(s, { depth: t, bevelEnabled: false });
  g.rotateY(Math.PI / 2);
  g.translate(x, y, zc);
  return tint(g, color);
}

/**
 * World-scale box-projected UVs, so one texture keeps the same scale on every wall.
 * `size` is metres per texture repeat; `offset` shifts it per house so stains don't repeat.
 */
export function worldUv(g: BufferGeometry, size: number, offset: [number, number] = [0, 0]): BufferGeometry {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    let u: number;
    let v: number;
    if (ay >= ax && ay >= az) [u, v] = [p.getX(i), p.getZ(i)];
    else if (ax >= az) [u, v] = [p.getZ(i), p.getY(i)];
    else [u, v] = [p.getX(i), p.getY(i)];
    uv[i * 2] = u / size + offset[0];
    uv[i * 2 + 1] = v / size + offset[1];
  }
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  return g;
}

/** Metres per texture repeat, per slot. */
export const UV_SIZE: Record<Slot, number> = { plaster: 6, brick: 2, wood: 1.5, tin: 2, paint: 4 };

/**
 * Merges parts into one geometry with one group per non-empty slot, in SLOTS order.
 * Returns the geometry and the slots used, so the caller can pick the material array.
 */
export function mergeParts(parts: Parts, uvOffset: [number, number]): { geometry: BufferGeometry; slots: Slot[] } {
  const perSlot: BufferGeometry[] = [];
  const slots: Slot[] = [];
  for (const slot of SLOTS) {
    const list = parts.geo[slot];
    if (!list?.length) continue;
    const flat = list.map((g) => {
      const ng = g.index ? g.toNonIndexed() : g;
      for (const name of Object.keys(ng.attributes)) {
        if (!["position", "normal", "uv", "color"].includes(name)) ng.deleteAttribute(name);
      }
      return ng;
    });
    const merged = mergeGeometries(flat, false);
    if (!merged) throw new Error(`merge failed for slot ${slot}`);
    worldUv(merged, UV_SIZE[slot], uvOffset);
    perSlot.push(merged);
    slots.push(slot);
    for (const g of list) g.dispose();
  }
  const geometry = mergeGeometries(perSlot, true);
  if (!geometry) throw new Error("merge failed");
  perSlot.forEach((g) => g.dispose());
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, slots };
}
