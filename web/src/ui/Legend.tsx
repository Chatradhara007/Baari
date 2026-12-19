/** Legend (bottom right): what the window and wire colours mean. */
import { useState } from "react";
import { useTelemetry } from "../data/store";
import { LOAD_COLORS, WIRE_IDLE } from "../street/Infra";
import { WINDOW_HEX } from "../street/Live";
import { muted, panel, swatch } from "./panel";

const line = (color: string): React.CSSProperties => ({
  display: "inline-block",
  width: 18,
  height: 3,
  marginRight: 6,
  verticalAlign: "3px",
  background: color,
  borderRadius: 2,
});

export function Legend() {
  const [open, setOpen] = useState(true);
  const source = useTelemetry((s) => s.recording?.source);
  return (
    <div data-testid="legend" style={{ ...panel, position: "fixed", right: 8, bottom: 8, width: 210 }}>
      <div style={{ display: "flex", justifyContent: "space-between", cursor: "pointer" }} onClick={() => setOpen(!open)}>
        <b>Legend</b>
        <span style={muted}>{open ? "–" : "+"}</span>
      </div>
      {open && (
        <>
          <div style={{ ...muted, marginTop: 6 }}>Windows · one per home</div>
          <div><span style={swatch(WINDOW_HEX.heating)} />heater on</div>
          <div><span style={swatch(WINDOW_HEX.on)} />power on, heater off</div>
          <div><span style={swatch(WINDOW_HEX.queued)} />waiting for its turn</div>
          <div><span style={swatch("#2A3138")} />dark (cut or trip)</div>
          <div style={{ marginTop: 4 }}>
            <span style={swatch("#8E9AA8")} />chimney smoke: home wants heat, has none (bukhari lit; visual only)
          </div>
          <div style={{ ...muted, marginTop: 6 }}>Street wires · transformer load</div>
          <div><span style={line(LOAD_COLORS.cold)} />under 70 %</div>
          <div><span style={line(LOAD_COLORS.amber)} />70–100 %</div>
          <div><span style={line(LOAD_COLORS.red)} />over 100 %</div>
          <div><span style={line(WIRE_IDLE)} />no power</div>
          <div style={{ marginTop: 6 }}>Click the transformer for its load.</div>
          <div>
            <span style={{ background: "#f5c542", color: "#1a1400", borderRadius: 3, padding: "0 3px", marginRight: 4 }}>📍</span>
            a real (Telegram) home
          </div>
          <div style={{ ...muted, marginTop: 6 }}>Data: {source === "real" ? "real" : source === "sim" ? "simulated" : "—"}</div>
        </>
      )}
    </div>
  );
}
