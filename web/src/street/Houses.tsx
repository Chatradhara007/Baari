import { useEffect, useMemo } from "react";
import { Group, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { glassInstances, house, type PlacedPane } from "./kit/house";
import { useStreetRefs, type PaneRef } from "./refs";
import { DomLabels } from "./DomLabels";
import { streetLayout } from "./kit/layout";
import type { KitMaterials } from "./kit/materials";
import { useUi } from "../ui/uiStore";
import { DEBUG } from "../ui/debug";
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
  const labels = homes.map((h) => ({ id: h.id, text: h.id, at: h.labelAt }));
  return { root, homes, labels, layout, dispose, glass: glass.mesh, panes };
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

/** B1-B12 labels: in the Aerial plan view, or always with `?debug`. */
export function Houses({ mats, seed = STREET_SEED, labels = true }: { mats: KitMaterials; seed?: number; labels?: boolean }) {
  const view = useUi((s) => s.view);
  const street = useMemo(() => buildHouses(seed, mats), [seed, mats]);
  useEffect(() => {
    useStreetRefs.getState().set({
      glass: street.glass,
      panes: street.panes,
      houses: street.root,
      houseTops: Object.fromEntries(street.homes.map((h) => [h.id, h.labelAt])),
    });
    document.body.dataset.homePanes = String(street.panes.filter((p) => p.home >= 0).length);
    return () => {
      useStreetRefs.getState().set({ glass: null, panes: [], houses: null, houseTops: {} });
      street.dispose();
    };
  }, [street]);
  return (
    <>
      <primitive object={street.root} />
      {labels && <DomLabels items={street.labels} visible={DEBUG || view === "aerial"} />}
    </>
  );
}
