/**
 * Hover card for a house: one row per home in it (room °C, heating / on / queued / dark, and
 * "Turn #n" while waiting in Baari's line), the hovered window's home first. Hovering the TX
 * shows a hint to click.
 */
import { useTelemetry } from "../data/store";
import { homeForPane } from "../data/adapt";
import { homeStatus, turnLabel, type HomeStatus } from "../data/insights";
import type { World } from "../data/telemetry";
import { useStreetRefs } from "../street/refs";
import { WINDOW_HEX } from "../street/Live";
import { muted, panel, swatch } from "./panel";
import { useUi } from "./uiStore";

/** Buildings B1-B12 (one home each when telemetry has 12 homes). */
const BUILDINGS = 12;

const STATUS_COLOR: Record<HomeStatus, string> = { ...WINDOW_HEX, dark: "#2A3138" };

export function HoverCard({ world }: { world: World }) {
  const hover = useUi((s) => s.hover);
  const { recording, stage } = useTelemetry();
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
  const n = frame?.homes.length ?? 0;
  const own = (home: number) => homeForPane(hover.house, home, n, BUILDINGS);
  const hovered = hover.home === null ? null : own(hover.home);
  const homes = [...new Set(panes.filter((p) => p.house === hover.house).map((p) => own(p.home)))]
    .filter((k): k is number => k !== null)
    .sort((a, b) => (a === hovered ? -1 : b === hovered ? 1 : a - b));
  return (
    <div style={pos} data-testid="hover-card">
      <div>
        <b>{hover.house}</b>{" "}
        <span style={muted}>
          · {homes.length} {homes.length === 1 ? "home" : "homes"} · {recording?.source === "real" ? "real" : "simulated"}
        </span>
      </div>
      {!frame || !recording ? (
        <div style={muted}>{stage === "cut" ? "power cut · no telemetry yet" : "normal evening · no telemetry yet"}</div>
      ) : (
        homes.map((k) => {
          const h = frame.homes[k];
          if (!h) return null;
          const st = homeStatus(frame, h);
          const turn = turnLabel(h);
          return (
            <div key={k} style={{ fontWeight: k === hovered ? 700 : 400, whiteSpace: "nowrap" }}>
              <span style={swatch(STATUS_COLOR[st])} />
              {h.id}
              {h.source === "real" && <b style={{ color: "#f5c542" }}> 📍 real</b>} · {h.roomC.toFixed(1)} °C · {st}
              {turn && <b> · {turn}</b>}
            </div>
          );
        })
      )}
    </div>
  );
}
