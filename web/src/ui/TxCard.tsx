/**
 * Transformer card (click the TX): load %, hot-spot °C, health, voltage, trip state and a
 * load sparkline for the last 30 min. Values come from the adapted frame and the recorded
 * events. Voltage is modelled by the engine (voltageSource "modelled"), never measured.
 */
import { useTelemetry } from "../data/store";
import { txHealth, txTripText } from "../data/insights";
import type { World } from "../data/telemetry";
import { muted, panel, POLICY_COLOR, TONE } from "./panel";
import { useUi } from "./uiStore";
import { NAV_H } from "./SiteNav";
import { C } from "./theme";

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
      <polyline points={pts} fill="none" stroke={C.ink} strokeWidth={1.5} />
    </svg>
  );
}

export function TxCard({ world }: { world: World }) {
  const open = useUi((s) => s.txOpen);
  const { recording, t } = useTelemetry();
  const frame = useTelemetry((s) => s.frames[world] ?? null);
  if (!open || !recording) return null;
  const health = txHealth(frame);
  const tripText = txTripText(recording, world, frame, t);
  const series = (recording.frames[world] ?? []).filter((f) => f.t <= t && f.t > t - SPARK_MIN).map((f) => f.loadPct);
  const max = Math.max(150, ...series);
  const row = (k: string, v: React.ReactNode) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
      <span style={muted}>{k}</span>
      <span>{v}</span>
    </div>
  );
  return (
    <div data-testid="tx-card" style={{ ...panel, position: "fixed", top: NAV_H + 62, right: 12, width: 250 }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <b>Transformer {recording.dtId}</b>
        <button
          onClick={() => useUi.getState().setTxOpen(false)}
          style={{ font: "inherit", color: C.body, background: "none", border: 0, cursor: "pointer" }}
          aria-label="Close"
        >
          ×
        </button>
      </div>
      <div style={{ marginBottom: 6 }}>
        <span style={{ color: POLICY_COLOR[world] }}>●</span> <span style={{ color: C.ink }}>{world}</span> ·{" "}
        <span style={muted}>{recording.source === "real" ? "real" : "simulated"}</span>
      </div>
      {row("load", frame ? `${frame.loadPct.toFixed(1)} % (${frame.loadKva.toFixed(0)} / ${frame.ratedKva.toFixed(0)} kVA)` : "—")}
      {row("hot-spot", frame ? `${frame.hotSpotC.toFixed(1)} °C` : "—")}
      {row("top oil", frame ? `${frame.topOilC.toFixed(1)} °C` : "—")}
      {row("health", <span style={{ color: TONE[health.tone] }}>● {health.label}</span>)}
      {row(
        "voltage",
        frame?.voltageV != null ? (
          <span>
            {frame.voltageV.toFixed(1)} V <span style={muted}>/ {frame.ratedV.toFixed(0)} · {frame.voltageSource}</span>
          </span>
        ) : (
          <span style={muted}>— · {frame ? "no power" : "no telemetry"}</span>
        ),
      )}
      {row("trip", frame?.tripped ? <span style={{ color: TONE.bad }}>{tripText}</span> : tripText)}
      <Sparkline values={series} max={max} />
      <div style={muted}>load, last {SPARK_MIN} min · dashed 100 %</div>
    </div>
  );
}
