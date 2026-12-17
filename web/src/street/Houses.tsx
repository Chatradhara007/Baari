import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Group, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { glassInstances, house, type PlacedPane } from "./kit/house";
import { useStreetRefs, type PaneRef } from "./refs";
import { streetLayout } from "./kit/layout";
import type { KitMaterials } from "./kit/materials";
import { STREET_SEED, createRng } from "./rng";

/** Per-home handles the telemetry link will use (plan: "streetIndex"). */
export interface StreetHome {
  id: string;
  index: number;
  group: Group;
  /** Instance range in the shared glass mesh: front panes first. */
  glass: { start: number; count: number };
  labelAt: Vector3;
}

export function buildHouses(seed: number, mats: KitMaterials) {
  const layout = streetLayout(seed);
  const root = new Group();
  root.name = "houses";
  const built = layout.map((pl) => {
    const h = house(pl.spec, createRng(pl.seed), mats);
    h.group.name = pl.id;
    h.group.position.set(pl.x, 0, pl.z);
    h.group.rotation.y = pl.rotY;
    h.group.updateMatrix();
    h.group.matrixAutoUpdate = false;
    h.group.userData = { id: pl.id, index: pl.index, spec: pl.spec };
    root.add(h.group);
    const world = new Matrix4().compose(h.group.position, new Quaternion().setFromEuler(h.group.rotation), new Vector3(1, 1, 1));
    return { pl, h, world };
  });
  const glass = glassInstances(
    built.map(({ h, world }) => ({ panes: h.panes, world })),
    mats,
  );
  root.add(glass.mesh);
  const panes = mapPanesToHomes(glass.placed, layout.map((l) => l.id));
  const homes: StreetHome[] = built.map(({ pl, h }, i) => ({
    id: pl.id,
    index: pl.index,
    group: h.group,
    glass: glass.ranges[i],
    labelAt: new Vector3(pl.x, h.height + 1.2, pl.z + (pl.row === "south" ? -1 : 1) * (pl.spec.d / 2)),
  }));
  const dispose = () => root.traverse((o) => (o as Mesh).geometry?.dispose());
  return { root, homes, layout, dispose, glass: glass.mesh, panes };
}

/**
 * Each lane-facing pane stands for one home (a flat behind that window): homes[k] in telemetry
 * lights pane k, counting B1..B12, then floor upward, then west to east along the row.
 * Panes beyond the number of homes in the frame show nothing (home -1 is "no home").
 */
export function mapPanesToHomes(placed: PlacedPane[], houseIds: string[]): PaneRef[] {
  const front = placed
    .filter((p) => p.side === "front")
    .sort((a, b) => a.house - b.house || a.floor - b.floor || a.at.x - b.at.x);
  const refs: PaneRef[] = front.map((p, k) => ({ instance: p.instance, home: k, house: houseIds[p.house], at: p.at, normal: p.normal }));
  for (const p of placed) {
    if (p.side !== "front") refs.push({ instance: p.instance, home: -1, house: houseIds[p.house], at: p.at, normal: p.normal });
  }
  return refs;
}

export function Houses({ mats, seed = STREET_SEED, labels = true }: { mats: KitMaterials; seed?: number; labels?: boolean }) {
  const street = useMemo(() => buildHouses(seed, mats), [seed, mats]);
  useEffect(() => {
    useStreetRefs.getState().set({ glass: street.glass, panes: street.panes });
    document.body.dataset.homePanes = String(street.panes.filter((p) => p.home >= 0).length);
    return () => {
      useStreetRefs.getState().set({ glass: null, panes: [] });
      street.dispose();
    };
  }, [street]);
  return (
    <>
      <primitive object={street.root} />
      {labels && <Labels homes={street.homes} />}
    </>
  );
}

/**
 * Debug labels (B1-B12) as plain DOM nodes over the canvas, moved each frame.
 * No draw calls, and no extra React roots (drei <Html> races with React 19 StrictMode).
 */
function Labels({ homes }: { homes: StreetHome[] }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const nodes = useMemo(() => {
    return homes.map((h) => {
      const el = document.createElement("div");
      el.className = "house-label";
      el.textContent = h.id;
      el.dataset.house = h.id;
      return el;
    });
  }, [homes]);
  useEffect(() => {
    const host = gl.domElement.parentElement;
    nodes.forEach((n) => host?.appendChild(n));
    return () => nodes.forEach((n) => n.remove());
  }, [gl, nodes]);
  const v = useMemo(() => new Vector3(), []);
  useFrame(({ size }) => {
    homes.forEach((h, i) => {
      v.copy(h.labelAt).project(camera);
      const hidden = v.z > 1 || v.z < -1;
      const el = nodes[i];
      el.style.display = hidden ? "none" : "block";
      el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`;
    });
  });
  return null;
}
