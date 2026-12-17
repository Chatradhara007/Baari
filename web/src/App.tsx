import { useEffect } from "react";
import { DebugHud } from "./data/DebugHud";
import { startClock, useTelemetry } from "./data/store";
import { WORLDS, type World } from "./data/telemetry";
import { Street } from "./street/Street";
import { HoverCard } from "./ui/HoverCard";
import { Legend } from "./ui/Legend";
import { TxCard } from "./ui/TxCard";
import { ViewBar } from "./ui/ViewBar";

/** Debug query params: `world` (which world the street shows), `t` (start at simMin t), `play`. */
function params(): { world: World; t: number | null; play: boolean } {
  const q = new URLSearchParams(location.search);
  const w = q.get("world") as World | null;
  const t = Number(q.get("t"));
  return { world: w && WORLDS.includes(w) ? w : "baari", t: q.has("t") && Number.isFinite(t) ? t : null, play: q.has("play") };
}

export function App() {
  const { world, t, play } = params();
  useEffect(() => {
    void useTelemetry
      .getState()
      .load()
      .then(() => {
        if (t !== null) useTelemetry.getState().scrub(t);
        if (play) useTelemetry.getState().play();
      });
    return startClock();
  }, [t, play]);
  return (
    <>
      <Street world={world} />
      <DebugHud />
      <ViewBar />
      <TxCard world={world} />
      <Legend />
      <HoverCard world={world} />
    </>
  );
}
