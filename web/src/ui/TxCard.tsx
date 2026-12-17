/**
 * Transformer card (click the TX): load %, hot-spot °C, health, voltage, time to trip and a
 * load sparkline for the last 30 min. Values come from the frame and the recorded events.
 * Voltage is not in the telemetry contract, so it shows as not available.
 */
import { useTelemetry } from "../data/store";
import { txHealth, txTrip } from "../data/insights";
import type { World } from "../data/telemetry";
import { muted, panel, POLICY_COLOR, TONE } from "./panel";
import { useUi } from "./uiStore";

const SPARK_MIN = 30;

function Sparkline({ values, max }: { values: number[]; max: number }) {
  const w = 220;
  const h = 36;
  if (values.length < 2) return <svg width={w} height={h} />;
  const y = (v: number) => h - 2 - (Math.min(v, max) / max) * (h - 4);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg width={w} height={h} style={{ display: "block", marginTop: 4 }}>
      <line x1={0} x2={w} y1={y(100)} y2={y(100)} stroke="#E5484D" strokeDasharray="3 3" strokeWidth={1} opacity={0.6} />
      <polyline points={pts} fill="none" stroke="#E6EDF3" strokeWidth={1.5} />
    </svg>
  );
}

export function TxCard({ world }: { world: World }) {
  const open = useUi((s) => s.txOpen);
  const { recording, t } = useTelemetry();
  const frame = useTelemetry((s) => s.frames[world] ?? null);
  if (!open || !recording) return null;
  const trip = txTrip(recording, world, t);
  const health = txHealth(frame, trip.tripped);
  const series = (recording.frames[world] ?? []).filter((f) => f.simMin <= t && f.simMin > t - SPARK_MIN).map((f) => f.loadPct);
  const max = Math.max(150, ...series);
  const row = (k: string, v: React.ReactNode) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
      <span style={muted}>{k}</span>
      <span>{v}</span>
    </div>
  );
  return (
    <div data-testid="tx-card" style={{ ...panel, position: "fixed", top: 52, right: 8, width: 240 }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <b>Transformer {recording.dtId}</b>
        <button
          onClick={() => useUi.getState().setTxOpen(false)}
          style={{ font: "inherit", color: "#cfd8e0", background: "none", border: 0, cursor: "pointer" }}
          aria-label="Close"
        >
          ×
        </button>
      </div>
      <div style={{ marginBottom: 6 }}>
        <span style={{ color: POLICY_COLOR[world] }}>{world}</span> ·{" "}
        <span style={muted}>{recording.source === "real" ? "real" : "simulated"}</span>
      </div>
      {row("load", frame ? `${frame.loadPct.toFixed(1)} % (${frame.loadKva.toFixed(0)} / ${frame.ratedKva.toFixed(0)} kVA)` : "—")}
      {row("hot-spot", frame ? `${frame.hotSpotC.toFixed(1)} °C` : "—")}
      {row("top oil", frame ? `${frame.topOilC.toFixed(1)} °C` : "—")}
      {row("health", <span style={{ color: TONE[health.tone] }}>● {health.label}</span>)}
      {row("voltage", <span style={muted}>n/a · not in telemetry</span>)}
      {row("time to trip", trip.tripped ? <span style={{ color: TONE.bad }}>{trip.text}</span> : trip.text)}
      <Sparkline values={series} max={max} />
      <div style={muted}>load, last {SPARK_MIN} min · dashed 100 %</div>
    </div>
  );
}
