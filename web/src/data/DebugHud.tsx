import { useEffect } from "react";
import { SPEEDS, useTelemetry } from "./store";
import { homesOn } from "./telemetry";

const box: React.CSSProperties = {
  position: "fixed",
  top: 8,
  left: 8,
  padding: "6px 8px",
  font: "12px/1.4 ui-monospace, Menlo, monospace",
  color: "#cfd8e0",
  background: "rgba(8, 14, 20, 0.75)",
  borderRadius: 4,
  pointerEvents: "auto",
  userSelect: "none",
};

/** Tiny debug overlay. Keys: space play/pause, 1/2/3 speed, arrows scrub 1 min. */
export function DebugHud() {
  const { status, error, recording, t, playing, speed, frames, toggle, scrub, setSpeed } = useTelemetry();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useTelemetry.getState();
      if (e.code === "Space") {
        e.preventDefault();
        s.toggle();
      } else if (e.key >= "1" && e.key <= "3") s.setSpeed(SPEEDS[Number(e.key) - 1]);
      else if (e.key === "ArrowRight") s.scrub(s.t + 1);
      else if (e.key === "ArrowLeft") s.scrub(s.t - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (status !== "ready" || !recording) {
    return <div style={box} data-testid="hud" data-status={status}>{status === "error" ? `telemetry error: ${error}` : status}</div>;
  }

  return (
    <div style={box} data-testid="hud" data-status={status}>
      <div>
        {recording.source === "sim" ? "SIMULATED" : "REAL"} · {recording.runId} · t {t.toFixed(1)} /{" "}
        {recording.durationMin} min
      </div>
      {recording.worlds.map((w) => {
        const f = frames[w] ?? null;
        return (
          <div key={w}>
            {w.padEnd(12, "\u00a0")} tx.loadPct {f ? f.loadPct.toFixed(1).padStart(5, "\u00a0") : "  —  "} · homes on{" "}
            {f ? `${homesOn(f)}/${f.homes.length}` : "—"}
            {f && !f.powerOn ? " · DARK" : ""}
          </div>
        );
      })}
      <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
        <button onClick={toggle}>{playing ? "pause" : "play"}</button>
        {SPEEDS.map((s) => (
          <button key={s} onClick={() => setSpeed(s)} style={{ fontWeight: s === speed ? 700 : 400 }}>
            {s}x
          </button>
        ))}
        <input
          type="range"
          min={0}
          max={recording.durationMin}
          step={0.1}
          value={t}
          onChange={(e) => scrub(Number(e.target.value))}
          aria-label="scrub"
        />
      </div>
    </div>
  );
}
