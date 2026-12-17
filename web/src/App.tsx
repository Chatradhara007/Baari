import { useEffect } from "react";
import { DebugHud } from "./data/DebugHud";
import { startClock, useTelemetry } from "./data/store";
import { WORLDS, type World } from "./data/telemetry";
import { Street } from "./street/Street";
import { HoverCard } from "./ui/HoverCard";
import { Legend } from "./ui/Legend";
import { TxCard } from "./ui/TxCard";
import { ViewBar } from "./ui/ViewBar";
import { WhatIf } from "./ui/WhatIf";
import { FeedBadge } from "./ui/FeedBadge";
import { startFeed } from "./data/feed";

/**
 * Debug query params: `world` (which world the street shows), `t` (start at simMin t), `play`,
 * `mock` (recording name in public/mock; default street12), `replay` (skip live: shots, tests).
 */
function params(): { world: World; t: number | null; play: boolean; mock: string | undefined; replay: boolean } {
  const q = new URLSearchParams(location.search);
  const w = q.get("world") as World | null;
  const t = Number(q.get("t"));
  return {
    world: w && WORLDS.includes(w) ? w : "baari",
    t: q.has("t") && Number.isFinite(t) ? t : null,
    play: q.has("play"),
    mock: q.get("mock") ?? undefined,
    replay: q.has("replay") || q.has("mock"),
  };
}

export function App() {
  const { world, t, play, mock, replay } = params();
  useEffect(() => {
    const stopFeed = startFeed({
      forceReplay: replay,
      replay: async () => {
        const s = useTelemetry.getState();
        await s.load(mock);
        if (t !== null) useTelemetry.getState().scrub(t);
        if (play) useTelemetry.getState().play();
      },
    });
    const stopClock = startClock();
    return () => {
      stopFeed();
      stopClock();
    };
  }, [t, play, mock, replay]);
  return (
    <>
      <Street world={world} />
      <DebugHud />
      <ViewBar />
      <FeedBadge />
      <TxCard world={world} />
      <Legend />
      <WhatIf />
      <HoverCard world={world} />
    </>
  );
}
