/**
 * Explore card (top left, outside the story): which evening the street shows (today vs Baari),
 * the transformer meter, playback, and where the frames come from (replay / live, Go live).
 * Replaces the developer HUD; that one stays behind `?debug`.
 */
import { useEffect } from "react";
import { PRE_ROLL_MIN, SPEEDS, useTelemetry, useWorldFrame } from "../data/store";
import { usePlaybackKeys } from "../data/DebugHud";
import { btn, muted, panel, POLICY_COLOR, segTrack } from "./panel";
import { FeedBadge } from "./FeedBadge";
import { MeterBody } from "./Story";
import { useUi } from "./uiStore";
import { NAV_H } from "./SiteNav";
import { C } from "./theme";

const WORLD_TABS = [
  { world: "uncontrolled", label: "Today: everyone at once" },
  { world: "baari", label: "With Baari" },
] as const;

export function Explore() {
  usePlaybackKeys();
  const world = useUi((s) => s.world);
  const frame = useWorldFrame(world);
  const { status, error, recording, t, stage, playing, speed, toggle, scrub, setSpeed } = useTelemetry();
  const ready = status === "ready" && !!recording;
  // Exploring starts moving: a paused street reads as a static picture. At 60x a trip-and-reclose cycle takes ~22 s.
  useEffect(() => {
    if (!ready) return;
    const tel = useTelemetry.getState();
    if (tel.mode === "replay" && !tel.playing && !new URLSearchParams(location.search).has("t")) {
      if (tel.t >= (tel.recording?.durationMin ?? 0) - 0.5) tel.scrub(0);
      tel.setSpeed(60);
      tel.play();
    }
  }, [ready]);
  const mins = `${Math.max(0, t).toFixed(0)} of ${recording?.durationMin ?? "—"} min`;
  const when =
    stage === "normal"
      ? "Normal evening"
      : stage === "cut"
        ? "Power cut"
        : frame && !frame.powerOn
          ? `Tripped, street dark · ${mins}`
          : `Power back · ${mins}`;
  return (
    <div data-testid="hud" data-status={status} style={{ ...panel, position: "fixed", top: NAV_H + 12, left: 12, width: 300, padding: "12px 14px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <b style={{ fontSize: 15, color: C.ink }}>Explore the street</b>
        <span style={{ ...muted, fontSize: 12 }}>{recording?.source === "real" ? "real" : "simulated"}</span>
      </div>
      <div style={{ ...segTrack, display: "flex", marginTop: 10 }} role="tablist" aria-label="Which evening">
        {WORLD_TABS.map((w) => (
          <button
            key={w.world}
            role="tab"
            aria-selected={world === w.world}
            data-world-tab={w.world}
            onClick={() => useUi.getState().setWorld(w.world)}
            style={{ ...btn(world === w.world ? "on" : "off"), flex: 1, fontSize: 12, padding: "4px 6px" }}
          >
            <span style={{ color: POLICY_COLOR[w.world], marginRight: 4 }}>●</span>
            {w.label}
          </button>
        ))}
      </div>

      <div style={{ marginTop: 12 }}>
        <MeterBody frame={frame} world={world} homes={frame?.homes.length ?? 0} smoke={false} />
      </div>

      <div style={{ borderTop: "1px solid rgba(27,36,51,0.12)", marginTop: 10, paddingTop: 10 }}>
        {!ready ? (
          <div style={muted}>{status === "error" ? `Could not load the evening: ${error}` : "Loading the evening…"}</div>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button onClick={toggle} style={{ ...btn("primary"), width: 34, padding: "4px 0" }} aria-label={playing ? "Pause" : "Play"} title="Space">
                {playing ? "❚❚" : "▶"}
              </button>
              <span style={{ flex: 1, color: C.ink }}>{when}</span>
            </div>
            <input
              type="range"
              min={-PRE_ROLL_MIN}
              max={recording.durationMin}
              step={0.1}
              value={t}
              onChange={(e) => scrub(Number(e.target.value))}
              aria-label="Time in the evening"
              style={{ width: "100%", marginTop: 8, accentColor: POLICY_COLOR[world === "baari" ? "baari" : "uncontrolled"] }}
            />
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
              <span style={{ ...muted, fontSize: 12 }}>Speed</span>
              <div style={segTrack}>
                {SPEEDS.map((s) => (
                  <button key={s} onClick={() => setSpeed(s)} style={{ ...btn(s === speed ? "on" : "off"), fontSize: 12, padding: "2px 8px" }} title={`${s}× real time`}>
                    {s}×
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <div style={{ borderTop: "1px solid rgba(27,36,51,0.12)", marginTop: 10, paddingTop: 10 }}>
        <FeedBadge />
      </div>
    </div>
  );
}
