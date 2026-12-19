/** Legend (bottom right): what the window, wire and smoke colours mean. Folds to one line. */
import { useState } from "react";
import { LOAD_COLORS, WIRE_IDLE } from "../street/Infra";
import { WINDOW_HEX } from "../street/Live";
import { muted, panel, swatch } from "./panel";
import { C } from "./theme";

const bar = (color: string): React.CSSProperties => ({ display: "block", height: 4, borderRadius: 2, background: color, marginBottom: 3 });
const head: React.CSSProperties = { ...muted, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.6, marginTop: 10, marginBottom: 4 };

export function Legend() {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="legend" style={{ ...panel, position: "fixed", right: 12, bottom: 12, width: 236 }}>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        style={{ all: "unset", display: "flex", width: "100%", justifyContent: "space-between", cursor: "pointer", color: C.ink, fontWeight: 600 }}
      >
        What the colours mean
        <span style={muted}>{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <>
          <div style={head}>Windows · one per home</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "3px 8px" }}>
            <span><span style={swatch(WINDOW_HEX.heating)} />heater on</span>
            <span><span style={swatch(WINDOW_HEX.queued)} />waiting turn</span>
            <span><span style={swatch(WINDOW_HEX.on)} />lit, no heater</span>
            <span><span style={swatch("#2A3138")} />dark</span>
          </div>
          <div style={head}>Wires · transformer load</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4, fontSize: 11 }}>
            <span><span style={bar(LOAD_COLORS.cold)} />&lt;70%</span>
            <span><span style={bar(LOAD_COLORS.amber)} />70–100</span>
            <span><span style={bar(LOAD_COLORS.red)} />&gt;100</span>
            <span><span style={bar(WIRE_IDLE)} />off</span>
          </div>
          <div style={{ marginTop: 10, display: "grid", gap: 3 }}>
            <span><span style={swatch("#8E9AA8", true)} />chimney smoke: a cold home</span>
            <span>📍 a real phone home (Telegram)</span>
          </div>
          <div style={{ ...muted, fontSize: 12, marginTop: 8 }}>Tip: click the transformer for its load and temperature.</div>
        </>
      )}
    </div>
  );
}
