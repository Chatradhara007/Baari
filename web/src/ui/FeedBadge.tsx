/** Top-centre badge: where frames come from (Live / Replay), and the "Go live" button. */
import { API_BASE } from "../data/api";
import { useFeed } from "../data/feed";
import { DEFAULT_MOCK, useTelemetry } from "../data/store";
import { muted, panel, TONE } from "./panel";

export function FeedBadge() {
  const { mode, reason, runId, run, starting, error, goLive, connection } = useFeed();
  const t = useTelemetry((s) => s.t);
  const liveRun = useTelemetry((s) => (s.mode === "live" ? s.recording?.runId : null));
  const running = !!runId && run?.state !== "done" && run?.state !== "error";
  return (
    <div
      data-testid="feed"
      data-mode={mode}
      style={{ ...panel, position: "fixed", bottom: 8, left: "50%", transform: "translateX(-50%)", display: "flex", gap: 10, alignItems: "center", padding: "5px 10px" }}
    >
      {mode === "connecting" && <span>Connecting to live…</span>}
      {mode === "live" && (
        <span>
          <span style={{ color: TONE.ok }}>●</span> <b>LIVE</b> · {liveRun} · t {t.toFixed(1)} min · simulated
        </span>
      )}
      {mode === "replay" && (
        <span title={reason ?? ""}>
          <b data-testid="replay-badge" style={{ background: "#E6EDF3", color: "#0e1820", borderRadius: 3, padding: "0 5px" }}>
            Replay
          </b>{" "}
          {DEFAULT_MOCK} · simulated <span style={muted}>· {reason}</span>
        </span>
      )}
      {runId && (
        <span style={muted} data-testid="run-status">
          run {runId} · {run ? `${run.state} ${run.simMin.toFixed(0)}/${run.totalMin.toFixed(0)} min · ${run.timeScale}x` : "starting"}
        </span>
      )}
      <button
        onClick={() => void goLive()}
        disabled={!API_BASE || starting || running}
        title={API_BASE ? "POST /live/start: a new simulated run on this street" : "VITE_API_BASE is not set"}
        style={{
          font: "inherit",
          color: "#0e1820",
          background: !API_BASE || starting || running ? "#7f8b96" : "#30A46C",
          border: 0,
          borderRadius: 4,
          padding: "3px 10px",
          cursor: !API_BASE || starting || running ? "default" : "pointer",
        }}
      >
        {starting ? "Starting…" : running ? "Running…" : "Go live"}
      </button>
      {connection === "offline" && mode === "live" && <span style={{ color: TONE.warn }}>reconnecting…</span>}
      {error && (
        <span role="alert" style={{ color: "#FF9592", maxWidth: 360 }}>
          {error}
        </span>
      )}
    </div>
  );
}
