/** Camera views and the way back to the story (top right, under the site header); Aerial plan, Reset and Capture PNG with `?debug`. */
import { DEBUG } from "./debug";
import { btn, panel, segTrack } from "./panel";
import { useUi, type View } from "./uiStore";
import { NAV_H } from "./SiteNav";
import { C } from "./theme";

const LABEL: Record<View, string> = { hero: "Street", aerial: "Aerial plan", tx: "Transformer", free: "Free look", walk: "Walk the lane" };
const VIEWS: View[] = DEBUG ? ["hero", "aerial", "tx", "free", "walk"] : ["hero", "tx", "free", "walk"];

export function ViewBar() {
  const view = useUi((s) => s.view);
  const { setView, reset, capture, setStory } = useUi.getState();
  return (
    <>
    {view === "walk" && (
      <div data-testid="walk-hint" style={{ ...panel, position: "fixed", bottom: 16, left: "50%", transform: "translateX(-50%)", padding: "8px 14px", fontSize: 13 }}>
        <b style={{ color: C.ink }}>W A S D</b> or <b style={{ color: C.ink }}>arrow keys</b> to walk · drag to look around
      </div>
    )}
    <div data-testid="viewbar" style={{ ...panel, position: "fixed", top: NAV_H + 12, right: 12, display: "flex", gap: 8, alignItems: "center", padding: 6 }}>
      <span style={{ fontSize: 12, color: C.muted, paddingLeft: 4 }}>Camera</span>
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
      <span style={{ width: 1, alignSelf: "stretch", background: "rgba(27,36,51,0.14)" }} />
      <button style={btn()} onClick={() => setStory(true)} data-testid="story-button" title="Watch the five-step story again">
        ▶ Back to the story
      </button>
    </div>
    </>
  );
}
