/**
 * The guided story (default view): five short steps that answer "how would Baari work?" and
 * "does it fix the problem?" on one street. Every number is read from the recording the street
 * plays (frames and events from the sim) or from GET /evidence: nothing is typed in.
 *
 *   1 a normal evening   2 the cut   3 power returns, everyone at once (trip)
 *   4 power returns with Baari (turns)   5 the result, and the study's headline + caveat
 *
 * Each step sets the world, jumps to its start and plays to its end, then moves on by itself
 * after a short hold. Back / Next skip; "Explore" leaves the story for the free view.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getEvidence, type Evidence } from "../data/api";
import { useTelemetry, type Speed } from "../data/store";
import type { StreetFrame } from "../data/adapt";
import type { World } from "../data/telemetry";
import { WINDOW_HEX } from "../street/Live";
import { btn, muted, panel, swatch } from "./panel";
import { C, FONT } from "./theme";
import { useUi } from "./uiStore";
import { NAV_H } from "./SiteNav";

const HOLD_S = 3.5;
/** Meter scale: a little past the trip rule so the trip zone is visible. */
const METER_MAX = 170;
/** The Baari step plays this many sim minutes: one full 20-min turn and the start of the next. */
const BAARI_UNTIL = 30;

interface Facts {
  homes: number;
  ratedKva: number;
  tripMin: number | null;
  /** Trips in the whole recorded evening (everyone at once), and the reclose time the recording assumed. */
  todayTrips: number;
  recloseMin: number | null;
  todayPeak: number;
  baariPeak: number;
  baariTrips: number;
  duration: number;
  evidence: Evidence | null;
}

interface Step {
  title: string;
  world: World;
  from: number;
  to: (f: Facts) => number;
  speed: Speed;
  body: (f: Facts, t: number) => ReactNode;
}

const fmt = (x: number, d = 0) => x.toFixed(d);

const STEPS: Step[] = [
  {
    title: "A winter evening in Kashmir",
    world: "uncontrolled",
    from: -1.9,
    to: () => -1.5,
    speed: 10,
    body: (f) => (
      <>
        {f.homes} homes share one small pole transformer, rated {fmt(f.ratedKva)} kVA. The meter shows how hard it is
        working.
      </>
    ),
  },
  {
    title: "The power is cut",
    world: "uncontrolled",
    from: -1,
    to: () => -0.02,
    speed: 10,
    body: () => <>The supply goes off for hours (shortened here). Every home cools down.</>,
  },
  {
    title: "Power returns: what happens today",
    world: "uncontrolled",
    from: 0,
    to: (f) => (f.tripMin !== null ? f.tripMin + 1.5 : 10),
    speed: 10,
    body: (f, t) =>
      f.tripMin !== null && t >= f.tripMin ? (
        <>
          The load hits {fmt(f.todayPeak)}% of the rating and the transformer <b style={{ color: C.bad }}>trips</b>{" "}
          {fmt(f.tripMin, 1)} min after power returned. The whole street is dark and cold again.
          {f.recloseMin !== null && f.todayTrips > 1 && (
            <>
              {" "}
              Each time the lineman recloses it (after {fmt(f.recloseMin)} min in this simulation), every heater comes back at once and
              it trips again: <b>{f.todayTrips} trips</b> in {fmt(f.duration)} minutes.
            </>
          )}
        </>
      ) : (
        <>Every heater switches on at the same moment. Watch the meter.</>
      ),
  },
  {
    title: "Power returns: with Baari",
    world: "baari",
    from: 0,
    to: (f) => Math.min(f.duration, BAARI_UNTIL),
    speed: 60,
    body: (f) => (
      <>
        Same street, same cold. Homes switch on <b style={{ color: C.good }}>in turns, coldest first</b>. Blue windows are
        waiting. Highest load: {fmt(f.baariPeak)}%.
      </>
    ),
  },
  {
    title: "Does it work?",
    world: "baari",
    from: BAARI_UNTIL,
    to: (f) => Math.min(f.duration, BAARI_UNTIL),
    speed: 1,
    body: (f) => (
      <>
        <div>
          On this street: everyone at once{" "}
          {f.tripMin !== null ? (
            <>
              <b style={{ color: C.bad }}>
                tripped after {fmt(f.tripMin, 1)} min{f.todayTrips > 1 ? ` (${f.todayTrips} times in ${fmt(f.duration)} min)` : ""}
              </b>
            </>
          ) : (
            "did not trip"
          )}
          ; Baari{" "}
          <b style={{ color: C.good }}>
            {f.baariTrips === 0 ? "did not trip" : `tripped ${f.baariTrips} time${f.baariTrips > 1 ? "s" : ""}`}
          </b>
          .
        </div>
        {f.evidence?.headline && (() => {
          const h = f.evidence.headline;
          return (
            <>
              <div style={{ marginTop: 6 }}>
                Across {h.evenings} simulated evenings ({h.adoptionPct}% of homes on Baari), trips fell from{" "}
                {fmt(h.tripRatePct.uncontrolled ?? 0, 1)}% to {fmt(h.tripRatePct.baari ?? 0, 1)}%.
              </div>
              <div style={{ ...muted, marginTop: 4 }}>
                The cost: the transformer runs above its rating for longer, and some waiting homes get no heat. See Evidence.
              </div>
            </>
          );
        })()}
      </>
    ),
  },
];

function peak(frames: StreetFrame[] | undefined, until: number): number {
  return (frames ?? []).filter((f) => f.t <= until).reduce((m, f) => Math.max(m, f.loadPct), 0);
}

export function Story() {
  const recording = useTelemetry((s) => s.recording);
  const t = useTelemetry((s) => s.t);
  const playing = useTelemetry((s) => s.playing);
  const world = useUi((s) => s.world);
  const frame = useTelemetry((s) => s.frames[world] ?? null);
  const [step, setStep] = useState(0);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const holdRef = useRef<number | null>(null);
  const intro = useUi((s) => s.intro);

  useEffect(() => {
    getEvidence().then(setEvidence, () => setEvidence(null));
  }, []);

  // Start only once the street has drawn its first frames (slow devices would miss step 1).
  const [drawn, setDrawn] = useState(document.body.dataset.streetReady === "true");
  useEffect(() => {
    if (drawn) return;
    const id = window.setInterval(() => document.body.dataset.streetReady === "true" && setDrawn(true), 100);
    return () => window.clearInterval(id);
  }, [drawn]);

  const facts = useMemo<Facts | null>(() => {
    if (!recording || !drawn || intro) return null;
    const first = recording.frames.baari?.[0] ?? recording.frames.uncontrolled?.[0];
    if (!first) return null;
    const trip = recording.events.uncontrolled?.find((e) => e.type === "trip") ?? null;
    const tripMin = trip ? trip.simMin : null;
    return {
      homes: first.homes.length,
      ratedKva: first.ratedKva,
      tripMin,
      todayTrips: (recording.events.uncontrolled ?? []).filter((e) => e.type === "trip").length,
      recloseMin: typeof recording.scenario.recloseAfterMin === "number" ? recording.scenario.recloseAfterMin : null,
      todayPeak: peak(recording.frames.uncontrolled, tripMin ?? recording.durationMin),
      baariPeak: peak(recording.frames.baari, Math.min(recording.durationMin, BAARI_UNTIL)),
      baariTrips: (recording.events.baari ?? []).filter((e) => e.type === "trip").length,
      duration: recording.durationMin,
      evidence,
    };
  }, [recording, evidence, drawn, intro]);

  const s = STEPS[step];

  // Enter a step: its world, its start, its speed, play.
  useEffect(() => {
    if (!facts) return;
    const tel = useTelemetry.getState();
    useUi.getState().setWorld(s.world);
    tel.pause();
    tel.scrub(s.from);
    tel.setSpeed(s.speed);
    if (s.to(facts) > s.from) tel.play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, facts === null]);

  // Leave it: stop at its end, hold, then the next step (the last one stays).
  useEffect(() => {
    if (!facts) return;
    const end = s.to(facts);
    if (t >= end && playing) useTelemetry.getState().pause();
    const done = t >= end - 1e-6;
    if (done && step < STEPS.length - 1 && holdRef.current === null) {
      holdRef.current = window.setTimeout(() => {
        holdRef.current = null;
        setStep((k) => Math.min(k + 1, STEPS.length - 1));
      }, HOLD_S * 1000);
    }
  }, [t, playing, facts, s, step]);

  const go = (k: number) => {
    if (holdRef.current !== null) window.clearTimeout(holdRef.current);
    holdRef.current = null;
    setStep(Math.max(0, Math.min(STEPS.length - 1, k)));
  };
  useEffect(() => () => void (holdRef.current !== null && window.clearTimeout(holdRef.current)), []);

  if (intro) return <Intro evidence={evidence} ready={drawn && !!recording} />;
  if (!facts) return null;
  const last = step === STEPS.length - 1;
  return (
    <>
      <Meter frame={frame} world={world} homes={facts.homes} />
      <div
        data-testid="story"
        data-step={step}
        style={{
          ...panel,
          position: "fixed",
          left: "50%",
          bottom: 20,
          transform: "translateX(-50%)",
          width: "min(620px, calc(100vw - 32px))",
          boxSizing: "border-box",
          padding: "16px 20px",
          font: `15px/1.55 ${FONT.text}`,
          animation: "baari-rise 0.4s ease-out",
        }}
      >
        <div style={{ display: "flex", gap: 4, marginBottom: 12 }} aria-hidden>
          {STEPS.map((_, k) => (
            <button
              key={k}
              onClick={() => go(k)}
              title={STEPS[k].title}
              style={{ all: "unset", cursor: "pointer", flex: 1, height: 4, borderRadius: 2, background: k <= step ? C.accent : "rgba(27,36,51,0.12)" }}
            />
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
          <b style={{ font: `700 22px/1.2 ${FONT.display}`, color: C.ink, letterSpacing: -0.2 }}>{s.title}</b>
          <span style={{ ...muted, fontSize: 12, whiteSpace: "nowrap" }}>
            Step {step + 1} of {STEPS.length} · simulated
          </span>
        </div>
        <div style={{ marginTop: 8, color: C.body }}>{s.body(facts, t)}</div>
        <div style={{ display: "flex", gap: 8, marginTop: 14, alignItems: "center", flexWrap: "wrap" }}>
          <button onClick={() => go(step - 1)} disabled={step === 0} style={{ ...btn(), opacity: step === 0 ? 0.4 : 1 }}>
            Back
          </button>
          {last ? (
            <a href="#lab" data-testid="story-try" style={btn("primary")}>
              Next: try it yourself →
            </a>
          ) : (
            <button onClick={() => go(step + 1)} style={btn("primary")}>
              Next
            </button>
          )}
          <span style={{ flex: 1 }} />
          {last && (
            <button onClick={() => go(0)} style={btn("off")}>
              Watch again
            </button>
          )}
          <button onClick={() => useUi.getState().setStory(false)} style={{ ...btn("off"), color: C.muted }} title="Leave the story and move the camera yourself">
            Look around freely
          </button>
        </div>
      </div>
    </>
  );
}

/** Transformer load against its rating and the trip rule, plus who has heat. */
function Meter({ frame, world, homes }: { frame: StreetFrame | null; world: World; homes: number }) {
  return (
    <div data-testid="meter" style={{ ...panel, position: "fixed", left: 16, top: NAV_H + 16, width: 270, padding: "14px 16px", animation: "baari-rise 0.4s ease-out" }}>
      <MeterBody frame={frame} world={world} homes={homes} />
    </div>
  );
}

/** The meter's content, without its panel: the explore card embeds it too. */
export function MeterBody({ frame, world, homes, smoke = true }: { frame: StreetFrame | null; world: World; homes: number; smoke?: boolean }) {
  const stage = useTelemetry((s) => s.stage);
  const on = frame && stage === "restore" ? frame.powerOn : stage === "normal";
  const load = frame && stage === "restore" ? frame.loadPct : null;
  const heated = frame && stage === "restore" && frame.powerOn ? frame.homes.filter((h) => h.on).length : 0;
  const waiting = frame && stage === "restore" ? frame.homes.filter((h) => h.queuePos !== null).length : 0;
  const total = frame?.homes.length ?? homes;
  const live = !!frame && stage === "restore";
  const color = world === "baari" ? C.good : C.bad;
  const pct = (x: number) => `${(Math.min(x, METER_MAX) / METER_MAX) * 100}%`;
  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <b>Transformer</b>
        <span style={{ color }}>{world === "baari" ? "with Baari" : "today"}</span>
      </div>
      <div style={{ font: `600 32px/1.1 ${FONT.mono}`, marginTop: 4, fontVariantNumeric: "tabular-nums", color: !on ? C.muted : live ? color : C.ink }}>
        {!on ? (frame?.tripped ? "TRIPPED" : stage === "cut" ? "POWER CUT" : "—") : load !== null ? `${load.toFixed(0)}%` : "normal"}
      </div>
      <div style={{ ...muted, fontSize: 12 }}>load, % of its rating</div>
      <div style={{ position: "relative", height: 14, marginTop: 8, background: "#E3DED2", borderRadius: 3, overflow: "hidden" }}>
        {/* Over the rating, and the trip zone (the sim's rule: over 150 % for 2 min trips it). */}
        <div style={{ position: "absolute", left: pct(100), right: 0, top: 0, bottom: 0, background: "rgba(245,165,36,0.18)" }} />
        <div style={{ position: "absolute", left: pct(150), right: 0, top: 0, bottom: 0, background: "rgba(229,72,77,0.28)" }} />
        {load !== null && on && <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: pct(load), background: color, transition: "width 0.3s" }} />}
      </div>
      <div style={{ position: "relative", height: 16, fontSize: 11, ...muted }}>
        <span style={{ position: "absolute", left: pct(100), transform: "translateX(-50%)", whiteSpace: "nowrap" }}>100 rated</span>
        <span style={{ position: "absolute", left: pct(150), transform: "translateX(-50%)", whiteSpace: "nowrap" }}>150 trips</span>
      </div>
      <div style={{ marginTop: 8 }}>
        <span style={swatch(WINDOW_HEX.heating)} />
        heating: {live ? `${heated} / ${total}` : "—"}
      </div>
      <div>
        <span style={swatch(WINDOW_HEX.queued)} />
        waiting for a turn: {live ? waiting : "—"}
      </div>
      {smoke && (
        <div>
          <span style={swatch("#8E9AA8")} />
          smoke: cold home, bukhari lit
        </div>
      )}
    </>
  );
}

/**
 * Landing page: paper, with the live 3D street showing through a framed window on the right (the
 * frame's wide box-shadow paints the paper around it), what Baari is, the study's headline and the
 * three steps.
 */
function Intro({ evidence, ready }: { evidence: Evidence | null; ready: boolean }) {
  const h = evidence?.headline ?? null;
  const start = () => useUi.getState().setIntro(false);
  const stat = (value: string, color: string, label: string) => (
    <span style={{ minWidth: 150 }}>
      <span style={{ display: "block", font: `600 38px/1 ${FONT.mono}`, color, letterSpacing: -0.5 }}>{value}</span>
      <span style={{ display: "block", color: C.muted, fontSize: 13, marginTop: 8, lineHeight: 1.4 }}>{label}</span>
    </span>
  );
  return (
    <div
      data-testid="intro"
      className="intro"
      style={{
        position: "fixed",
        inset: 0,
        overflowY: "auto",
        boxSizing: "border-box",
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.05fr)",
        gridTemplateRows: "minmax(min-content, 1fr) auto",
        columnGap: "max(32px, 4vw)",
        padding: `${NAV_H + 48}px max(24px, 3.5vw) 28px`,
        font: `16px/1.6 ${FONT.text}`,
        color: C.body,
      }}
    >
      <div
        aria-hidden
        data-landing-window
        className="intro-window"
        style={{
          position: "relative",
          gridColumn: 2,
          gridRow: 1,
          minHeight: 380,
          borderRadius: 6,
          border: `1px solid ${C.borderHi}`,
          boxShadow: `0 0 0 200vmax ${C.bg}`,
          pointerEvents: "none",
        }}
      >
        <span style={{ position: "absolute", top: 14, right: 14, font: `500 11px/1 ${FONT.mono}`, color: "#fff", background: C.accent, padding: "5px 8px", borderRadius: 3 }}>
          Live 3D model
        </span>
        <span style={{ position: "absolute", left: 14, bottom: 14, font: `500 11px/1 ${FONT.mono}`, color: "#fff", background: "rgba(27,36,51,0.72)", padding: "5px 8px", borderRadius: 3 }}>One street on one transformer · simulated evening</span>
      </div>
      <div className="intro-copy" style={{ position: "relative", zIndex: 1, gridColumn: 1, gridRow: 1, maxWidth: 560, paddingBottom: 24, animation: "baari-rise 0.6s ease-out" }}>
        <div style={{ color: C.accent, font: `500 12px/1 ${FONT.mono}`, letterSpacing: 1.6, textTransform: "uppercase" }}>Winter power cuts · Kashmir</div>
        <h1 style={{ font: `700 clamp(38px, 3.9vw, 56px)/1.05 ${FONT.display}`, color: C.ink, margin: "18px 0 20px", letterSpacing: -1.2 }}>
          Bring the power back without tripping it again.
        </h1>
        <p style={{ margin: 0, fontSize: 18, lineHeight: 1.55, maxWidth: 520, color: C.muted }}>
          When power returns after a winter cut, every heater on the street switches on in the same second and the transformer trips.
          Baari gives each home a turn, coldest first, so the street warms up and stays on.
        </p>
        <div style={{ display: "flex", gap: 12, marginTop: 32, flexWrap: "wrap" }}>
          <button data-testid="intro-start" onClick={start} disabled={!ready} style={{ ...btn("primary"), fontSize: 15, padding: "12px 20px", borderRadius: 4, opacity: ready ? 1 : 0.6 }}>
            {ready ? "Watch the 1-minute story" : "Loading the street…"}
          </button>
          <a href="#lab" data-testid="intro-lab" style={{ ...btn(), fontSize: 15, padding: "12px 20px", borderRadius: 4, borderColor: C.ink }}>
            Try it yourself
          </a>
        </div>
        {h && (
          <div style={{ marginTop: 40, paddingTop: 20, borderTop: `1px solid ${C.border}` }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 36 }}>
              {stat(`${h.tripRatePct.uncontrolled?.toFixed(0)}%`, C.bad, "of evenings trip the transformer today")}
              {stat(`${h.tripRatePct.baari?.toFixed(0)}%`, C.good, "trip when the street uses Baari")}
            </div>
            <div style={{ color: C.faint, fontSize: 12.5, marginTop: 14 }}>
              From {h.evenings} simulated winter evenings, with only {h.adoptionPct}% of homes using Baari.
            </div>
          </div>
        )}
      </div>
      <div className="intro-steps" style={{ position: "relative", zIndex: 1, gridColumn: "1 / -1", gridRow: 2, marginTop: 20, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", borderTop: `1px solid ${C.border}` }}>
        {[
          ["01", "Watch", "One evening on one street, told in six steps.", null],
          ["02", "Try it", "Change the street, cut the pole unit, and see what happens.", "#lab"],
          ["03", "Evidence", "Every simulated evening and the numbers behind them.", "#dashboard"],
        ].map(([n, t, d, href]) => (
          <a key={n} href={href ?? undefined} onClick={href ? undefined : start} style={{ padding: "18px 24px 0 0", textDecoration: "none", cursor: "pointer", color: "inherit" }}>
            <span style={{ font: `500 13px/1 ${FONT.mono}`, color: C.accent }}>{n}</span>
            <span style={{ display: "block", font: `700 18px/1.2 ${FONT.display}`, color: C.ink, margin: "8px 0 4px" }}>{t}</span>
            <span style={{ fontSize: 14, color: C.muted }}>{d}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
