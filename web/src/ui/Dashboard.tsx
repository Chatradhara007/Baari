/**
 * Dashboard (#dashboard, also #evidence): four questions, one tab each (#dashboard/<tab>).
 *   1 What happened?          the study's headline at 30 % adoption: the win and its costs, side by side
 *   2 Check a transformer      POST /restore-check + /whatif: verdict, all at once vs Baari, load over time
 *   3 How many homes must join? GET /evidence byAdoption: trips, time above rating, homes left without heat
 *   4 Can I trust the model?   GET /validation: checks passed, each claim with its reference
 * The full study tables are the last tab (#evidence opens it). Every number is read from the API; everything is simulated
 * and says so.
 *
 * Charts (dataviz skill): policy colours are fixed by CLAUDE.md and fail the CVD check on this dark
 * surface (round robin grey vs Baari green), so the charts use emphasis: everyone-at-once and Baari
 * solid, stagger and round robin dashed, every line named at its end, a legend, and tooltips.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  getEvidence,
  getValidation,
  postRestoreCheck,
  postWhatif,
  type CheckRequest,
  type Evidence as EvidenceData,
  type Headline,
  type RestoreCheck,
  type RestoreSide,
  type Validation as ValidationData,
  type WhatifResponse,
} from "../data/api";
import { WORLDS, type World } from "../data/telemetry";
import { Study } from "./Evidence";
import { POLICY_COLOR } from "./panel";
import { C, FONT } from "./theme";

const INK = C.ink;
const MUTED = C.muted;
const GRID = "#1A2638";
const CARD = C.card;
const LINE_BORDER = `1px solid ${C.border}`;
/** Warning tone for costs: not the stagger amber, which is a series colour. */
const COST = "#E8C468";
const GOOD = "#3DD68C";
const BAD = "#FF6369";

const NAME: Record<World, string> = { uncontrolled: "Everyone at once", stagger: "Stagger", roundrobin: "Round robin", baari: "Baari" };
const DASHED: Record<World, boolean> = { uncontrolled: false, stagger: true, roundrobin: true, baari: false };

type Load<T> = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: T };
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function useLoad<T>(fn: () => Promise<T>): Load<T> {
  const [s, set] = useState<Load<T>>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    fn().then(
      (data) => live && set({ kind: "ready", data }),
      (e: unknown) => live && set({ kind: "error", message: errMsg(e) }),
    );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return s;
}

const n = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(d));

type Tab = "results" | "check" | "adoption" | "trust" | "numbers";
const TABS: { id: Tab; label: string; q: string }[] = [
  { id: "results", label: "Results", q: "What happened?" },
  { id: "check", label: "Check a transformer", q: "Does this street trip?" },
  { id: "adoption", label: "How many must join", q: "How many homes need to follow Baari?" },
  { id: "trust", label: "Model checks", q: "Can I trust the model?" },
  { id: "numbers", label: "All numbers", q: "Every study table" },
];

/** `#dashboard/<tab>`; `#evidence` (the old page) opens the tables. */
function tabFromHash(hash: string): Tab {
  if (hash === "#evidence") return "numbers";
  const t = hash.split("/")[1] as Tab | undefined;
  return TABS.some((x) => x.id === t) ? (t as Tab) : "results";
}

function useHash(): string {
  const [h, set] = useState(location.hash);
  useEffect(() => {
    const on = () => set(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return h;
}

export function Dashboard() {
  const ev = useLoad(getEvidence);
  const tab = tabFromHash(useHash());
  const i = TABS.findIndex((t) => t.id === tab);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
  }, [tab]);
  return (
    <main ref={main} data-testid="evidence" data-status={ev.kind} data-tab={tab} style={page}>
      <header style={{ display: "flex", alignItems: "baseline", gap: 24, flexWrap: "wrap" }}>
        <a href="#" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
          <span style={{ font: `600 26px/1 ${FONT.display}`, color: INK }}>Baari</span>
          <span style={{ width: 7, height: 7, borderRadius: 4, background: C.accent, boxShadow: `0 0 10px ${C.accent}` }} />
        </a>
        <nav style={{ display: "flex", gap: 16 }}>
          <a href="#" style={navLink}>
            Street story
          </a>
          <a href="#lab" style={navLink}>
            Model street lab
          </a>
          <span style={{ ...navLink, color: INK, borderBottom: `2px solid ${POLICY_COLOR.baari}` }}>Dashboard</span>
        </nav>
        <span style={{ flex: 1 }} />
        <span style={pill}>All figures simulated · source: sim</span>
      </header>
      <p style={{ color: MUTED, maxWidth: 760, margin: "10px 0 0" }}>
        After a winter power cut, every heater switches on at once and the pole transformer trips again. Baari gives homes turns,
        coldest first, so the transformer holds. Four questions, one tab each; every number comes from the simulations, costs included.
      </p>

      <nav role="tablist" data-testid="dash-tabs" style={tabBar}>
        {TABS.map((t, k) => (
          <a key={t.id} role="tab" aria-selected={t.id === tab} href={`#dashboard/${t.id}`} data-tab={t.id} style={tabStyle(t.id === tab)}>
            {k < 4 && <span style={{ color: t.id === tab ? POLICY_COLOR.baari : MUTED, marginRight: 6 }}>{k + 1}</span>}
            {t.label}
          </a>
        ))}
      </nav>

      {ev.kind === "loading" && tab !== "check" && tab !== "trust" && <div role="status" style={{ marginTop: 24 }}>Loading the study…</div>}
      {ev.kind === "error" && tab !== "check" && tab !== "trust" && (
        <div role="alert" data-testid="evidence-error" style={{ color: BAD, marginTop: 24 }}>
          Could not load the study: {ev.message}
        </div>
      )}
      {tab === "results" && ev.kind === "ready" && <WhatHappened ev={ev.data} />}
      {tab === "check" && <RestoreTool />}
      {tab === "adoption" && ev.kind === "ready" && <ByAdoption ev={ev.data} />}
      {tab === "trust" && <TrustSection />}
      {tab === "numbers" && ev.kind === "ready" && (
        <Section title="All study numbers" sub={`Study ${ev.data.studyId}: every table, with p05–p95 ranges.`}>
          <div style={{ ...card, font: "12px/1.45 ui-monospace, Menlo, monospace" }}>
            <Study ev={ev.data} />
          </div>
        </Section>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 28, flexWrap: "wrap" }}>
        {i > 0 ? (
          <a href={`#dashboard/${TABS[i - 1].id}`} style={stepBtn(false)}>
            ← {TABS[i - 1].label}
          </a>
        ) : (
          <a href="#" style={stepBtn(false)}>
            ← Watch the street story
          </a>
        )}
        {i < TABS.length - 1 && (
          <a href={`#dashboard/${TABS[i + 1].id}`} style={stepBtn(true)} data-testid="dash-next">
            Next: {TABS[i + 1].q} →
          </a>
        )}
      </div>
    </main>
  );
}

/* ---------- 1 What happened? ---------- */

function WhatHappened({ ev }: { ev: EvidenceData }) {
  const h = ev.headline;
  return (
    <Section n={1} title="What happened?" sub={h ? `${h.evenings} simulated winter evenings · ${h.adoptionPct}% of homes follow Baari · study ${ev.studyId}` : `study ${ev.studyId}`}>
      {!h ? (
        <div style={{ color: MUTED }}>This study has no headline yet (rerun the study). The tables below still have every number.</div>
      ) : (
        <>
          <div data-testid="hero" style={{ ...card, display: "flex", gap: 32, alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <div style={{ color: MUTED }}>Evenings where the transformer tripped</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 20, marginTop: 6 }}>
                <Big world="uncontrolled" value={`${n(h.tripRatePct.uncontrolled, 1)}%`} />
                <span style={{ fontSize: 28, color: MUTED }}>→</span>
                <Big world="baari" value={`${n(h.tripRatePct.baari, 1)}%`} />
              </div>
            </div>
            <div style={{ flex: 1, minWidth: 280, color: INK }}>{h.line}</div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12, marginTop: 12 }}>
            <Tile title="Home-minutes without power after the restore" note="What a trip costs. The study assumes a tripped transformer stays off for the rest of the 2-hour window." h={h} field="darkHomeMinMean" digits={0} />
            <Tile title="Minutes above the transformer's rating" note="Trade-off: Baari keeps it running, often above nameplate." h={h} field="overloadMin100Mean" digits={0} cost />
            <Tile title="Homes that followed turns but got no heat" note="Trade-off: homes not following Baari take the headroom." h={h} field="homesNeverHeatedMean" digits={1} cost />
            <Tile
              title="Hottest point inside the transformer"
              note={`Trips at ${n(h.tripHotSpotC)} °C. Cold air keeps it low, which is why running above rating is survivable here.`}
              h={h}
              field="peakHotSpotCMean"
              digits={0}
              unit=" °C"
            />
          </div>
          <div style={{ ...card, marginTop: 12, borderLeft: `3px solid ${COST}` }}>
            <b style={{ color: COST }}>⚠ Honest limits</b> <span style={{ color: INK }}>{h.caveat}</span>
          </div>
        </>
      )}
    </Section>
  );
}

function Big({ world, value }: { world: World; value: string }) {
  return (
    <div>
      <div style={{ font: `600 clamp(38px, 10vw, 60px)/1 ${FONT.display}`, color: INK, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      <div style={{ marginTop: 6, color: MUTED }}>
        <Swatch world={world} />
        {NAME[world]}
      </div>
    </div>
  );
}

type HeadlineField = "darkHomeMinMean" | "overloadMin100Mean" | "homesNeverHeatedMean" | "peakHotSpotCMean";

function Tile({ title, note, h, field, digits, unit = "", cost }: { title: string; note: string; h: Headline; field: HeadlineField; digits: number; unit?: string; cost?: boolean }) {
  return (
    <div style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ color: MUTED, minHeight: 36 }}>
        {cost && <span style={{ color: COST }}>⚠ </span>}
        {title}
      </div>
      {(["uncontrolled", "baari"] as const).map((w) => (
        <div key={w} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span>
            <Swatch world={w} />
            {NAME[w]}
          </span>
          <span style={{ font: `600 26px/1 ${FONT.display}`, fontVariantNumeric: "tabular-nums" }}>
            {n(h[field][w], digits)}
            {unit}
          </span>
        </div>
      ))}
      <div style={{ color: MUTED, fontSize: 12 }}>{note}</div>
    </div>
  );
}

/* ---------- 2 Check a transformer ---------- */

interface Preset {
  id: string;
  label: string;
  req: CheckRequest;
}
/** Starting points for the form; the scenario's own numbers come back from the API. */
const PRESETS: Preset[] = [
  { id: "default", label: "Typical street", req: { homes: 80, ratedKva: 100, tempC: -3, cutHours: 3, adoptionPct: 100 } },
  { id: "partial", label: "Only 30% follow Baari", req: { homes: 80, ratedKva: 100, tempC: -3, cutHours: 3, adoptionPct: 30 } },
  { id: "srinagar", label: "Srinagar, coldest evening of Dec 2024", req: { scenario: "srinagar-night", homes: 80, ratedKva: 100, adoptionPct: 100 } },
];

const FIELDS = [
  { key: "homes", label: "Homes on this transformer", min: 10, max: 200, step: 5, unit: "" },
  { key: "ratedKva", label: "Transformer rating", min: 25, max: 250, step: 5, unit: " kVA" },
  { key: "tempC", label: "Outdoor temperature", min: -15, max: 10, step: 0.5, unit: " °C" },
  { key: "cutHours", label: "How long the power was off", min: 0.5, max: 12, step: 0.5, unit: " h" },
  { key: "adoptionPct", label: "Homes following Baari", min: 0, max: 100, step: 5, unit: "%" },
] as const;
type FieldKey = (typeof FIELDS)[number]["key"];

type CheckResult = { check: RestoreCheck; whatif: WhatifResponse };

function RestoreTool() {
  const [req, setReq] = useState<CheckRequest>(PRESETS[0].req);
  const [res, setRes] = useState<Load<CheckResult>>({ kind: "loading" });
  const fixed = req.scenario === "srinagar-night"; // the scenario owns tempC and cutHours (contracts.md)

  const run = (r: CheckRequest) => {
    setRes({ kind: "loading" });
    Promise.all([postRestoreCheck(r), postWhatif({ seed: 7, ...(r as Required<CheckRequest>) })]).then(
      ([check, whatif]) => setRes({ kind: "ready", data: { check, whatif } }),
      (e: unknown) => setRes({ kind: "error", message: errMsg(e) }),
    );
  };
  useEffect(() => run(PRESETS[0].req), []);

  const shown = (k: FieldKey): number | undefined => {
    const fromApi = res.kind === "ready" ? res.data.check.scenario[k] : undefined;
    return (req[k] as number | undefined) ?? (typeof fromApi === "number" ? fromApi : undefined);
  };

  return (
    <Section n={2} title="Check a transformer before restoring it" sub="The lineman's question: if I close the switch now, does it trip? Runs the simulation for this street.">
      <div data-testid="restore-tool" style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <div style={{ ...card, flex: "1 1 260px", maxWidth: 340, boxSizing: "border-box" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
            {PRESETS.map((p) => (
              <button
                key={p.id}
                style={chip(JSON.stringify(p.req) === JSON.stringify(req))}
                onClick={() => {
                  setReq(p.req);
                  run(p.req);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          {FIELDS.map((f) => {
            const locked = fixed && (f.key === "tempC" || f.key === "cutHours");
            const v = shown(f.key);
            return (
              <label key={f.key} style={{ display: "block", marginBottom: 10, opacity: locked ? 0.7 : 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: MUTED }}>{f.label}</span>
                  <b>
                    {v === undefined ? "—" : v}
                    {f.unit}
                    {locked && <span style={{ color: MUTED, fontWeight: 400 }}>{f.key === "tempC" ? " (observed)" : " (fixed)"}</span>}
                  </b>
                </div>
                <input
                  type="range"
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={v ?? f.min}
                  disabled={locked}
                  onChange={(e) => setReq({ ...req, [f.key]: Number(e.target.value) })}
                  style={{ width: "100%", accentColor: POLICY_COLOR.baari }}
                  aria-label={f.label}
                />
              </label>
            );
          })}
          <button onClick={() => run(req)} style={{ ...chip(true), width: "100%", padding: "8px 0", fontWeight: 600 }} data-testid="restore-run">
            Check this street
          </button>
          <div style={{ color: MUTED, fontSize: 12, marginTop: 8 }}>
            {fixed ? "Temperature is Open-Meteo's observed weather for that evening; the cut length is fixed by the scenario. Homes and the cut are simulated." : "Simulated street; the same model as the study."}
          </div>
        </div>
        <div style={{ flex: "999 1 420px", minWidth: 0 }}>
          {res.kind === "loading" && <div style={card} role="status">Simulating this street…</div>}
          {res.kind === "error" && (
            <div style={{ ...card, color: BAD }} role="alert">
              Could not run the check: {res.message}
            </div>
          )}
          {res.kind === "ready" && <CheckResultView r={res.data} />}
        </div>
      </div>
    </Section>
  );
}

const VERDICT: Record<RestoreCheck["verdict"], { icon: string; color: string; text: string }> = {
  trip_unless_staged: { icon: "✕", color: BAD, text: "Everyone at once trips this transformer. With Baari it holds." },
  safe: { icon: "✓", color: GOOD, text: "Safe either way: this transformer holds even if everyone switches on at once." },
  trips_anyway: { icon: "✕", color: BAD, text: "It trips even with Baari: restore this street in sections." },
};

const ROWS: { key: keyof RestoreSide; label: string; fmt: (v: number | null) => string; better: "low" | "high" }[] = [
  { key: "trips", label: "Trips", fmt: (v) => n(v), better: "low" },
  { key: "firstTripMin", label: "First trip after", fmt: (v) => (v === null ? "never" : `${n(v, 1)} min`), better: "high" },
  { key: "peakPct", label: "Peak load (% of rating)", fmt: (v) => `${n(v, 0)}%`, better: "low" },
  { key: "overloadMin100", label: "Minutes above rating", fmt: (v) => n(v, 0), better: "low" },
  { key: "darkHomeMin", label: "Home-minutes without power", fmt: (v) => n(v, 0), better: "low" },
  { key: "heatDeliveredKwh", label: "Heat delivered (kWh)", fmt: (v) => n(v, 1), better: "high" },
  { key: "maxWaitMin", label: "Longest wait for a turn", fmt: (v) => `${n(v, 0)} min`, better: "low" },
  { key: "homesNeverHeated", label: "Homes that got no heat", fmt: (v) => n(v, 0), better: "low" },
];

function CheckResultView({ r }: { r: CheckResult }) {
  const v = VERDICT[r.check.verdict];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div data-testid="verdict" data-verdict={r.check.verdict} style={{ ...card, borderLeft: `4px solid ${v.color}`, fontSize: 18, fontWeight: 600 }}>
        <span style={{ color: v.color }}>{v.icon}</span> {v.text}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        <div style={{ ...card, flex: "1 1 280px", minWidth: 0 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ color: MUTED, textAlign: "right" }}>
                <th style={{ textAlign: "left", fontWeight: 400 }} />
                <th style={th}>
                  <Swatch world="uncontrolled" />
                  All at once
                </th>
                <th style={th}>
                  <Swatch world="baari" />
                  Baari
                </th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.key} style={{ borderTop: LINE_BORDER }}>
                  <td style={{ padding: "6px 0", color: MUTED }}>{row.label}</td>
                  <td style={td}>{row.fmt(r.check.allAtOnce[row.key])}</td>
                  <td style={td}>{row.fmt(r.check.withBaari[row.key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ ...card, flex: "1.4 1 320px", minWidth: 0 }}>
          <div style={{ color: MUTED, marginBottom: 6 }}>Transformer load after the power returns</div>
          <LoadChart whatif={r.whatif} />
        </div>
      </div>
      {r.check.summary && <div style={{ color: MUTED, fontSize: 13 }}>{r.check.summary}</div>}
    </div>
  );
}

function LoadChart({ whatif }: { whatif: WhatifResponse }) {
  const shown: World[] = ["uncontrolled", "baari"];
  const data = useMemo(() => {
    const base = whatif.policies.baari?.trace ?? whatif.policies.uncontrolled?.trace;
    if (!base) return [];
    return base.tMin.map((t, i) => {
      const row: Record<string, number> = { t };
      for (const w of shown) {
        const tr = whatif.policies[w]?.trace;
        if (tr && i < tr.loadPct.length) row[w] = tr.powerOn[i] ? tr.loadPct[i] : 0;
      }
      return row;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whatif]);
  if (!data.length) return <div style={{ color: MUTED }}>No trace in the response.</div>;
  const peak = Math.max(...data.flatMap((r) => shown.map((w) => r[w] ?? 0)));
  const yMax = Math.max(200, Math.ceil(peak / 50) * 50);
  return (
    <div data-testid="load-chart" style={{ height: 240 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 118, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="t" type="number" domain={[0, "dataMax"]} tick={{ fill: MUTED, fontSize: 11 }} stroke={GRID} unit=" min" />
          <YAxis tick={{ fill: MUTED, fontSize: 11 }} stroke={GRID} unit="%" width={48} domain={[0, yMax]} ticks={Array.from({ length: yMax / 50 + 1 }, (_, i) => i * 50)} />
          <ReferenceLine y={100} stroke={MUTED} strokeDasharray="4 4" label={{ value: "rating 100%", fill: MUTED, fontSize: 11, position: "insideBottomLeft" }} />
          <ReferenceLine y={150} stroke={BAD} strokeOpacity={0.6} strokeDasharray="4 4" label={{ value: "trips above 150%", fill: MUTED, fontSize: 11, position: "insideBottomLeft" }} />
          <Tooltip content={<ChartTip unit="%" xLabel={(x) => `${x} min after restore`} />} />
          {shown.map((w) => (
            <Line key={w} dataKey={w} name={NAME[w]} stroke={POLICY_COLOR[w]} strokeWidth={2} dot={false} isAnimationActive={false} label={<EndLabel name={NAME[w]} last={data.length - 1} />} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ---------- 3 How many homes must join? ---------- */

const ADOPTION_METRICS = [
  { key: "trips", title: "Trips per evening", digits: 2, unit: "" },
  { key: "overloadMin100", title: "Minutes above rating", digits: 0, unit: " min" },
  { key: "homesNeverHeated", title: "Homes that got no heat", digits: 1, unit: "" },
] as const;

function ByAdoption({ ev }: { ev: EvidenceData }) {
  const levels = Object.keys(ev.byAdoption)
    .map(Number)
    .sort((a, b) => a - b);
  const worlds = WORLDS.filter((w) => levels.some((l) => ev.byAdoption[String(l)].table[w]));
  return (
    <Section n={3} title="How many homes need to follow Baari?" sub="Means over the study's evenings at each adoption level (share of homes that follow their turn).">
      <Legend worlds={worlds} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12, marginTop: 8 }}>
        {ADOPTION_METRICS.map((m) => {
          const data = levels.map((l) => {
            const t = ev.byAdoption[String(l)].table;
            const row: Record<string, number | null> = { adoption: l };
            for (const w of worlds) row[w] = t[w]?.[m.key]?.mean ?? null;
            return row;
          });
          const has = data.some((r) => worlds.some((w) => r[w] !== null));
          return (
            <div key={m.key} style={card} data-testid={`adoption-${m.key}`}>
              <div style={{ color: MUTED, marginBottom: 6 }}>{m.title}</div>
              {!has ? (
                <div style={{ color: MUTED }}>Not in this study (rerun it for this metric).</div>
              ) : (
                <div style={{ height: 210 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="adoption" type="number" domain={[0, 100]} ticks={levels} tick={{ fill: MUTED, fontSize: 11 }} stroke={GRID} unit="%" />
                      <YAxis tick={{ fill: MUTED, fontSize: 11 }} stroke={GRID} width={40} />
                      <Tooltip content={<ChartTip unit={m.unit} digits={m.digits} xLabel={(x) => `${x}% follow Baari`} />} />
                      {worlds.map((w) => (
                        <Line
                          key={w}
                          dataKey={w}
                          name={NAME[w]}
                          stroke={POLICY_COLOR[w]}
                          strokeWidth={2}
                          strokeDasharray={DASHED[w] ? "5 4" : undefined}
                          strokeOpacity={DASHED[w] ? 0.75 : 1}
                          dot={{ r: 4, strokeWidth: 2, stroke: CARD }}
                          isAnimationActive={false}
                          connectNulls
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ color: MUTED, fontSize: 13, marginTop: 8 }}>
        Read the three together: a policy that trips less can still run above rating for longer, or leave homes cold. At 0% Baari
        is the same as everyone at once.
      </div>
    </Section>
  );
}

/* ---------- 4 Can I trust the model? ---------- */

function TrustSection() {
  const v = useLoad<ValidationData>(getValidation);
  return (
    <Section n={4} title="Can I trust the model?" sub="Checks run against the simulation engine on every request, each with its reference.">
      <div data-testid="validation" data-status={v.kind}>
        {v.kind === "loading" && <div style={card} role="status">Running the model checks…</div>}
        {v.kind === "error" && (
          <div style={{ ...card, color: BAD }} role="alert">
            Could not load the validation: {v.message}
          </div>
        )}
        {v.kind === "ready" && (
          <div style={card}>
            <div style={{ font: `600 24px/1.3 ${FONT.display}` }}>
              <span style={{ color: v.data.passed === v.data.total ? GOOD : COST }}>{v.data.passed === v.data.total ? "✓" : "⚠"}</span> {v.data.passed} / {v.data.total} model
              checks pass
              <span style={{ color: MUTED, fontSize: 13, fontWeight: 400 }}> · model {v.data.modelVersion}</span>
            </div>
            <div style={{ marginTop: 10 }}>
              {v.data.checks.map((c) => (
                <div key={c.id} style={{ borderTop: LINE_BORDER, padding: "8px 0", display: "flex", gap: 8 }}>
                  <span style={{ width: 16, flex: "none", color: c.pass === true ? GOOD : c.pass === false ? BAD : MUTED }}>
                    {c.pass === true ? "✓" : c.pass === false ? "✕" : "–"}
                  </span>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", flex: 1, minWidth: 0 }}>
                    <span style={{ flex: "3 1 260px" }}>{c.claim}</span>
                    <span style={{ flex: "2 1 180px", color: MUTED }}>
                      {typeof c.value === "number" ? n(c.value, 1) : String(c.value)} · expected {c.expected}
                    </span>
                    <span style={{ flex: "2 1 200px", color: MUTED, fontSize: 12 }}>{c.reference}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Section>
  );
}

/* ---------- pieces ---------- */

function Section({ n: num, title, sub, children }: { n?: number; title: string; sub: string; children: ReactNode }) {
  return (
    <section style={{ marginTop: 20 }}>
      <h2 style={{ font: `600 26px/1.2 ${FONT.display}`, letterSpacing: -0.3, margin: 0, display: "flex", gap: 10, alignItems: "baseline" }}>
        {num !== undefined && <span style={{ color: MUTED, fontSize: 14 }}>{num}</span>}
        {title}
      </h2>
      <div style={{ color: MUTED, margin: "4px 0 12px" }}>{sub}</div>
      {children}
    </section>
  );
}

function Swatch({ world }: { world: World }) {
  return <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: POLICY_COLOR[world], marginRight: 6, verticalAlign: "-1px" }} />;
}

function Legend({ worlds }: { worlds: World[] }) {
  return (
    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", color: MUTED }}>
      {worlds.map((w) => (
        <span key={w} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <svg width="22" height="10" aria-hidden>
            <line x1="1" y1="5" x2="21" y2="5" stroke={POLICY_COLOR[w]} strokeWidth="2" strokeDasharray={DASHED[w] ? "5 4" : undefined} />
          </svg>
          {NAME[w]}
        </span>
      ))}
    </div>
  );
}

/** Names a line at its last point (identity never by colour alone). */
function EndLabel(props: { x?: number; y?: number; index?: number; name: string; last: number }) {
  const { x, y, index, name, last } = props;
  if (index !== last || x === undefined || y === undefined) return null;
  return (
    <text x={x + 6} y={y} dy={4} fill={INK} fontSize={12}>
      {name}
    </text>
  );
}

interface TipProps {
  active?: boolean;
  label?: number;
  payload?: { name?: string; value?: number; color?: string; dataKey?: string }[];
  unit: string;
  digits?: number;
  xLabel: (x: number) => string;
}
function ChartTip({ active, label, payload, unit, digits = 0, xLabel }: TipProps) {
  if (!active || !payload?.length || label === undefined) return null;
  return (
    <div style={{ background: "#0B1218", border: LINE_BORDER, borderRadius: 6, padding: "6px 8px", fontSize: 12, color: INK }}>
      <div style={{ color: MUTED, marginBottom: 4 }}>{xLabel(label)}</div>
      {payload.map((p) => (
        <div key={p.dataKey} style={{ display: "flex", gap: 12, justifyContent: "space-between" }}>
          <span>
            <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: p.color, marginRight: 6 }} />
            {p.name}
          </span>
          <b>
            {typeof p.value === "number" ? p.value.toFixed(digits) : "—"}
            {unit}
          </b>
        </div>
      ))}
    </div>
  );
}

const page: CSSProperties = {
  minHeight: "100vh",
  height: "100vh",
  overflowY: "auto",
  boxSizing: "border-box",
  padding: "24px max(24px, calc((100vw - 1200px) / 2)) 64px",
  background: `radial-gradient(1200px 500px at 70% -10%, #13213B 0%, rgba(19,33,59,0) 70%), ${C.bg}`,
  color: INK,
  font: `14px/1.55 ${FONT.text}`,
};
const tabBar: CSSProperties = {
  position: "sticky",
  top: -24,
  zIndex: 2,
  display: "flex",
  gap: 4,
  overflowX: "auto",
  margin: "20px 0 0",
  padding: "10px 0",
  background: "rgba(7,12,22,0.92)",
  backdropFilter: "blur(8px)",
  borderBottom: `1px solid ${C.border}`,
};
const tabStyle = (on: boolean): CSSProperties => ({
  flex: "none",
  color: on ? INK : MUTED,
  background: on ? C.cardHi : "transparent",
  border: on ? `1px solid ${C.borderHi}` : "1px solid transparent",
  borderRadius: 8,
  padding: "6px 12px",
  textDecoration: "none",
  fontWeight: on ? 600 : 400,
  whiteSpace: "nowrap",
});
const stepBtn = (primary: boolean): CSSProperties => ({
  color: primary ? C.bg : INK,
  background: primary ? INK : "transparent",
  border: LINE_BORDER,
  borderRadius: 8,
  padding: "8px 14px",
  textDecoration: "none",
  fontWeight: 600,
});
const card: CSSProperties = {
  background: `linear-gradient(180deg, ${C.cardHi} -40%, ${CARD} 60%)`,
  border: LINE_BORDER,
  borderRadius: 14,
  padding: 18,
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.03)",
};
const navLink: CSSProperties = { color: MUTED, textDecoration: "none", paddingBottom: 2 };
const pill: CSSProperties = { color: MUTED, border: LINE_BORDER, borderRadius: 999, padding: "2px 10px", fontSize: 12 };
const th: CSSProperties = { fontWeight: 400, padding: "0 0 6px 8px", whiteSpace: "nowrap" };
const td: CSSProperties = { padding: "6px 0 6px 8px", textAlign: "right", fontVariantNumeric: "tabular-nums" };
const chip = (on: boolean): CSSProperties => ({
  font: "inherit",
  fontSize: 12,
  color: on ? C.bg : INK,
  background: on ? INK : "transparent",
  border: LINE_BORDER,
  borderRadius: 999,
  padding: "4px 10px",
  cursor: "pointer",
});
