/**
 * Model street lab (#lab): the hardware demo, in software. A judge cuts the power, restores it, and watches the
 * same street twice on one clock: today (everyone switches on at once) and with Baari. During the evening they can
 * unplug the pole unit (the plugs fall back to backing off on their own voltage) and plug it back in.
 *
 * Every number on this page comes from one POST /whatif response (sim/ via the API). Unplugging at minute t asks
 * the engine again with `poleOfflineAtMin: t`; the engine is deterministic, so the evening is identical up to t
 * and the page carries on from there. The browser only runs the playback clock.
 *
 * Charts (dataviz skill): the policy colours are fixed by CLAUDE.md and red/green fails the colour-blind check,
 * so every line is also named at its end, "fallback only" is dashed, and each street panel carries its name.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { postLab, type LabEvent, type LabPolicy, type LabRequest, type LabResponse, type LabRun } from "../data/lab";
import { POLICY_COLOR } from "./panel";
import { C, FONT } from "./theme";
import { NAV_H, SiteNav } from "./SiteNav";

const FALLBACK_COLOR = "#3E8ED0";
const COLOR: Record<LabPolicy, string> = { uncontrolled: POLICY_COLOR.uncontrolled, baari: POLICY_COLOR.baari, baari_fallback: FALLBACK_COLOR };
const NAME: Record<LabPolicy, string> = { uncontrolled: "Today: everyone at once", baari: "Baari", baari_fallback: "Baari, no pole unit at all" };
const SHORT: Record<LabPolicy, string> = { uncontrolled: "Today", baari: "Baari", baari_fallback: "Fallback only" };

const HEAT = "#FFB45C"; // a heater running: a state, not a series
const GRID = "#E3DED2";
const BAD = C.bad;
const GOOD = C.good;

type Phase = "idle" | "cut" | "running" | "done";
const STREETS = {
  model: { label: "Model street: 12 homes", homes: 12, ratedKva: 15 },
  full: { label: "Full street: 80 homes", homes: 80, ratedKva: 100 },
} as const;
type StreetKey = keyof typeof STREETS;
const SPEEDS = [2, 4, 8] as const; // simulated minutes per real second
const RECLOSE_MIN = 20; // assumption shown on the page: the lineman switches back on 20 min after a trip

export function Lab() {
  const [street, setStreet] = useState<StreetKey>("model");
  const [tempC, setTempC] = useState(-3);
  const [cutHours, setCutHours] = useState(3);
  const [adoption, setAdoption] = useState(100);
  const [p0, setP0] = useState(1);
  const [offlineAt, setOfflineAt] = useState<number | null>(null);
  const [backAt, setBackAt] = useState<number | null>(null);

  const [phase, setPhase] = useState<Phase>("idle");
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(4);
  const [data, setData] = useState<LabResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const req: LabRequest = useMemo(
    () => ({
      homes: STREETS[street].homes,
      ratedKva: STREETS[street].ratedKva,
      tempC,
      cutHours,
      adoptionPct: adoption,
      priorityHomes: p0,
      seed: 7,
      recloseAfterMin: RECLOSE_MIN,
      poleOfflineAtMin: offlineAt,
      poleBackAtMin: backAt,
    }),
    [street, tempC, cutHours, adoption, p0, offlineAt, backAt],
  );

  // Ask the engine whenever the evening changes. Before the restore this is a prefetch, so "Restore" is instant.
  useEffect(() => {
    if (phase === "idle") return;
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setLoading(true);
    setError(null);
    postLab(req, ac.signal).then(
      (d) => {
        if (ac.signal.aborted) return;
        setData(d);
        setLoading(false);
      },
      (e: unknown) => {
        if (ac.signal.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
        setPlaying(false);
      },
    );
    return () => ac.abort();
  }, [req, phase === "idle"]); // eslint-disable-line react-hooks/exhaustive-deps

  const horizon = data ? data.policies.baari.trace.loadPct.length : 120;

  // Playback clock: the only thing the browser runs.
  useEffect(() => {
    if (!playing || phase !== "running" || loading || !data) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setT((v) => {
        const next = Math.min(v + dt * speed, horizon - 1);
        if (next >= horizon - 1) {
          setPlaying(false);
          setPhase("done");
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, phase, loading, data, speed, horizon]);

  const resetEvening = useCallback(() => {
    abort.current?.abort();
    setPhase("idle");
    setPlaying(false);
    setT(0);
    setData(null);
    setOfflineAt(null);
    setBackAt(null);
    setError(null);
  }, []);
  // Changing the street or the weather starts a new evening.
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    resetEvening();
    set(v);
  };

  const minute = Math.floor(t);
  const poleSilent = offlineAt !== null && minute >= offlineAt && (backAt === null || minute < backAt);
  const unplug = () => {
    setBackAt(null);
    setOfflineAt(Math.max(1, minute));
  };
  const plugBack = () => setBackAt(Math.max((offlineAt ?? 0) + 1, minute));

  return (
    <div style={scroller}>
    <SiteNav active="lab" />
    <div style={page}>
      <h1 style={{ margin: 0, font: `700 30px/1.15 ${FONT.display}`, color: C.ink, letterSpacing: -0.3 }}>Try it yourself</h1>
      <p style={{ ...muted, margin: "6px 0 18px", maxWidth: 760, fontSize: 14 }}>
        One street, two evenings side by side. Cut the power, bring it back, and see what happens with and without Baari. Halfway
        through, unplug Baari's pole unit and watch the homes carry on alone.
      </p>

      <div className="stack-sm" style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: 14, alignItems: "start" }}>
        <Controls
          street={street}
          setStreet={change(setStreet)}
          tempC={tempC}
          setTempC={change(setTempC)}
          cutHours={cutHours}
          setCutHours={change(setCutHours)}
          adoption={adoption}
          setAdoption={change(setAdoption)}
          p0={p0}
          setP0={change(setP0)}
          maxP0={Math.min(4, STREETS[street].homes)}
          phase={phase}
          playing={playing}
          loading={loading}
          speed={speed}
          setSpeed={setSpeed}
          onCut={() => {
            setT(0);
            setPhase("cut");
          }}
          onRestore={() => {
            setT(0);
            setPhase("running");
            setPlaying(true);
          }}
          onPlayPause={() => setPlaying((p) => !p)}
          onReset={resetEvening}
          poleSilent={poleSilent}
          offlineAt={offlineAt}
          onUnplug={unplug}
          onPlugBack={plugBack}
        />

        <main style={{ display: "grid", gap: 14, minWidth: 0 }}>
          {error && (
            <div role="alert" style={{ ...card, borderColor: BAD, color: BAD }}>
              Could not run the evening: {error}
            </div>
          )}
          <Clock phase={phase} t={t} horizon={horizon} cutHours={cutHours} loading={loading} data={data} offlineAt={offlineAt} backAt={backAt} />
          <div className="stack-sm" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            {(["uncontrolled", "baari"] as const).map((p) => (
              <StreetPanel key={p} policy={p} run={data?.policies[p] ?? null} phase={phase} minute={minute} poleSilent={p === "baari" && poleSilent} homes={STREETS[street].homes} />
            ))}
          </div>
          <LoadChart data={data} t={t} phase={phase} offlineAt={offlineAt} backAt={backAt} />
          <div className="stack-sm" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.1fr) minmax(0, 1fr)", gap: 14 }}>
            <Results data={data} phase={phase} />
            <EventLog data={data} minute={minute} phase={phase} />
          </div>
          <Assumptions />
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <a href="#story" style={navBtn(false)}>← Watch the story</a>
            <a href="#dashboard" style={navBtn(true)}>Next: does it work on every kind of evening? →</a>
          </div>
        </main>
      </div>
    </div>
    </div>
  );
}

// ---------------------------------------------------------------- controls

function Controls(props: {
  street: StreetKey;
  setStreet: (s: StreetKey) => void;
  tempC: number;
  setTempC: (v: number) => void;
  cutHours: number;
  setCutHours: (v: number) => void;
  adoption: number;
  setAdoption: (v: number) => void;
  p0: number;
  setP0: (v: number) => void;
  maxP0: number;
  phase: Phase;
  playing: boolean;
  loading: boolean;
  speed: (typeof SPEEDS)[number];
  setSpeed: (v: (typeof SPEEDS)[number]) => void;
  onCut: () => void;
  onRestore: () => void;
  onPlayPause: () => void;
  onReset: () => void;
  poleSilent: boolean;
  offlineAt: number | null;
  onUnplug: () => void;
  onPlugBack: () => void;
}) {
  const p = props;
  const running = p.phase === "running" || p.phase === "done";
  return (
    <aside style={{ ...card, display: "grid", gap: 14, position: "sticky", top: NAV_H + 14 }}>
      <Field label="Street">
        <Seg options={(Object.keys(STREETS) as StreetKey[]).map((k) => ({ v: k, label: STREETS[k].homes + " homes" }))} value={p.street} onChange={p.setStreet} />
        <div style={{ ...muted, fontSize: 12, marginTop: 4 }}>
          {STREETS[p.street].homes} homes on a {STREETS[p.street].ratedKva} kVA transformer
        </div>
      </Field>
      <Slider label="Outside air" unit="°C" min={-15} max={5} step={1} value={p.tempC} onChange={p.setTempC} />
      <Slider label="Power cut" unit="h" min={1} max={8} step={0.5} value={p.cutHours} onChange={p.setCutHours} />
      <Field label="Homes with a Baari plug">
        <Seg options={[30, 60, 100].map((v) => ({ v, label: `${v}%` }))} value={p.adoption} onChange={p.setAdoption} />
      </Field>
      <Field label="Oxygen concentrators (registered P0)">
        <Seg options={Array.from({ length: p.maxP0 + 1 }, (_, v) => ({ v, label: String(v) }))} value={p.p0} onChange={p.setP0} />
      </Field>

      <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 14, display: "grid", gap: 8 }}>
        {p.phase === "idle" && (
          <button data-testid="lab-cut" style={bigBtn(BAD)} onClick={p.onCut}>
            Cut the power
          </button>
        )}
        {p.phase === "cut" && (
          <button data-testid="lab-restore" style={bigBtn(GOOD)} onClick={p.onRestore} disabled={p.loading}>
            {p.loading ? "Simulating the evening…" : "Restore the power"}
          </button>
        )}
        {running && (
          <>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={{ ...smallBtn, flex: 1 }} onClick={p.onPlayPause} disabled={p.phase === "done"}>
                {p.playing ? "Pause" : "Play"}
              </button>
              <button style={{ ...smallBtn, flex: 1 }} onClick={p.onReset}>
                New evening
              </button>
            </div>
            <Field label="Speed">
              <Seg options={SPEEDS.map((v) => ({ v, label: `${v} min/s` }))} value={p.speed} onChange={p.setSpeed} />
            </Field>
          </>
        )}
      </div>

      <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 14 }}>
        <div style={{ fontWeight: 600, color: C.ink, marginBottom: 4 }}>Pole unit (Baari street)</div>
        <div style={{ ...muted, fontSize: 12, marginBottom: 8 }}>
          It meters the transformer and hands out turns. Unplug it and every plug falls back to its own voltage.
        </div>
        {p.poleSilent ? (
          <button data-testid="lab-plug" style={{ ...smallBtn, width: "100%", borderColor: GOOD }} onClick={p.onPlugBack} disabled={!running || p.loading}>
            Plug the pole unit back in
          </button>
        ) : (
          <button data-testid="lab-unplug" style={{ ...smallBtn, width: "100%", borderColor: FALLBACK_COLOR }} onClick={p.onUnplug} disabled={p.phase !== "running" || p.loading}>
            Unplug the pole unit now
          </button>
        )}
        <div style={{ ...muted, fontSize: 12, marginTop: 6 }}>
          {p.poleSilent ? `Silent since minute ${p.offlineAt}: plugs back off on their own voltage.` : running ? "Online: heartbeat every round." : "Available once power is back."}
        </div>
      </div>
    </aside>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>{label}</div>
      {children}
    </div>
  );
}

function Slider(p: { label: string; unit: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
  return (
    <label style={{ display: "block" }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.muted, marginBottom: 2 }}>
        <span>{p.label}</span>
        <b style={{ color: C.ink, fontVariantNumeric: "tabular-nums" }}>
          {p.value} {p.unit}
        </b>
      </div>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} style={{ width: "100%", accentColor: C.accent }} />
    </label>
  );
}

function Seg<T extends string | number>({ options, value, onChange }: { options: { v: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div style={{ display: "flex", gap: 2, padding: 2, background: "rgba(27,36,51,0.05)", border: `1px solid ${C.border}`, borderRadius: 10 }}>
      {options.map((o) => (
        <button
          key={String(o.v)}
          onClick={() => onChange(o.v)}
          aria-pressed={o.v === value}
          style={{
            flex: 1,
            font: "inherit",
            fontSize: 12,
            padding: "4px 6px",
            borderRadius: 8,
            border: "none",
            cursor: "pointer",
            color: o.v === value ? C.bg : C.ink,
            background: o.v === value ? C.ink : "transparent",
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- the clock and caption

function Clock(p: { phase: Phase; t: number; horizon: number; cutHours: number; loading: boolean; data: LabResponse | null; offlineAt: number | null; backAt: number | null }) {
  let head: string;
  let sub: string;
  if (p.phase === "idle") {
    head = "A normal winter evening";
    sub = "Heaters cycle on and off. Press “Cut the power”.";
  } else if (p.phase === "cut") {
    head = `Power cut: ${p.cutHours} h`;
    sub = p.loading ? "Every home is cooling. The engine is simulating what happens when power returns…" : "Every home is cooling, so every heater will want to start at once. Press “Restore the power”.";
  } else {
    head = `Power back · minute ${Math.floor(p.t)} of ${p.horizon}`;
    sub = p.data ? caption(p.data, Math.floor(p.t)) : "";
  }
  const frac = p.phase === "running" || p.phase === "done" ? p.t / Math.max(1, p.horizon - 1) : 0;
  return (
    <div style={{ ...card, padding: "12px 16px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <b data-testid="lab-clock" style={{ font: `700 18px/1.3 ${FONT.display}`, color: C.ink }}>
          {head}
        </b>
        <span style={{ ...muted, fontSize: 13 }}>{sub}</span>
      </div>
      <div style={{ position: "relative", height: 6, background: GRID, borderRadius: 3, marginTop: 10, overflow: "hidden" }}>
        {p.offlineAt !== null && (
          <div
            title="pole unit silent"
            style={{
              position: "absolute",
              left: `${(p.offlineAt / Math.max(1, p.horizon - 1)) * 100}%`,
              width: `${(((p.backAt ?? p.horizon - 1) - p.offlineAt) / Math.max(1, p.horizon - 1)) * 100}%`,
              top: 0,
              bottom: 0,
              background: "rgba(62,142,208,0.35)",
            }}
          />
        )}
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${frac * 100}%`, background: C.ink, opacity: 0.7 }} />
      </div>
    </div>
  );
}

/** One line built from the response at this minute: trips, the pole unit, what Baari just did. */
function caption(d: LabResponse, m: number): string {
  const today = d.policies.uncontrolled;
  const baari = d.policies.baari;
  const parts: string[] = [];
  const lastTrip = [...today.events].reverse().find((e) => e.type === "trip" && e.tMin <= m + 1);
  if (today.trace.powerOn[m] === false && lastTrip) parts.push(`Today tripped at minute ${lastTrip.tMin.toFixed(1)} (${lastTrip.reason}); the street is dark.`);
  else if (lastTrip) parts.push("Today: switched back on after a trip; every heater starts again.");
  else parts.push(`Today: load ${today.trace.loadPct[m]?.toFixed(0)}% of rating.`);
  const silent = [...baari.events].reverse().find((e) => (e.type === "heartbeat_lost" || e.type === "heartbeat_back") && e.tMin <= m);
  if (silent?.type === "heartbeat_lost") parts.push("Baari: pole unit silent, plugs back off on their own voltage.");
  parts.push(`Baari: load ${baari.trace.loadPct[m]?.toFixed(0)}%, ${baari.trace.heatersOn[m] ?? "?"} heaters on.`);
  return parts.join(" ");
}

// ---------------------------------------------------------------- one street

function StreetPanel(p: { policy: "uncontrolled" | "baari"; run: LabRun | null; phase: Phase; minute: number; poleSilent: boolean; homes: number }) {
  const { run, phase, minute } = p;
  const hf = run?.homeFrames;
  const m = Math.min(minute, (hf?.state.length ?? 1) - 1);
  const live = phase === "running" || phase === "done";
  const n = hf?.ids.length ?? p.homes;
  const states: string = live && hf ? hf.state[m] : phase === "cut" ? "d".repeat(n) : idleStates(n);
  const queue = live && hf?.queue ? hf.queue[m] ?? [] : [];
  const place = new Map(queue.map((idx, i) => [idx, i + 1]));
  const p0 = new Set(hf?.p0 ?? []);
  const load = live && run ? run.trace.loadPct[m] : null;
  const dark = live && run ? run.trace.powerOn[m] === false : phase === "cut";
  const counts = { h: 0, w: 0 };
  for (const ch of states.toLowerCase()) if (ch === "h" || ch === "w") counts[ch]++;

  const cols = n <= 12 ? 6 : 16;
  const cell = n <= 12 ? 58 : 24;
  const rows = Math.ceil(n / cols);
  const W = cols * cell;
  const H = rows * (cell + (n <= 12 ? 18 : 6));
  return (
    <section data-testid={`lab-street-${p.policy}`} style={{ ...card, borderTop: `3px solid ${COLOR[p.policy]}` }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <b style={{ color: C.ink, fontSize: 15 }}>{NAME[p.policy]}</b>
        {p.poleSilent && <span style={{ ...tag, color: FALLBACK_COLOR, borderColor: FALLBACK_COLOR }}>pole unit unplugged</span>}
        <span style={{ flex: 1 }} />
        {dark ? <b style={{ color: BAD, fontSize: 13 }}>{phase === "cut" ? "Power cut" : "Tripped · street dark"}</b> : live ? <span style={{ ...muted, fontSize: 13 }}>{counts.h} heating · {counts.w} waiting</span> : null}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block", margin: "10px 0", maxHeight: 220, background: C.night, borderRadius: 8 }} role="img" aria-label={`${NAME[p.policy]}: houses`}>
        {Array.from({ length: n }, (_, i) => {
          const ch = states[i] ?? "o";
          const x = (i % cols) * cell;
          const y = Math.floor(i / cols) * (cell + (n <= 12 ? 18 : 6)) + (n <= 12 ? 14 : 0);
          return <House key={i} x={x} y={y} size={cell} state={ch.toLowerCase()} p0={p0.has(i)} p0On={ch !== ch.toLowerCase()} place={place.get(i)} big={n <= 12} noPlug={!!hf && !hf.controlled[i] && p.policy === "baari"} />;
        })}
      </svg>
      <Gauge load={load} color={COLOR[p.policy]} dark={dark} />
    </section>
  );
}

/** Before the cut: a normal evening, about half the heaters cycling (decoration, labelled as such by the caption). */
function idleStates(n: number): string {
  return Array.from({ length: n }, (_, i) => ((i * 7) % 5 < 2 ? "h" : "o")).join("");
}

function House(p: { x: number; y: number; size: number; state: string; p0: boolean; p0On: boolean; place?: number; big: boolean; noPlug: boolean }) {
  const s = p.size;
  const pad = s * 0.14;
  const w = s - pad * 2;
  const bodyTop = p.y + s * 0.38;
  const bodyH = s * 0.5;
  const win = p.state === "h" ? HEAT : p.state === "w" ? "#2A2E35" : p.state === "o" ? "#4A5059" : "#111316";
  const wall = p.state === "d" ? "#1A1D22" : "#2A2E35";
  return (
    <g>
      <polygon points={`${p.x + pad - 2},${bodyTop} ${p.x + s / 2},${p.y + s * 0.12} ${p.x + s - pad + 2},${bodyTop}`} fill={p.state === "d" ? "#1E2126" : "#3A3F47"} />
      <rect x={p.x + pad} y={bodyTop} width={w} height={bodyH} rx={2} fill={wall} stroke={p.noPlug ? "#9BA1AA" : "none"} strokeDasharray={p.noPlug ? "2 2" : undefined} />
      <rect x={p.x + s / 2 - w * 0.22} y={bodyTop + bodyH * 0.22} width={w * 0.44} height={bodyH * 0.45} rx={1.5} fill={win} stroke={p.state === "w" ? "#9CC2FF" : "none"} strokeWidth={p.state === "w" ? 1.2 : 0}>
        {p.state === "h" && <title>heater on</title>}
      </rect>
      {p.state === "h" && <rect x={p.x + s / 2 - w * 0.22} y={bodyTop + bodyH * 0.22} width={w * 0.44} height={bodyH * 0.45} fill={HEAT} opacity={0.35} filter="blur(3px)" />}
      {p.p0 && (
        <g>
          <circle cx={p.x + s - pad} cy={bodyTop + 2} r={p.big ? 8 : 4.5} fill={p.p0On ? GOOD : BAD} stroke={C.night} strokeWidth={1.5} />
          {p.big && (
            <text x={p.x + s - pad} y={bodyTop + 5} textAnchor="middle" fontSize={8} fontWeight={700} fill="#FFFFFF">
              O₂
            </text>
          )}
          <title>{p.p0On ? "oxygen concentrator powered" : "oxygen concentrator without power"}</title>
        </g>
      )}
      {p.place !== undefined && p.big && (
        <text x={p.x + s / 2} y={p.y + 8} textAnchor="middle" fontSize={10} fill="#9CC2FF" fontWeight={600}>
          #{p.place}
        </text>
      )}
    </g>
  );
}

function Gauge({ load, color, dark }: { load: number | null; color: string; dark: boolean }) {
  const max = 200;
  const pct = load === null ? 0 : Math.min(load, max) / max;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.muted, marginBottom: 4 }}>
        <span>Transformer load</span>
        <b style={{ color: load !== null && load > 100 ? BAD : C.ink, fontVariantNumeric: "tabular-nums" }}>{load === null ? "—" : dark ? "0% (off)" : `${load.toFixed(0)}% of rating`}</b>
      </div>
      <div style={{ position: "relative", height: 12, background: GRID, borderRadius: 6 }}>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${pct * 100}%`, background: color, borderRadius: 6, transition: "width 120ms linear" }} />
        <Tick at={100 / max} label="rating" />
        <Tick at={150 / max} label="trip" />
      </div>
    </div>
  );
}

function Tick({ at, label }: { at: number; label: string }) {
  return (
    <>
      <div style={{ position: "absolute", left: `${at * 100}%`, top: -3, bottom: -3, width: 2, background: C.ink, opacity: 0.8 }} />
      <div style={{ position: "absolute", left: `${at * 100}%`, top: 14, transform: "translateX(-50%)", fontSize: 10, color: C.muted }}>{label}</div>
    </>
  );
}

// ---------------------------------------------------------------- load over time

function LoadChart({ data, t, phase, offlineAt, backAt }: { data: LabResponse | null; t: number; phase: Phase; offlineAt: number | null; backAt: number | null }) {
  const rows = useMemo(() => {
    if (!data) return [];
    const u = data.policies.uncontrolled.trace;
    const b = data.policies.baari.trace;
    const f = data.policies.baari_fallback.trace;
    return u.loadPct.map((_, i) => ({
      t: i,
      uncontrolled: u.powerOn[i] === false ? 0 : u.loadPct[i],
      baari: b.loadPct[i],
      baari_fallback: f.loadPct[i],
    }));
  }, [data]);
  const live = phase === "running" || phase === "done";
  const shown = live ? rows.slice(0, Math.floor(t) + 1) : [];
  const horizon = rows.length || 120;
  return (
    <section style={card} aria-label="Transformer load over the evening">
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <b style={{ color: C.ink }}>Transformer load, % of rating</b>
        <span style={{ ...muted, fontSize: 12 }}>
          Dashed blue: Baari with no pole unit at all, on the same evening, for comparison. The trip rule is 150% for 2 minutes.
        </span>
      </div>
      <div style={{ height: 220, marginTop: 6 }}>
        <ResponsiveContainer>
          <LineChart data={shown} margin={{ top: 8, right: 96, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="t" type="number" domain={[0, horizon - 1]} tick={{ fill: C.muted, fontSize: 11 }} stroke={GRID} tickFormatter={(v: number) => `${v} min`} />
            <YAxis domain={[0, 200]} ticks={[0, 50, 100, 150, 200]} tick={{ fill: C.muted, fontSize: 11 }} stroke={GRID} width={36} />
            {offlineAt !== null && <ReferenceArea x1={offlineAt} x2={backAt ?? horizon - 1} fill={FALLBACK_COLOR} fillOpacity={0.1} label={{ value: "pole unit silent", fill: C.muted, fontSize: 11, position: "insideTop" }} />}
            <ReferenceLine y={100} stroke={C.ink} strokeOpacity={0.5} strokeDasharray="4 3" label={{ value: "rating", fill: C.muted, fontSize: 11, position: "right" }} />
            <ReferenceLine y={150} stroke={BAD} strokeOpacity={0.6} strokeDasharray="4 3" label={{ value: "trip rule", fill: C.muted, fontSize: 11, position: "right" }} />
            <Tooltip
              contentStyle={{ background: C.cardHi, border: `1px solid ${C.borderHi}`, borderRadius: 8, fontSize: 12 }}
              labelStyle={{ color: C.ink }}
              labelFormatter={(v) => `minute ${v}`}
              formatter={(v, name) => [`${Number(v).toFixed(0)}%`, SHORT[name as LabPolicy] ?? String(name)]}
            />
            {(["baari_fallback", "uncontrolled", "baari"] as const).map((p) => (
              <Line
                key={p}
                dataKey={p}
                stroke={COLOR[p]}
                strokeWidth={2}
                strokeDasharray={p === "baari_fallback" ? "5 4" : undefined}
                dot={false}
                isAnimationActive={false}
              />
            ))}
            {endLabels(shown).map((l) => (
              <ReferenceDot key={l.p} x={l.t} y={l.y} r={0} ifOverflow="visible" label={{ value: SHORT[l.p], fill: C.ink, fontSize: 11, position: "right" }} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {!live && <div style={{ ...muted, fontSize: 12 }}>The chart fills in once the power is back.</div>}
    </section>
  );
}

/** Names at the end of each line, pushed apart (in % of rating, about 1 px each) so they never overlap. */
function endLabels(rows: { t: number; uncontrolled: number; baari: number; baari_fallback: number }[]) {
  const last = rows[rows.length - 1];
  if (!last) return [];
  const GAP = 16;
  const items = (["uncontrolled", "baari", "baari_fallback"] as const).map((p) => ({ p, t: last.t, y: last[p] })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < items.length; i++) items[i].y = Math.max(items[i].y, items[i - 1].y + GAP);
  return items;
}

// ---------------------------------------------------------------- results

const ROWS: { key: keyof LabRun["metrics"]; label: string; fmt: (v: number | null) => string; better: "low" | "high" | null }[] = [
  { key: "trips", label: "Trips", fmt: (v) => String(v ?? 0), better: "low" },
  { key: "firstTripMin", label: "First trip", fmt: (v) => (v === null ? "none" : `min ${v.toFixed(1)}`), better: null },
  { key: "peakPct", label: "Peak load", fmt: (v) => `${v?.toFixed(0)}%`, better: "low" },
  { key: "overloadMin100", label: "Minutes above rating", fmt: (v) => `${v?.toFixed(0)}`, better: "low" },
  { key: "p0DarkMin", label: "O₂ concentrator without power", fmt: (v) => (v === null ? "no P0 homes" : `${v.toFixed(0)} min`), better: "low" },
  { key: "maxWaitMin", label: "Longest wait for first heat", fmt: (v) => `${v?.toFixed(0)} min`, better: "low" },
  { key: "meanWaitMin", label: "Mean minutes cold without heat", fmt: (v) => `${v?.toFixed(0)}`, better: "low" },
  { key: "jainWait", label: "Fairness of waits (Jain, 1 = equal)", fmt: (v) => `${v?.toFixed(2)}`, better: null },
  { key: "heatDeliveredKwh", label: "Heat delivered", fmt: (v) => `${v?.toFixed(0)} kWh`, better: "high" },
];

function Results({ data, phase }: { data: LabResponse | null; phase: Phase }) {
  const done = phase === "done";
  return (
    <section style={card}>
      <b style={{ color: C.ink }}>Results for this evening</b>
      <div style={{ ...muted, fontSize: 12, marginBottom: 8 }}>
        {data ? `Whole ${data.policies.baari.trace.loadPct.length}-minute evening, from the engine in ${data.elapsedMs.toFixed(0)} ms. ${done ? "" : "Shown in full now; the streets catch up as they play."}` : "Appears once the engine has run the evening."}
      </div>
      {data && (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, fontVariantNumeric: "tabular-nums" }} data-testid="lab-results">
          <thead>
            <tr>
              <th style={th} />
              {(["uncontrolled", "baari", "baari_fallback"] as const).map((p) => (
                <th key={p} style={{ ...th, textAlign: "right" }}>
                  <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: COLOR[p], marginRight: 5 }} />
                  {SHORT[p]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.key}>
                <td style={td}>{r.label}</td>
                {(["uncontrolled", "baari", "baari_fallback"] as const).map((p) => (
                  <td key={p} style={{ ...td, textAlign: "right", color: C.ink }}>
                    {r.fmt(data.policies[p].metrics[r.key] as number | null)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && (
        <div style={{ ...muted, fontSize: 11.5, marginTop: 8 }}>
          Fairness reads with the mean: everyone waiting the whole evening in the dark is also “equal”.
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- event log

const EVENT_LABEL: Record<string, string> = {
  power_restored: "power on",
  trip: "TRIP",
  grant: "grant",
  revoke: "revoke",
  served: "release",
  heartbeat_lost: "heartbeat lost",
  heartbeat_back: "heartbeat back",
  try_on: "try on",
  backoff: "back off",
};

function EventLog({ data, minute, phase }: { data: LabResponse | null; minute: number; phase: Phase }) {
  const live = phase === "running" || phase === "done";
  const rows = useMemo(() => {
    if (!data || !live) return [];
    const tag = (p: LabPolicy) => (e: LabEvent) => ({ ...e, policy: p });
    const today = data.policies.uncontrolled.events.filter((e) => e.type === "trip" || e.type === "power_restored").map(tag("uncontrolled"));
    const baari = data.policies.baari.events.map(tag("baari"));
    return [...today, ...baari].filter((e) => e.tMin <= minute + 0.999).sort((a, b) => b.tMin - a.tMin || (a.policy === "uncontrolled" ? -1 : 1));
  }, [data, minute, live]);
  return (
    <section style={card}>
      <b style={{ color: C.ink }}>Event log</b>
      <div style={{ ...muted, fontSize: 12, marginBottom: 8 }}>The engine's own events: the pole unit's grants and releases, the plugs' back-offs, and every trip.</div>
      <div data-testid="lab-events" style={{ maxHeight: 300, overflowY: "auto", font: `12px/1.6 ${FONT.mono}` }}>
        {rows.length === 0 && <div style={muted}>{live ? "Nothing yet." : "Events appear once the power is back."}</div>}
        {rows.slice(0, 200).map((e, i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "46px 62px 110px 1fr", gap: 6, borderBottom: `1px solid ${GRID}` }}>
            <span style={{ color: C.faint }}>{e.tMin.toFixed(1)}</span>
            <span style={{ color: COLOR[e.policy] }}>{SHORT[e.policy]}</span>
            <span style={{ color: e.type === "trip" ? BAD : e.type.startsWith("heartbeat") ? FALLBACK_COLOR : C.ink }}>
              {EVENT_LABEL[e.type] ?? e.type}
              {e.homeId ? ` ${e.homeId}` : ""}
            </span>
            <span style={{ color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={e.reason}>
              {e.reason ?? ""}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- assumptions

function Assumptions() {
  return (
    <details style={{ ...card, fontSize: 12.5 }}>
      <summary style={{ color: C.ink, fontWeight: 600, cursor: "pointer" }}>What is simulated here, and what is assumed</summary>
      <ul style={{ margin: "6px 0 0", paddingLeft: 18, color: C.muted, display: "grid", gap: 3 }}>
        <li>Lamps and fans on a 12 V street become homes with a room heat model and 1 to 2 kW heaters (assumed mix).</li>
        <li>The power resistor that made the hardware street's voltage sag becomes a street cable that drops 6% at the far end at rated load (assumed, modelled).</li>
        <li>The MOSFET cutoff becomes the trip rule: over 150% for 2 minutes, or a 140 °C hot-spot (IEC 60076-7 thermal model). The lineman switches back on after {RECLOSE_MIN} minutes (assumed).</li>
        <li>The pole unit's meter and turn rules are the Baari scheduler; unplugging it stops its heartbeat, and each plug then backs off when its own voltage drops 3% below its normal (AIMD, after nPlug).</li>
        <li>The fan standing in for an oxygen concentrator is a registered 0.3 kW device that Baari never delays.</li>
        <li>Everything here is simulated, seed 7. Mesh radio loss and message signing are not modelled.</li>
      </ul>
      <a href="#about" style={{ color: C.link, display: "inline-block", marginTop: 6 }}>How the whole system is built →</a>
    </details>
  );
}

// ---------------------------------------------------------------- styles

const scroller: CSSProperties = { height: "100%", overflowY: "auto", background: C.bg };
const page: CSSProperties = { color: C.body, font: `13px/1.5 ${FONT.text}`, padding: "28px 24px 48px", boxSizing: "border-box", maxWidth: 1440, margin: "0 auto" };
const navBtn = (primary: boolean): CSSProperties => ({ color: primary ? "#FFFFFF" : C.ink, background: primary ? C.accent : "transparent", border: `1px solid ${C.borderHi}`, borderRadius: 9, padding: "8px 14px", textDecoration: "none", fontWeight: 600, fontSize: 13 });
const card: CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: "12px 14px" };
const muted: CSSProperties = { color: C.muted };
const tag: CSSProperties = { fontSize: 11, color: C.muted, border: `1px solid ${C.border}`, borderRadius: 999, padding: "1px 8px" };
const th: CSSProperties = { textAlign: "left", fontWeight: 500, color: C.muted, padding: "4px 6px", borderBottom: `1px solid ${C.border}` };
const td: CSSProperties = { padding: "4px 6px", borderBottom: `1px solid ${GRID}`, color: C.muted };
const smallBtn: CSSProperties = { font: "inherit", fontSize: 13, color: C.ink, background: "transparent", border: `1px solid ${C.borderHi}`, borderRadius: 9, padding: "6px 10px", cursor: "pointer" };
const bigBtn = (color: string): CSSProperties => ({ font: `600 15px/1.2 ${FONT.text}`, color: "#FFFFFF", background: color, border: "none", borderRadius: 10, padding: "12px 14px", cursor: "pointer", width: "100%" });
