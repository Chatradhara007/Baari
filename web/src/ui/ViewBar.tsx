/** Camera presets, Free look, Reset and Capture PNG (top right). */
import { panel } from "./panel";
import { useUi, type View } from "./uiStore";

const LABEL: Record<View, string> = { hero: "Hero", aerial: "Aerial plan", tx: "Close TX", free: "Free look" };

const btn = (active: boolean): React.CSSProperties => ({
  font: "inherit",
  color: active ? "#0e1820" : "#cfd8e0",
  background: active ? "#E6EDF3" : "transparent",
  border: "1px solid rgba(230, 237, 243, 0.25)",
  borderRadius: 4,
  padding: "3px 8px",
  cursor: "pointer",
});

export function ViewBar() {
  const view = useUi((s) => s.view);
  const { setView, reset, capture } = useUi.getState();
  return (
    <div data-testid="viewbar" style={{ ...panel, position: "fixed", top: 8, right: 8, display: "flex", gap: 6, padding: 6 }}>
      {(Object.keys(LABEL) as View[]).map((v) => (
        <button key={v} style={btn(view === v)} onClick={() => setView(v)} data-view={v}>
          {LABEL[v]}
        </button>
      ))}
      <button style={btn(false)} onClick={reset} title="Back to the hero view">
        Reset
      </button>
      <button style={btn(false)} onClick={capture} title="Save the current view as PNG (stamped SIMULATED)">
        Capture PNG
      </button>
      <a href="#evidence" style={{ ...btn(false), textDecoration: "none" }} data-testid="evidence-link">
        Evidence
      </a>
    </div>
  );
}
