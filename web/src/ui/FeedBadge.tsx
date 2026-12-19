/** Top-centre badge: where frames come from (Live / Replay), and the "Go live" button. */
import { API_BASE } from "../data/api";
import { useFeed } from "../data/feed";
import { DEFAULT_MOCK, useTelemetry } from "../data/store";
import { btn, muted, panel, TONE } from "./panel";
import { C } from "./theme";

export function FeedBadge({ floating = false }: { floating?: boolean }) {
  const { mode, reason, runId, run, starting, error, goLive, connection } = useFeed();
  const t = useTelemetry((s) => s.t);
  const liveRun = useTelemetry((s) => (s.mode === "live" ? s.recording?.runId : null));
  const running = !!runId && run?.state !== "done" && run?.state !== "error";
  const canGo = !!API_BASE && !starting && !running;
  const box: React.CSSProperties = floating
    ? { ...panel, position: "fixed", bottom: 12, left: "50%", transform: "translateX(-50%)", padding: "6px 10px" }
    : {};
  return (
    <div data-testid="feed" data-mode={mode} style={{ ...box, display: "flex", flexWrap: "wrap", gap: "4px 8px", alignItems: "center" }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        {mode === "connecting" && "Connecting to live…"}
        {mode === "live" && (
          <>
            <span style={{ color: TONE.ok }}>●</span> <b>LIVE</b> · {liveRun} <span style={muted}>· t {t.toFixed(1)} min</span>
          </>
        )}
        {mode === "replay" && (
          <span title={`${DEFAULT_MOCK}: ${reason ?? ""}`}>
            <b data-testid="replay-badge">Replay</b> <span style={muted}>of a recorded evening</span>
          </span>
        )}
      </span>
      <button
        onClick={() => void goLive()}
        disabled={!canGo}
        title={API_BASE ? "Start a new simulated run on AWS (POST /live/start)" : "VITE_API_BASE is not set"}
        style={{ ...btn(), color: canGo ? "#0e1820" : C.body, background: canGo ? "#30A46C" : "transparent", border: 0, opacity: canGo ? 1 : 0.6, cursor: canGo ? "pointer" : "default" }}
      >
        {starting ? "Starting…" : running ? "Running…" : "Go live"}
      </button>
      {runId && (
        <div style={{ ...muted, width: "100%", fontSize: 12 }} data-testid="run-status">
          run {runId} · {run ? `${run.state} ${run.simMin.toFixed(0)}/${run.totalMin.toFixed(0)} min · ${run.timeScale}x` : "starting"}
        </div>
      )}
      {connection === "offline" && mode === "live" && <div style={{ color: TONE.warn, width: "100%" }}>reconnecting…</div>}
      {error && (
        <div role="alert" style={{ color: C.bad, width: "100%" }}>
          {error}
        </div>
      )}
    </div>
  );
}
