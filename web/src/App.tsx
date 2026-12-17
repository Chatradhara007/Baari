import { useEffect } from "react";
import { DebugHud } from "./data/DebugHud";
import { startClock, useTelemetry } from "./data/store";
import { WORLDS, type World } from "./data/telemetry";
import { Street } from "./street/Street";

/** Debug query params: `world` (which world the street shows) and `t` (start at simMin t). */
function params(): { world: World; t: number | null } {
  const q = new URLSearchParams(location.search);
  const w = q.get("world") as World | null;
  const t = Number(q.get("t"));
  return { world: w && WORLDS.includes(w) ? w : "baari", t: q.has("t") && Number.isFinite(t) ? t : null };
}

export function App() {
  const { world, t } = params();
  useEffect(() => {
    void useTelemetry
      .getState()
      .load()
      .then(() => t !== null && useTelemetry.getState().scrub(t));
    return startClock();
  }, [t]);
  return (
    <>
      <Street world={world} />
      <DebugHud />
    </>
  );
}
