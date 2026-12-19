/**
 * Validation section of the Evidence page: GET /validation. Every number comes from the API, which
 * computes it from the engine (the sweep is cached under the model's source hash). Rows the server
 * marks `pass: null` are known limits, shown with their reason and not counted.
 */
import { useEffect, useState } from "react";
import { getValidation, type SensitivityCell, type Validation as ValidationData } from "../data/api";
import { WORLDS } from "../data/telemetry";
import { muted, panel, POLICY_COLOR, swatch, TONE } from "./panel";
import { C } from "./theme";

type Status = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; v: ValidationData };

export function Validation() {
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    getValidation().then(
      (v) => live && setStatus({ kind: "ready", v }),
      (e: unknown) => live && setStatus({ kind: "error", message: e instanceof Error ? e.message : String(e) }),
    );
    return () => void (live = false);
  }, []);
  return (
    <section data-testid="validation" data-status={status.kind} style={{ marginTop: 24 }}>
      <h2 style={h2}>Is the model believable?</h2>
      {status.kind === "loading" && <div role="status">Running the model checks (the first call after a model change also runs the sweep, up to a minute)…</div>}
      {status.kind === "error" && (
        <div role="alert" style={{ color: C.bad }}>
          Could not load the validation: {status.message}
        </div>
      )}
      {status.kind === "ready" && <Body v={status.v} />}
    </section>
  );
}

function Body({ v }: { v: ValidationData }) {
  return (
    <>
      <div style={muted}>
        Computed by the engine on this request · model {v.modelVersion} · source: {v.source}
      </div>
      <div data-testid="validation-score" style={{ fontSize: 15, margin: "8px 0", color: v.passed === v.total ? TONE.ok : TONE.bad }}>
        {v.passed} / {v.total} checks pass
      </div>
      <table style={tbl}>
        <thead>
          <tr>
            <th style={th}></th>
            <th style={th}>claim</th>
            <th style={{ ...th, textAlign: "right" }}>value</th>
            <th style={th}>expected</th>
            <th style={th}>reference</th>
          </tr>
        </thead>
        <tbody>
          {v.checks.map((c) => (
            <tr key={c.id} data-check={c.id} data-pass={String(c.pass)}>
              <td style={{ ...td, color: c.pass === null ? TONE.warn : c.pass ? TONE.ok : TONE.bad }}>{c.pass === null ? "note" : c.pass ? "pass" : "FAIL"}</td>
              <td style={{ ...td, whiteSpace: "normal", maxWidth: 340 }}>{c.claim}</td>
              <td style={{ ...td, textAlign: "right" }}>{Array.isArray(c.value) ? c.value.join(", ") : String(c.value)}</td>
              <td style={td}>{c.expected}</td>
              <td style={{ ...td, ...muted, whiteSpace: "normal", maxWidth: 380 }}>{c.reference}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {v.sensitivity && <Sweep s={v.sensitivity} />}
    </>
  );
}

function Sweep({ s }: { s: NonNullable<ValidationData["sensitivity"]> }) {
  const at = (a: number, h: number): SensitivityCell | undefined => s.cells.find((x) => x.adoptionPct === a && x.homes === h);
  return (
    <div style={{ marginTop: 18 }}>
      <h2 style={h2}>How much load can each policy hold?</h2>
      <p style={{ maxWidth: 760, margin: "0 0 8px" }}>
        Percent of evenings that trip a {s.ratedKva} kVA transformer, by homes on it (columns) and share of homes that follow the plan
        (rows), {s.seedsPerCell} simulated evenings per cell. Green never trips, red always does. Load density decides trips here: heaters
        have no thermostat, so all of them come back at once whatever the weather or cut length.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
        {WORLDS.map((w) => (
          <div key={w} data-sweep={w} style={{ ...panel, padding: 8 }}>
            <div style={{ marginBottom: 4 }}>
              <span style={swatch(POLICY_COLOR[w])} />
              {w}
            </div>
            <table style={tbl}>
              <thead>
                <tr>
                  <th style={{ ...th, fontSize: 10 }}>adopt \ homes</th>
                  {s.homes.map((h) => (
                    <th key={h} style={{ ...th, fontSize: 10, textAlign: "center" }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.adoptions.map((a) => (
                  <tr key={a}>
                    <td style={{ ...td, fontSize: 10, ...muted }}>{a} %</td>
                    {s.homes.map((h) => {
                      const r = at(a, h)?.tripRate[w];
                      return (
                        <td key={h} title={r === undefined ? "" : `trip rate ${r}`} style={{ ...cell, background: r === undefined ? "transparent" : heat(r) }}>
                          {r === undefined ? "–" : Math.round(r * 100)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 0 -> green, 1 -> red, through amber. */
function heat(r: number): string {
  const x = Math.max(0, Math.min(1, r));
  const mix = (a: number, b: number, k: number) => Math.round(a + (b - a) * k);
  const [g, y, red] = [[48, 164, 108], [245, 165, 36], [229, 72, 77]];
  const [c1, c2, k] = x < 0.5 ? [g, y, x * 2] : [y, red, (x - 0.5) * 2];
  return `rgba(${mix(c1[0], c2[0], k)}, ${mix(c1[1], c2[1], k)}, ${mix(c1[2], c2[2], k)}, 0.55)`;
}

const h2: React.CSSProperties = { fontSize: 14, fontWeight: 600, margin: "0 0 8px", color: C.ink };
const tbl: React.CSSProperties = { borderCollapse: "collapse" };
const th: React.CSSProperties = { fontWeight: 400, color: C.muted, padding: "3px 8px", borderBottom: "1px solid rgba(27,36,51,0.18)", whiteSpace: "nowrap", textAlign: "left" };
const td: React.CSSProperties = { padding: "4px 8px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", verticalAlign: "top" };
const cell: React.CSSProperties = { width: 30, height: 20, textAlign: "center", fontSize: 10, color: C.ink, border: "1px solid #F4F1EA" };
