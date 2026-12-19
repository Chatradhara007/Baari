import { useEffect } from "react";
import { DebugHud } from "./data/DebugHud";
import { startClock, useTelemetry } from "./data/store";
import { Street } from "./street/Street";
import { HoverCard } from "./ui/HoverCard";
import { Legend } from "./ui/Legend";
import { TxCard } from "./ui/TxCard";
import { ViewBar } from "./ui/ViewBar";
import { FeedBadge } from "./ui/FeedBadge";
import { startFeed } from "./data/feed";
import { Story } from "./ui/Story";
import { useUi } from "./ui/uiStore";
import { Explore } from "./ui/Explore";
import { DEBUG } from "./ui/debug";
import { SiteNav } from "./ui/SiteNav";
import { WhatIf } from "./ui/WhatIf";

/** The old what-if panel stays for `?whatif` (scripts/whatif-check.mjs) and `?debug`; visitors use the lab (#lab). */
const SHOW_WHATIF = DEBUG || new URLSearchParams(location.search).has("whatif");

/**
 * Debug query params: `world` (which world the street shows), `t` (start at simMin t), `play`,
 * `mock` (recording name in public/mock; default street12), `replay` (skip live: shots, tests).
 */
function params(): { t: number | null; play: boolean; mock: string | undefined; replay: boolean } {
  const q = new URLSearchParams(location.search);
  const t = Number(q.get("t"));
  return {
    t: q.has("t") && Number.isFinite(t) ? t : null,
    play: q.has("play"),
    mock: q.get("mock") ?? undefined,
    replay: q.has("replay") || q.has("mock"),
  };
}

export function App() {
  const { t, play, mock, replay } = params();
  const world = useUi((s) => s.world);
  const mode = useTelemetry((s) => s.mode);
  const story = useUi((s) => s.story) && mode === "replay";
  const intro = useUi((s) => s.intro);
  // #story (the header's "1 Watch") skips the landing screen and starts the story.
  useEffect(() => {
    const sync = () => {
      if (location.hash === "#story") useUi.getState().setStory(true);
    };
    sync();
    addEventListener("hashchange", sync);
    return () => removeEventListener("hashchange", sync);
  }, []);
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
      {!DEBUG && <SiteNav active={story && intro ? null : "story"} overlay />}
      {story ? (
        <Story />
      ) : (
        <>
          {DEBUG ? <DebugHud /> : <Explore />}
          {DEBUG && <FeedBadge floating />}
          <ViewBar />
          <Legend />
          {SHOW_WHATIF && <WhatIf />}
        </>
      )}
      <TxCard world={world} />
      <HoverCard world={world} />
    </>
  );
}
