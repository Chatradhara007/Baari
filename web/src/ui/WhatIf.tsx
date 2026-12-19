/**
 * What-if panel (bottom left): POST /whatif with the scenario fields, then the four policies'
 * metrics as a results table and a small-multiple bar chart (one metric per chart, one axis
 * each). Every number is from the API response; the form starts from the scenario of the
 * recording the street plays (street12). The 3D street is not affected.
 */
import { useEffect, useRef, useState } from "react";
import { API_BASE, postWhatif, WHATIF_RANGES, type PolicyMetrics, type WhatifRequest, type WhatifResponse } from "../data/api";
import { useTelemetry } from "../data/store";
import { WORLDS } from "../data/telemetry";
import { muted, panel, POLICY_COLOR } from "./panel";
import { fmt, PolicyBars } from "./PolicyBars";

const FIELDS: { key: keyof WhatifRequest; label: string; unit: string }[] = [
  { key: "tempC", label: "outside", unit: "°C" },
  { key: "cutHours", label: "cut", unit: "h" },
  { key: "adoptionPct", label: "adoption", unit: "%" },
  { key: "homes", label: "homes", unit: "" },
  { key: "ratedKva", label: "rated", unit: "kVA" },
  { key: "seed", label: "seed", unit: "" },
];

/** The five metrics shown, in table and chart order. */
const METRICS: { key: keyof PolicyMetrics; label: string; unit: string; digits: number }[] = [
  { key: "trips", label: "trips", unit: "", digits: 0 },
  { key: "overloadMin100", label: "overload >100 %", unit: "min", digits: 1 },
  { key: "lossOfLifeMin", label: "loss of life", unit: "min", digits: 2 },
  { key: "peakPct", label: "peak load", unit: "%", digits: 1 },
  { key: "maxWaitMin", label: "max wait", unit: "min", digits: 0 },
];


type Status = { kind: "idle" } | { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; res: WhatifResponse };

/** Form values from the recording's scenario (contract names), once it has loaded. */
function fromScenario(sc: Record<string, unknown>): Partial<WhatifRequest> {
  const out: Partial<WhatifRequest> = {};
  for (const { key } of FIELDS) if (typeof sc[key] === "number") out[key] = sc[key] as number;
  return out;
}

export function WhatIf() {
  const scenario = useTelemetry((s) => s.recording?.scenario);
  const [open, setOpen] = useState(new URLSearchParams(location.search).has("whatif"));
  const [form, setForm] = useState<Partial<WhatifRequest>>({});
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (scenario) setForm((f) => ({ ...fromScenario(scenario), ...f }));
  }, [scenario]);
  useEffect(() => () => abort.current?.abort(), []);

  const complete = FIELDS.every(({ key }) => typeof form[key] === "number" && Number.isFinite(form[key]));
  const run = async () => {
    if (!complete) return;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setStatus({ kind: "loading" });
    try {
      const res = await postWhatif(form as WhatifRequest, ctl.signal);
      if (!ctl.signal.aborted) setStatus({ kind: "ready", res });
    } catch (e) {
      if (!ctl.signal.aborted) setStatus({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };

  if (!open) {
    return (
      <button data-testid="whatif-open" onClick={() => setOpen(true)} style={{ ...panel, ...pos, cursor: "pointer" }}>
        <b>What if…</b> <span style={muted}>try your own street</span>
      </button>
    );
  }
  return (
    <div data-testid="whatif" data-status={status.kind} style={{ ...panel, ...pos, width: "min(600px, calc(100vw - 290px))", maxHeight: "max(260px, calc(100vh - 480px))", overflow: "auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
        <b style={{ color: "#E7E9EC" }}>What if · four ways to restore one evening</b>
        <button onClick={() => setOpen(false)} style={closeBtn} aria-label="Close">
          ×
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
        style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "end" }}
      >
        {FIELDS.map(({ key, label, unit }) => (
          <label key={key} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={muted}>
              {label}
              {unit && ` ${unit}`}
            </span>
            <input
              type="number"
              name={key}
              {...WHATIF_RANGES[key]}
              value={form[key] ?? ""}
              onChange={(e) => setForm({ ...form, [key]: e.target.value === "" ? undefined : Number(e.target.value) })}
              style={input}
            />
          </label>
        ))}
        <button type="submit" disabled={!complete || status.kind === "loading"} style={runBtn(complete && status.kind !== "loading")}>
          {status.kind === "loading" ? "Running…" : "Run"}
        </button>
      </form>
      <div style={{ ...muted, marginTop: 6, fontSize: 12 }} title={`POST ${API_BASE ?? "(VITE_API_BASE not set)"}/whatif`}>
        Runs the simulation on AWS. The 3D street keeps playing its recorded evening. For the lineman's check, open the{" "}
        <a href="#dashboard/check" style={{ color: "#C9CDD3" }}>
          Dashboard
        </a>
        .
      </div>

      {status.kind === "loading" && (
        <div role="status" style={{ marginTop: 10 }}>
          Simulating four policies…
        </div>
      )}
      {status.kind === "error" && (
        <div role="alert" data-testid="whatif-error" style={{ marginTop: 10, color: "#FF9592" }}>
          Could not run the what-if: {status.message}
        </div>
      )}
      {status.kind === "ready" && <Results res={status.res} />}
    </div>
  );
}

function Results({ res }: { res: WhatifResponse }) {
  const worlds = WORLDS.filter((w) => res.policies[w]);
  return (
    <div style={{ marginTop: 10 }}>
      <div style={muted}>
        {res.source === "sim" ? "Simulated" : "Real"} · engine {Number.isFinite(res.elapsedMs) ? `${Math.round(res.elapsedMs)} ms` : ""}
      </div>
      <table data-testid="whatif-table" style={{ width: "100%", borderCollapse: "collapse", marginTop: 4 }}>
        <thead>
          <tr>
            <th style={th}>policy</th>
            {METRICS.map((m) => (
              <th key={m.key} style={{ ...th, textAlign: "right" }}>
                {m.label}
                {m.unit && <span style={muted}> {m.unit}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {worlds.map((w) => (
            <tr key={w}>
              <td style={td}>
                <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: POLICY_COLOR[w], marginRight: 6 }} />
                {w}
              </td>
              {METRICS.map((m) => (
                <td key={m.key} style={{ ...td, textAlign: "right" }}>
                  {fmt(res.policies[w]!.metrics[m.key] as number, m.digits)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div data-testid="whatif-chart" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 12px", marginTop: 10 }}>
        {METRICS.map((m) => (
          <PolicyBars key={m.key} label={m.label} unit={m.unit} digits={m.digits} data={worlds.map((w) => ({ world: w, value: res.policies[w]!.metrics[m.key] as number }))} />
        ))}
      </div>
    </div>
  );
}

const pos: React.CSSProperties = { position: "fixed", left: 12, bottom: 12 };
const input: React.CSSProperties = {
  width: 72,
  font: "inherit",
  color: "#E7E9EC",
  background: "rgba(230,237,243,0.06)",
  border: "1px solid rgba(230,237,243,0.25)",
  borderRadius: 4,
  padding: "2px 4px",
};
const runBtn = (enabled: boolean): React.CSSProperties => ({
  font: "inherit",
  color: "#0e1820",
  background: enabled ? "#E7E9EC" : "#8A9099",
  border: 0,
  borderRadius: 4,
  padding: "4px 12px",
  cursor: enabled ? "pointer" : "default",
});
const closeBtn: React.CSSProperties = { font: "inherit", color: "#C9CDD3", background: "none", border: 0, cursor: "pointer" };
const th: React.CSSProperties = { fontWeight: 400, color: "#8A9099", padding: "2px 4px", borderBottom: "1px solid rgba(230,237,243,0.15)", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "2px 4px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
