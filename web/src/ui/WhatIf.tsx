/**
 * What-if panel (bottom left): POST /whatif with the scenario fields, then the four policies'
 * metrics as a results table and a small-multiple bar chart (one metric per chart, one axis
 * each). Every number is from the API response; the form starts from the scenario of the
 * recording the street plays (street12). The 3D street is not affected.
 */
import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, Cell, Tooltip, XAxis, YAxis } from "recharts";
import { API_BASE, postWhatif, WHATIF_RANGES, type PolicyMetrics, type WhatifRequest, type WhatifResponse } from "../data/api";
import { useTelemetry } from "../data/store";
import { WORLDS, type World } from "../data/telemetry";
import { muted, panel, POLICY_COLOR } from "./panel";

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

const fmt = (v: number, digits: number) => v.toFixed(digits);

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
        What if…
      </button>
    );
  }
  return (
    <div data-testid="whatif" data-status={status.kind} style={{ ...panel, ...pos, width: 600, maxHeight: "calc(100vh - 150px)", overflow: "auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
        <b>What if · four policies on one evening</b>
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
      <div style={{ ...muted, marginTop: 4 }}>POST {API_BASE ?? "(VITE_API_BASE not set)"}/whatif</div>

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
          <MetricBars key={m.key} metric={m} worlds={worlds} res={res} />
        ))}
      </div>
    </div>
  );
}

/** One metric, one horizontal bar per policy, named on the axis and labelled with its value. */
function MetricBars({ metric, worlds, res }: { metric: (typeof METRICS)[number]; worlds: World[]; res: WhatifResponse }) {
  const data = worlds.map((w) => ({ world: w, value: res.policies[w]!.metrics[metric.key] as number }));
  const max = Math.max(...data.map((d) => d.value));
  return (
    <figure style={{ margin: 0 }}>
      <figcaption style={{ ...muted, marginBottom: 2 }}>
        {metric.label}
        {metric.unit && ` (${metric.unit})`}
      </figcaption>
      <BarChart width={284} height={96} data={data} layout="vertical" margin={{ top: 0, right: 0, bottom: 0, left: 0 }} barCategoryGap={2}>
        <XAxis type="number" hide domain={[0, max > 0 ? max : 1]} />
        <YAxis type="category" dataKey="world" width={92} tickLine={false} axisLine={false} tick={{ fill: "#cfd8e0", fontSize: 11 }} />
        {/* Values on a right-hand axis, so a zero (no bar) still shows its number. */}
        <YAxis
          yAxisId="values"
          orientation="right"
          type="category"
          dataKey="world"
          width={44}
          tickLine={false}
          axisLine={false}
          tick={{ fill: "#cfd8e0", fontSize: 11 }}
          tickFormatter={(w: string) => fmt(data.find((d) => d.world === w)?.value ?? NaN, metric.digits)}
        />
        <Tooltip
          cursor={{ fill: "rgba(230,237,243,0.06)" }}
          content={({ active, payload }) =>
            active && payload?.length ? (
              <div style={{ ...panel, padding: "4px 6px" }}>
                {payload[0].payload.world}: {fmt(payload[0].payload.value, metric.digits)}
                {metric.unit && ` ${metric.unit}`}
              </div>
            ) : null
          }
        />
        <Bar dataKey="value" barSize={12} radius={[0, 4, 4, 0]} isAnimationActive={false}>
          {data.map((d) => (
            <Cell key={d.world} fill={POLICY_COLOR[d.world]} />
          ))}
        </Bar>
      </BarChart>
    </figure>
  );
}

const pos: React.CSSProperties = { position: "fixed", left: 8, bottom: 8 };
const input: React.CSSProperties = {
  width: 72,
  font: "inherit",
  color: "#E6EDF3",
  background: "rgba(230,237,243,0.06)",
  border: "1px solid rgba(230,237,243,0.25)",
  borderRadius: 4,
  padding: "2px 4px",
};
const runBtn = (enabled: boolean): React.CSSProperties => ({
  font: "inherit",
  color: "#0e1820",
  background: enabled ? "#E6EDF3" : "#7f8b96",
  border: 0,
  borderRadius: 4,
  padding: "4px 12px",
  cursor: enabled ? "pointer" : "default",
});
const closeBtn: React.CSSProperties = { font: "inherit", color: "#cfd8e0", background: "none", border: 0, cursor: "pointer" };
const th: React.CSSProperties = { fontWeight: 400, color: "#7f8b96", padding: "2px 4px", borderBottom: "1px solid rgba(230,237,243,0.15)", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "2px 4px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
