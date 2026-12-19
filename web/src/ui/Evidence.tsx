/**
 * Evidence page (#evidence): the Monte Carlo study from GET /evidence. It leads with the 30 %
 * adoption level (docs/contracts.md), and shows trips, time above rating and loss of life
 * together. Every number is from the API response; the lowest mean per metric is marked, and
 * nothing else is claimed.
 */
import { useEffect, useState } from "react";
import { API_BASE, getEvidence, type Evidence as EvidenceData, type EvidenceTable } from "../data/api";
import { WORLDS, type World } from "../data/telemetry";
import { muted, panel, POLICY_COLOR, swatch } from "./panel";
import { fmt, PolicyBars } from "./PolicyBars";
import { Validation } from "./Validation";

/** The adoption level shown first. */
export const LEAD_ADOPTION = "30";

const METRICS = [
  { key: "trips", label: "trips per evening", unit: "", digits: 3 },
  { key: "overloadMin100", label: "time above 100 % load", unit: "min", digits: 1 },
  { key: "lossOfLifeMin", label: "insulation loss of life", unit: "min", digits: 2 },
] as const;
type MetricKey = (typeof METRICS)[number]["key"];

type Status = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; ev: EvidenceData };

export function Evidence() {
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    getEvidence().then(
      (ev) => live && setStatus({ kind: "ready", ev }),
      (e: unknown) => live && setStatus({ kind: "error", message: e instanceof Error ? e.message : String(e) }),
    );
    return () => void (live = false);
  }, []);

  return (
    <main data-testid="evidence" data-status={status.kind} style={page}>
      <nav style={{ marginBottom: 12 }}>
        <a href="#" style={link}>
          ← Street
        </a>
      </nav>
      <h1 style={{ fontSize: 18, margin: "0 0 4px", color: "#E6EDF3" }}>Evidence</h1>
      {status.kind === "loading" && <div role="status">Loading the study from {API_BASE ?? "(VITE_API_BASE not set)"}/evidence…</div>}
      {status.kind === "error" && (
        <div role="alert" data-testid="evidence-error" style={{ color: "#FF9592" }}>
          Could not load the evidence: {status.message}
        </div>
      )}
      {status.kind === "ready" && <Study ev={status.ev} />}
      <Validation />
    </main>
  );
}

export function Study({ ev }: { ev: EvidenceData }) {
  const lead = ev.byAdoption[LEAD_ADOPTION];
  const others = Object.keys(ev.byAdoption)
    .filter((k) => k !== LEAD_ADOPTION)
    .sort((a, b) => Number(a) - Number(b));
  const rows: { key: string; label: string; n: number | null; table: EvidenceTable }[] = [
    ...(lead ? [{ key: LEAD_ADOPTION, label: `${LEAD_ADOPTION} %`, n: lead.n, table: lead.table }] : []),
    ...others.map((k) => ({ key: k, label: `${k} %`, n: ev.byAdoption[k].n, table: ev.byAdoption[k].table })),
    { key: "all", label: "all evenings", n: null, table: ev.table },
  ];
  return (
    <>
      <div data-testid="evidence-source" style={muted}>
        {ev.source === "sim" ? "Simulated" : "Real"} Monte Carlo study {ev.studyId} · {ev.seeds} seeds · source: {ev.source}
      </div>
      <p style={{ maxWidth: 720 }}>
        Trips, time above rating and loss of life are shown together: one number alone can hide a cost. Each value is the
        mean over the evenings at that adoption level (share of homes that follow the plan); p05–p95 under it.
        "Lowest" for time above rating and loss of life is only given to policies that trip on at most{" "}
        {MAX_TRIPS_FOR_BEST * 100} % of evenings: a tripped street goes dark, which is not safer.
      </p>

      {lead ? (
        <section data-testid="evidence-lead" style={{ ...panel, padding: 14, marginTop: 8 }}>
          <h2 style={h2}>
            {LEAD_ADOPTION} % adoption <span style={muted}>· {lead.n} evenings</span>
          </h2>
          <LeadTable table={lead.table} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 12 }}>
            {METRICS.map((m) => (
              <PolicyBars
                key={m.key}
                label={m.label}
                unit={m.unit}
                digits={m.digits}
                width={300}
                data={worldsIn(lead.table).map((w) => {
                  const s = lead.table[w][m.key];
                  return { world: w, value: s?.mean ?? 0, range: [s?.p05 ?? null, s?.p95 ?? null] as [number | null, number | null] };
                })}
              />
            ))}
          </div>
        </section>
      ) : (
        <div role="alert" style={{ color: "#FF9592" }}>
          The study has no {LEAD_ADOPTION} % adoption level.
        </div>
      )}

      <section style={{ marginTop: 20 }}>
        <h2 style={h2}>By adoption level</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
          {METRICS.map((m) => (
            <ByAdoption key={m.key} metric={m.key} rows={rows} />
          ))}
        </div>
      </section>
    </>
  );
}

const worldsIn = (t: EvidenceTable): World[] => WORLDS.filter((w) => t[w]);

const MAX_TRIPS_FOR_BEST = 0.05;

/** Policies with the lowest mean of a metric; ties all count. Empty when every policy is equal. */
function lowest(t: EvidenceTable, metric: MetricKey): Set<World> {
  // A tripped street is dark, which lowers its time above rating without being safe: compare the
  // other metrics only among policies that trip on at most MAX_TRIPS_FOR_BEST of evenings.
  const eligible = metric === "trips" ? worldsIn(t) : worldsIn(t).filter((w) => (t[w].trips?.mean ?? 1) <= MAX_TRIPS_FOR_BEST);
  const vals = eligible.map((w) => [w, t[w][metric]?.mean] as const).filter((x): x is readonly [World, number] => typeof x[1] === "number");
  if (vals.length === 0 || vals.every(([, v]) => v === vals[0][1])) return new Set();
  const min = Math.min(...vals.map(([, v]) => v));
  return new Set(vals.filter(([, v]) => v === min).map(([w]) => w));
}

function LeadTable({ table }: { table: EvidenceTable }) {
  return (
    <table data-testid="evidence-lead-table" style={tbl}>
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
        {worldsIn(table).map((w) => (
          <tr key={w} data-world={w}>
            <td style={td}>
              <span style={swatch(POLICY_COLOR[w])} />
              {w}
            </td>
            {METRICS.map((m) => {
              const s = table[w][m.key];
              const best = lowest(table, m.key).has(w);
              return (
                <td key={m.key} data-metric={m.key} style={{ ...td, textAlign: "right" }}>
                  <span style={{ fontWeight: best ? 700 : 400, color: best ? "#E6EDF3" : undefined }}>{fmt(s?.mean ?? null, m.digits)}</span>
                  {best && <span style={muted}> lowest</span>}
                  <div style={{ ...muted, fontSize: 11 }}>
                    {fmt(s?.p05 ?? null, m.digits)}–{fmt(s?.p95 ?? null, m.digits)}
                  </div>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ByAdoption({ metric, rows }: { metric: MetricKey; rows: { key: string; label: string; n: number | null; table: EvidenceTable }[] }) {
  const m = METRICS.find((x) => x.key === metric)!;
  const worlds = WORLDS.filter((w) => rows.some((r) => r.table[w]));
  return (
    <div style={{ ...panel, padding: 10 }}>
      <div style={{ marginBottom: 4, color: "#E6EDF3" }}>
        {m.label}
        {m.unit && <span style={muted}> ({m.unit}, mean)</span>}
      </div>
      <table data-testid={`evidence-by-${metric}`} style={tbl}>
        <thead>
          <tr>
            <th style={th}>adoption</th>
            {worlds.map((w) => (
              <th key={w} style={{ ...th, textAlign: "right" }}>
                <span style={swatch(POLICY_COLOR[w])} />
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const best = lowest(r.table, metric);
            return (
              <tr key={r.key} data-adoption={r.key} style={r.key === LEAD_ADOPTION ? { background: "rgba(230,237,243,0.07)" } : undefined}>
                <td style={td}>
                  {r.label}
                  {r.n !== null && <span style={muted}> · n {r.n}</span>}
                </td>
                {worlds.map((w) => (
                  <td key={w} style={{ ...td, textAlign: "right", fontWeight: best.has(w) ? 700 : 400, color: best.has(w) ? "#E6EDF3" : undefined }}>
                    {fmt(r.table[w]?.[metric]?.mean ?? null, m.digits)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const page: React.CSSProperties = {
  ...panel,
  userSelect: "text",
  border: 0,
  borderRadius: 0,
  background: "#0b1218",
  height: "100vh",
  overflow: "auto",
  boxSizing: "border-box",
  padding: "20px 24px",
  fontSize: 13,
};
const link: React.CSSProperties = { color: "#cfd8e0" };
const h2: React.CSSProperties = { fontSize: 14, fontWeight: 600, margin: "0 0 8px", color: "#E6EDF3" };
const tbl: React.CSSProperties = { borderCollapse: "collapse" };
const th: React.CSSProperties = { fontWeight: 400, color: "#7f8b96", padding: "3px 8px", borderBottom: "1px solid rgba(230,237,243,0.15)", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "4px 8px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", verticalAlign: "top" };
