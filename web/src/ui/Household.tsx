/**
 * For homes (#homes): what one family on the street sees on their phone during a restore evening.
 * The Baari plug does the switching; the phone only tells the family what is happening and why.
 * Everything on the phone comes from one POST /whatif run (the lab's request, with `events` and
 * `homeFrames`): the per-minute state of each home, its place in line, its turn events and the
 * transformer load. The browser only runs the playback clock and words the events.
 */
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { postLab, type LabEvent, type LabPolicy, type LabRequest, type LabResponse } from "../data/lab";
import { SiteNav } from "./SiteNav";
import { C, FONT } from "./theme";

/** The lab's model street (stated on the page). One registered oxygen concentrator. */
const REQUEST: LabRequest = {
  homes: 12,
  ratedKva: 15,
  tempC: -3,
  cutHours: 3,
  adoptionPct: 100,
  priorityHomes: 1,
  seed: 7,
  recloseAfterMin: 20,
  poleOfflineAtMin: null,
  poleBackAtMin: null,
};
const SPEEDS = [2, 5, 10] as const; // simulated minutes per real second

/** Home states (a state, not a policy series). */
const TONE = { h: "#D9480F", w: "#2F6FD0", o: C.good, d: "#6B7280", trip: C.bad } as const;

type World = Extract<LabPolicy, "baari" | "uncontrolled">;

export function Household() {
  const [data, setData] = useState<LabResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [world, setWorld] = useState<World>("baari");
  const [me, setMe] = useState<number | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(5);
  const [tab, setTab] = useState<"app" | "telegram">("app");

  useEffect(() => {
    const ac = new AbortController();
    postLab(REQUEST, ac.signal)
      .then((d) => {
        setData(d);
        // Start on a home that has to wait at first (third in line), so the screen shows a turn coming.
        const q = d.policies.baari.homeFrames.queue?.[0] ?? [];
        setMe(q[2] ?? q[0] ?? 0);
      })
      .catch((e: unknown) => !ac.signal.aborted && setError(e instanceof Error ? e.message : String(e)));
    return () => ac.abort();
  }, []);

  const run = data?.policies[world];
  const minutes = run?.homeFrames.state.length ?? 0;

  useEffect(() => {
    if (!playing || !minutes) return;
    const id = setInterval(() => setT((v) => (v + speed / 10 >= minutes - 1 ? minutes - 1 : v + speed / 10)), 100);
    return () => clearInterval(id);
  }, [playing, speed, minutes]);
  useEffect(() => {
    if (minutes && t >= minutes - 1) setPlaying(false);
  }, [t, minutes]);

  return (
    <div style={{ height: "100%", overflowY: "auto", background: C.bg }}>
      <SiteNav active="homes" />
      <main className="stack-sm" style={{ maxWidth: 1120, margin: "0 auto", padding: "32px 24px 64px", display: "grid", gridTemplateColumns: "minmax(300px, 1fr) 400px", gap: 48, color: C.body, font: `14px/1.6 ${FONT.text}` }}>
        <section>
          <div style={{ color: C.accent, font: `500 12px/1 ${FONT.mono}`, letterSpacing: 1.4, textTransform: "uppercase" }}>For homes</div>
          <h1 style={{ font: `700 38px/1.1 ${FONT.display}`, color: C.ink, margin: "14px 0 12px", letterSpacing: -0.6 }}>What a family sees on their phone</h1>
          <p style={{ margin: 0, fontSize: 16, color: C.muted, maxWidth: 520 }}>
            The Baari plug behind the heater does the switching. Nobody has to press anything. The phone just says what is happening: when power is back,
            your place in line, when your heater is on and why it switched off. The Telegram bot sends the same updates, in English and Hindi.
          </p>

          {error && (
            <div role="alert" style={{ marginTop: 24, color: C.bad }}>
              Could not load the simulated evening: {error}
            </div>
          )}
          {data && me !== null && run && (
            <div style={{ display: "grid", gap: 22, marginTop: 30 }}>
              <Control label="Your house">
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {run.homeFrames.ids.map((id, i) => (
                    <button key={id} onClick={() => setMe(i)} style={chip(i === me)} aria-pressed={i === me} data-home={id}>
                      {i + 1}
                      {run.homeFrames.p0.includes(i) && <span style={{ font: `600 10px/1 ${FONT.mono}`, marginLeft: 4, color: i === me ? "#fff" : C.accent }}>O₂</span>}
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 12.5, color: C.faint, marginTop: 6 }}>O₂: a home with a registered oxygen concentrator, which Baari never switches off.</div>
              </Control>
              <Control label="Your street">
                <div style={{ display: "flex", gap: 6 }}>
                  <button style={chip(world === "baari")} onClick={() => setWorld("baari")} data-world="baari">With Baari</button>
                  <button style={chip(world === "uncontrolled")} onClick={() => setWorld("uncontrolled")} data-world="uncontrolled">Today, no Baari</button>
                </div>
              </Control>
              <Control label={`Evening: ${Math.floor(t)} of ${minutes} min after the power came back`}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button
                    style={{ ...chip(true), background: C.accent, borderColor: C.accent, minWidth: 74 }}
                    onClick={() => {
                      if (t >= minutes - 1) setT(0);
                      setPlaying((p) => !(p && t < minutes - 1));
                    }}
                    data-testid="homes-play"
                  >
                    {playing ? "Pause" : t >= minutes - 1 ? "Replay" : "Play"}
                  </button>
                  <input type="range" min={0} max={minutes - 1} step={1} value={Math.floor(t)} onChange={(e) => setT(Number(e.target.value))} style={{ flex: 1, accentColor: C.accent }} aria-label="Minute of the evening" />
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center", fontSize: 12.5, color: C.muted }}>
                  Speed
                  {SPEEDS.map((s) => (
                    <button key={s} style={{ ...chip(s === speed), padding: "2px 8px", fontSize: 12 }} onClick={() => setSpeed(s)}>
                      {s} min/s
                    </button>
                  ))}
                </div>
              </Control>
              <div style={{ background: C.cardHi, border: `1px solid ${C.border}`, borderRadius: 12, padding: "12px 14px", maxWidth: 520 }}>
                <div style={{ fontWeight: 600, color: C.ink }}>No smart plug? Telegram works too.</div>
                <div style={{ fontSize: 13.5, color: C.muted, marginTop: 4 }}>
                  The bot sends each family their turn in English and Hindi, with a Hindi voice note read by Amazon Polly. The "Telegram bot" tab shows
                  the messages this home would get tonight. To try the real bot, open{" "}
                  <a href="https://t.me/WinterBaariBot" target="_blank" rel="noreferrer" style={{ color: C.link }}>@WinterBaariBot</a> and send{" "}
                  <code style={{ font: `500 12.5px ${FONT.mono}` }}>/join DT-07</code>. Your phone then plays a real home in a live simulated evening.
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: C.faint, maxWidth: 520 }}>
                Simulated street: {REQUEST.homes} homes on a {REQUEST.ratedKva} kVA transformer, {REQUEST.tempC} °C outside, power back after a {REQUEST.cutHours} h
                cut. A tripped transformer is switched back on after {REQUEST.recloseAfterMin} min. Room temperatures are the ones the plug reported at its last turn
                change. Change the street in <a href="#lab" style={{ color: C.link }}>Try it</a>.
              </p>
            </div>
          )}
        </section>

        <div style={{ alignSelf: "start", position: "sticky", top: 72, display: "grid", gap: 10, justifyItems: "center" }}>
          <div style={{ display: "flex", gap: 6 }}>
            <button style={chip(tab === "app")} onClick={() => setTab("app")} data-tab="app">Baari app</button>
            <button style={chip(tab === "telegram")} onClick={() => setTab("telegram")} data-tab="telegram">Telegram bot</button>
          </div>
          <Phone>
            {data && me !== null && run ? (
              tab === "app" ? <Screen data={data} world={world} me={me} t={Math.floor(t)} /> : <TelegramChat data={data} world={world} me={me} t={Math.floor(t)} />
            ) : (
              <Loading error={error} />
            )}
          </Phone>
        </div>
      </main>
    </div>
  );
}

function Loading({ error }: { error: string | null }) {
  return <div style={{ padding: 32, textAlign: "center", color: C.muted }}>{error ? "No connection" : "Loading the evening…"}</div>;
}

/** One minute of the phone screen for home `me`. */
function Screen({ data, world, me, t }: { data: LabResponse; world: World; me: number; t: number }) {
  const run = data.policies[world];
  const hf = run.homeFrames;
  const id = hf.ids[me];
  const row = hf.state[t] ?? "";
  const ch = row[me] ?? "d";
  const s = ch.toLowerCase() as "d" | "h" | "w" | "o";
  const p0 = hf.p0.includes(me);
  const p0On = ch !== s;
  const controlled = hf.controlled[me];
  const pos = hf.queue ? (hf.queue[t] ?? []).indexOf(me) + 1 : 0;
  const load = run.trace.loadPct[t] ?? 0;
  const past = useMemo(() => run.events.filter((e) => e.tMin <= t), [run.events, t]);
  const lastTrip = [...past].reverse().find((e) => e.type === "trip" || e.type === "power_restored");
  const tripped = s === "d" && lastTrip?.type === "trip";
  const lastGrant = [...past].reverse().find((e) => e.homeId === id && e.type === "grant");
  const lastTemp = [...past].reverse().map((e) => (e.homeId === id ? roomC(e) : null)).find((v) => v !== null) ?? null;

  const status = tripped
    ? { tone: TONE.trip, title: "Power cut again", body: `The transformer tripped when every heater switched on at once. It is switched back on after about ${REQUEST.recloseAfterMin} min.` }
    : s === "d"
      ? { tone: TONE.d, title: "Power is off", body: "Your street has no power right now." }
      : s === "h"
        ? {
            tone: TONE.h,
            title: "Your heater is on",
            body: world === "baari" && lastGrant ? `Your turn started ${Math.max(0, Math.round(t - lastGrant.tMin))} min ago.` : "Every heater on the street is on at the same time.",
          }
        : s === "w"
          ? {
              tone: TONE.w,
              title: pos ? `You're #${pos} in line` : "Waiting for your turn",
              body: pos > 1 ? `${pos - 1} ${pos - 1 === 1 ? "home is" : "homes are"} ahead of you, coldest first. Your heater switches on by itself.` : "You're next. Your heater switches on by itself.",
            }
          : { tone: TONE.o, title: "Warm enough", body: "Your heater is resting so the colder homes get a turn." };

  const feed = past
    .filter((e) => e.homeId === id || e.type === "trip" || e.type === "power_restored")
    .map((e) => ({ e, text: word(e) }))
    .filter((x): x is { e: LabEvent; text: string } => x.text !== null)
    .reverse()
    .slice(0, 5);

  return (
    <div style={{ display: "grid", gap: 12, padding: "14px 16px 18px" }} data-testid="homes-screen" data-state={ch}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ font: `700 19px/1 ${FONT.display}`, color: C.ink }}>
          Baari<span style={{ color: C.accent }}>.</span>
        </span>
        <span style={{ fontSize: 12.5, color: C.muted }}>
          House {me + 1} · {controlled ? "plug connected" : "no plug"}
        </span>
      </div>

      <div style={{ background: status.tone, color: "#fff", borderRadius: 18, padding: "18px 18px 16px", transition: "background 300ms" }}>
        <div style={{ font: `700 26px/1.1 ${FONT.display}` }}>{status.title}</div>
        <div style={{ fontSize: 14, lineHeight: 1.45, marginTop: 8, opacity: 0.95 }}>{status.body}</div>
        <div style={{ display: "flex", gap: 16, marginTop: 14, font: `500 12px/1 ${FONT.mono}`, opacity: 0.9 }}>
          <span>+{t} min</span>
          {lastTemp !== null && <span>room {lastTemp.toFixed(1)} °C</span>}
        </div>
      </div>

      {p0 && (
        <div style={{ borderRadius: 12, padding: "9px 12px", fontSize: 13, background: p0On ? "rgba(31,127,76,0.1)" : "rgba(194,54,60,0.12)", color: p0On ? C.good : C.bad, fontWeight: 600 }}>
          Oxygen concentrator: {p0On ? "powered" : "no power"}
        </div>
      )}

      <Card title="Your street">
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(row.length, 12)}, 1fr)`, gap: 4 }}>
          {[...row].map((c, i) => (
            <div key={i} title={`House ${i + 1}`} style={{ height: 22, borderRadius: 5, background: TONE[c.toLowerCase() as "d"] ?? TONE.d, opacity: i === me ? 1 : 0.55, outline: i === me ? `2px solid ${C.ink}` : "none", outlineOffset: 1 }} />
          ))}
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8, fontSize: 11.5, color: C.muted }}>
          <Key c={TONE.h} l="heater on" />
          <Key c={TONE.w} l="waiting" />
          <Key c={TONE.o} l="warm" />
          <Key c={TONE.d} l="no power" />
        </div>
      </Card>

      <Card title="Street transformer">
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
          <span>{s === "d" ? "off" : `${Math.round(load)}% of its limit`}</span>
          <span style={{ color: load > 100 ? C.bad : C.good, fontWeight: 600 }}>{s === "d" ? "" : load > 150 ? "about to trip" : load > 100 ? "over its limit" : "safe"}</span>
        </div>
        <div style={{ position: "relative", height: 8, borderRadius: 4, background: "#E3DED2", marginTop: 6, overflow: "hidden" }}>
          <div style={{ position: "absolute", inset: 0, width: `${Math.min(100, (load / 170) * 100)}%`, background: load > 100 ? C.bad : C.good, transition: "width 200ms" }} />
          <div style={{ position: "absolute", left: `${(100 / 170) * 100}%`, top: 0, bottom: 0, width: 2, background: C.ink, opacity: 0.5 }} />
        </div>
      </Card>

      <Card title="Updates">
        {feed.length === 0 ? (
          <div style={{ fontSize: 13, color: C.faint }}>Nothing yet.</div>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {feed.map(({ e, text }, i) => (
              <div key={`${e.type}-${e.tMin}-${i}`} style={{ display: "flex", gap: 10, fontSize: 13, lineHeight: 1.35 }}>
                <span style={{ font: `500 11.5px/1.5 ${FONT.mono}`, color: C.faint, minWidth: 44 }}>+{Math.round(e.tMin)}m</span>
                <span style={{ color: i === 0 ? C.ink : C.muted }}>{text}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
      <div style={{ textAlign: "center", fontSize: 11, color: C.faint }}>Simulated evening · {data.source === "sim" ? "simulated data" : "live data"}</div>
    </div>
  );
}

/**
 * The same evening as @WinterBaariBot would tell it to this home. The words follow
 * lambdas/telegram/messages.py (English, then Hindi); the numbers come from the turn events.
 */
function TelegramChat({ data, world, me, t }: { data: LabResponse; world: World; me: number; t: number }) {
  const run = data.policies[world];
  const id = run.homeFrames.ids[me];
  const msgs: { tMin: number; text: string; voice?: boolean }[] = [];
  if (world === "baari") {
    msgs.push({ tMin: -1, text: `You are home ${me + 1} on DT-07 (simulated feeder).\nआप अब DT-07 पर एक घर हैं।\n\nWhen the power comes back, wait here for your turn.` });
    msgs.push({ tMin: 0, voice: true, text: "Power returns soon. Please don't switch your heater on yet: wait here for your turn, coldest homes first, so the transformer doesn't trip.\nबिजली जल्द लौटेगी। अभी हीटर चालू न करें, यहाँ अपनी बारी का इंतज़ार करें।" });
    for (const e of run.events) {
      if (e.homeId !== id || e.tMin > t) continue;
      if (e.type === "grant") {
        const why =
          typeof e.tInC === "number" && typeof e.deficitC === "number" && typeof e.waitedMin === "number"
            ? `\n\nYour room is ${e.tInC} °C, ${e.deficitC} °C below your comfort level; you waited ${e.waitedMin} min.\nआपका कमरा ${e.tInC} °C है; आपने ${e.waitedMin} मिनट इंतज़ार किया।`
            : "";
        msgs.push({ tMin: e.tMin, voice: true, text: `Your turn: switch your heater on now.\nआपकी बारी: अभी हीटर चालू करें।${why}` });
      } else if (e.type === "revoke") {
        msgs.push({
          tMin: e.tMin,
          text: (e.reason ?? "").startsWith("rotated")
            ? "Please switch your heater off now, so a colder home can warm up. You'll get another turn.\nकृपया अभी हीटर बंद करें, ताकि ज़्यादा ठंडे घर को गर्मी मिल सके। आपकी बारी फिर आएगी।"
            : "Please switch your heater off now: the transformer is overloaded.\nकृपया अभी हीटर बंद करें, ट्रांसफ़ॉर्मर पर लोड ज़्यादा है।",
        });
      } else if (e.type === "served") {
        msgs.push({ tMin: e.tMin, text: "You're warm now. Please switch the heater off so others get their turn. Thank you!\nआपका कमरा गर्म हो गया है। कृपया हीटर बंद करें ताकि दूसरों की बारी आ सके। धन्यवाद!" });
      }
    }
  }
  const shown = msgs.filter((m) => m.tMin <= t).slice(-6);
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }} data-testid="homes-telegram">
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 14px 10px", borderBottom: "1px solid #D5DEE6", background: "#fff" }}>
        <span style={{ width: 34, height: 34, borderRadius: 17, background: C.accent, color: "#fff", display: "grid", placeItems: "center", fontWeight: 700 }}>B</span>
        <span style={{ lineHeight: 1.2 }}>
          <b style={{ fontSize: 14, color: C.ink }}>Winter Baari Bot</b>
          <span style={{ display: "block", fontSize: 12, color: "#7C8B99" }}>bot · @WinterBaariBot</span>
        </span>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "hidden", background: "#DCE6EE", padding: "12px 12px 16px", display: "flex", flexDirection: "column", gap: 8, justifyContent: "flex-end" }}>
        {world !== "baari" ? (
          <div style={{ alignSelf: "center", background: "rgba(27,36,51,0.55)", color: "#fff", fontSize: 12.5, borderRadius: 10, padding: "6px 10px", textAlign: "center" }}>
            Today there is no Baari: nobody tells this family when to switch on or off.
          </div>
        ) : (
          shown.map((m, i) => (
            <div key={i} style={{ alignSelf: "flex-start", maxWidth: "88%", display: "grid", gap: 4, flex: "none", justifyItems: "start" }}>
              <div style={{ background: "#fff", borderRadius: "14px 14px 14px 4px", padding: "8px 10px 6px", fontSize: 13, lineHeight: 1.4, color: "#1B2433", whiteSpace: "pre-line", boxShadow: "0 1px 1px rgba(0,0,0,0.08)" }}>
                {m.text}
                <div style={{ textAlign: "right", fontSize: 10.5, color: "#8A9AA8", marginTop: 2 }}>{m.tMin < 0 ? "before the cut" : `+${Math.round(m.tMin)} min`}</div>
              </div>
              {m.voice && (
                <div style={{ background: "#fff", borderRadius: 14, padding: "7px 10px", fontSize: 12, color: "#3D6A94", display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
                  <span style={{ width: 26, height: 26, borderRadius: 13, background: "#3D8FD1", color: "#fff", display: "grid", placeItems: "center", fontSize: 11 }}>▶</span>
                  Hindi voice note · Amazon Polly
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/** Room temperature the plug reported in a turn event, if it carries one. */
function roomC(e: LabEvent): number | null {
  if (typeof e.tInC === "number") return e.tInC;
  const m = /(?:now|served:) (-?\d+(?:\.\d+)?) C/.exec(e.reason ?? "");
  return m ? Number(m[1]) : null;
}

/** An event in the words of the phone, or null if the family need not see it. */
function word(e: LabEvent): string | null {
  const room = roomC(e);
  const at = room !== null ? ` (room ${room.toFixed(1)} °C)` : "";
  switch (e.type) {
    case "power_restored":
      return e.reason === "reclosed after trip" ? "Power is back after the trip." : "Power is back on your street.";
    case "trip":
      return "The transformer tripped. Your street is dark again.";
    case "grant":
      return `Your turn: heater on${at}.`;
    case "revoke":
      return (e.reason ?? "").startsWith("revoked: load") ? "Heater paused: the transformer is near its limit." : `Turn over: heater off${at}. Others get a turn.`;
    case "served":
      return `Room warm enough${at}. Heater off.`;
    case "backoff":
      return "Heater paused: the voltage on your street is low.";
    default:
      return null;
  }
}

function Phone({ children }: { children: ReactNode }) {
  return (
    <div style={{ width: 380, maxWidth: "100%", height: 780, borderRadius: 52, background: C.ink, padding: 12, boxSizing: "border-box", boxShadow: "0 30px 60px -20px rgba(27,36,51,0.45)" }}>
      <div style={{ width: "100%", height: "100%", borderRadius: 42, background: C.card, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ height: 34, display: "flex", justifyContent: "center", alignItems: "center", flex: "none" }}>
          <div style={{ width: 110, height: 24, borderRadius: 12, background: C.ink }} />
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>{children}</div>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ background: C.cardHi, border: `1px solid ${C.border}`, borderRadius: 14, padding: "11px 13px" }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 8 }}>{title}</div>
      {children}
    </div>
  );
}

function Key({ c, l }: { c: string; l: string }) {
  return (
    <span>
      <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: c, marginRight: 4 }} />
      {l}
    </span>
  );
}

function Control({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.ink, marginBottom: 8 }}>{label}</div>
      {children}
    </div>
  );
}

const chip = (on: boolean): CSSProperties => ({
  font: "inherit",
  fontSize: 13,
  fontWeight: 500,
  color: on ? "#fff" : C.ink,
  background: on ? C.ink : "transparent",
  border: `1px solid ${on ? C.ink : C.borderHi}`,
  borderRadius: 8,
  padding: "5px 11px",
  cursor: "pointer",
});
