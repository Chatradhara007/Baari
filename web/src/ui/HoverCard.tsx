/**
 * Hover card for a house: one row per home in it (room °C, heating / on / queued / dark, turn
 * ETA), the hovered window's home first. Hovering the TX shows a hint to click.
 */
import { useTelemetry } from "../data/store";
import { homeStatus, homeTurn, type HomeStatus } from "../data/insights";
import type { World } from "../data/telemetry";
import { useStreetRefs } from "../street/refs";
import { WINDOW_HEX } from "../street/Live";
import { muted, panel, swatch } from "./panel";
import { useUi } from "./uiStore";

const STATUS_COLOR: Record<HomeStatus, string> = { ...WINDOW_HEX, dark: "#2A3138" };

export function HoverCard({ world }: { world: World }) {
  const hover = useUi((s) => s.hover);
  const { recording, t, stage } = useTelemetry();
  const frame = useTelemetry((s) => s.frames[world] ?? null);
  const panes = useStreetRefs((s) => s.panes);
  if (!hover) return null;
  const pos: React.CSSProperties = {
    ...panel,
    position: "fixed",
    left: Math.min(hover.x + 14, window.innerWidth - 300),
    top: Math.min(hover.y + 14, window.innerHeight - 260),
    pointerEvents: "none",
    minWidth: 220,
  };
  if (hover.kind === "tx") {
    return (
      <div style={pos} data-testid="hover-card">
        <b>Transformer {recording?.dtId ?? ""}</b> · {frame ? `${frame.loadPct.toFixed(0)} % load` : "no telemetry"}
        <div style={muted}>click for details</div>
      </div>
    );
  }
  const homes = [...new Set(panes.filter((p) => p.house === hover.house && p.home >= 0).map((p) => p.home))].sort((a, b) =>
    a === hover.home ? -1 : b === hover.home ? 1 : a - b,
  );
  return (
    <div style={pos} data-testid="hover-card">
      <div>
        <b>{hover.house}</b> <span style={muted}>· {homes.length} homes · {recording?.source === "real" ? "real" : "simulated"}</span>
      </div>
      {!frame || !recording ? (
        <div style={muted}>{stage === "cut" ? "power cut · no telemetry yet" : "normal evening · no telemetry yet"}</div>
      ) : (
        homes.map((k) => {
          const h = frame.homes[k];
          if (!h) return null;
          const st = homeStatus(frame, h);
          return (
            <div key={k} style={{ fontWeight: k === hover.home ? 700 : 400, whiteSpace: "nowrap" }}>
              <span style={swatch(STATUS_COLOR[st])} />
              {h.id} · {h.tIn.toFixed(1)} °C · {st} · <span style={muted}>{homeTurn(recording, world, frame, h, t)}</span>
            </div>
          );
        })
      )}
      {frame && recording && <div style={{ ...muted, marginTop: 4 }}>ETA from the recorded run</div>}
    </div>
  );
}
