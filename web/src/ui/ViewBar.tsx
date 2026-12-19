/** Camera views, the story and the dashboard (top right); Aerial plan, Reset and Capture PNG with `?debug`. */
import { DEBUG } from "./debug";
import { btn, panel, segTrack } from "./panel";
import { useUi, type View } from "./uiStore";

const LABEL: Record<View, string> = { hero: "Street", aerial: "Aerial plan", tx: "Transformer", free: "Free look" };
const VIEWS: View[] = DEBUG ? ["hero", "aerial", "tx", "free"] : ["hero", "tx", "free"];

export function ViewBar() {
  const view = useUi((s) => s.view);
  const { setView, reset, capture, setStory } = useUi.getState();
  return (
    <div data-testid="viewbar" style={{ ...panel, position: "fixed", top: 12, right: 12, display: "flex", gap: 8, alignItems: "center", padding: 6 }}>
      <span style={{ fontSize: 12, color: "#7f8b96", paddingLeft: 4 }}>Camera</span>
      <div style={segTrack}>
        {VIEWS.map((v) => (
          <button key={v} style={btn(view === v ? "on" : "off")} onClick={() => setView(v)} data-view={v}>
            {LABEL[v]}
          </button>
        ))}
      </div>
      {DEBUG && (
        <>
          <button style={btn()} onClick={reset} title="Back to the hero view">
            Reset
          </button>
          <button style={btn()} onClick={capture} title="Save the current view as PNG (stamped SIMULATED)">
            Capture PNG
          </button>
        </>
      )}
      <span style={{ width: 1, alignSelf: "stretch", background: "rgba(230,237,243,0.12)" }} />
      <button style={btn()} onClick={() => setStory(true)} data-testid="story-button" title="Watch the five-step story again">
        ▶ Story
      </button>
      <a href="#lab" style={btn()} data-testid="lab-link">
        Model street lab
      </a>
      <a href="#dashboard" style={btn("primary")} data-testid="evidence-link">
        Dashboard →
      </a>
    </div>
  );
}
