/**
 * A gold pin over each building whose home has `source: "real"` (a Telegram home that joined
 * the run). DOM labels: no draw calls. Home -> building uses the same rule as the windows.
 */
import { useMemo } from "react";
import { Vector3 } from "three";
import { homeForPane } from "../data/adapt";
import { useWorldFrame } from "../data/store";
import type { World } from "../data/telemetry";
import { DomLabels, type DomLabel } from "./DomLabels";
import { useStreetRefs } from "./refs";

const BUILDINGS = 12;
const LIFT = new Vector3(0, 1.3, 0);

export function RealPins({ world }: { world: World }) {
  const frame = useWorldFrame(world);
  const { panes, houseTops } = useStreetRefs();
  const n = frame?.homes.length ?? 0;
  // Ids of real homes and their building, as a stable key so labels rebuild only on change.
  const key = (frame?.homes ?? [])
    .map((h, k) => (h.source === "real" ? `${h.id}@${panes.find((p) => homeForPane(p.house, p.home, n, BUILDINGS) === k)?.house ?? ""}` : ""))
    .filter((s) => s && !s.endsWith("@"))
    .join(",");
  const items = useMemo<DomLabel[]>(
    () =>
      key
        ? key.split(",").flatMap((s) => {
            const [id, house] = s.split("@");
            const top = houseTops[house];
            return top ? [{ id: `real-${id}`, text: `📍 ${id} · real`, at: top.clone().add(LIFT), className: "label-real" }] : [];
          })
        : [],
    [key, houseTops],
  );
  return <DomLabels items={items} />;
}
