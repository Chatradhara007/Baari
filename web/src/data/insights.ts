/**
 * Derived read-outs for the hover card and the transformer card. Every value comes from the
 * telemetry frame or from the recorded run's events (sim output); nothing is invented here.
 * ETA and time to trip look ahead in the recording, so they exist only for replays.
 */
import { isQueued, lastEvent, nextEvent, type HomeState, type Recording, type TelemetryFrame, type World } from "./telemetry";

export type HomeStatus = "heating" | "on" | "queued" | "dark";

export function homeStatus(f: TelemetryFrame, h: HomeState): HomeStatus {
  if (!f.powerOn) return "dark";
  if (h.heaterOn) return "heating";
  if (isQueued(f, h)) return "queued";
  return "on";
}

/** Text for "ETA for its turn", from the next recorded grant/revoke event for this home. */
export function homeTurn(rec: Recording, world: World, f: TelemetryFrame, h: HomeState, t: number): string {
  if (!f.powerOn) return "no power";
  if (h.granted === null) return "no turns in this policy";
  const ev = rec.events[world];
  if (h.heaterOn) {
    const end = nextEvent(ev, t, (e) => e.type === "revoke" && e.homeId === h.id);
    return end ? `turn now · ends in ${fmtMin(end.simMin - t)}` : "turn now";
  }
  const g = nextEvent(ev, t, (e) => e.type === "grant" && e.homeId === h.id);
  return g ? `turn in ${fmtMin(g.simMin - t)}` : "no turn left in this run";
}

export type Health = { label: string; tone: "ok" | "warn" | "bad" | "off" };

/** Health band from load (plan: under 80 % green, 80-100 % amber, over 100 % red). */
export function txHealth(f: TelemetryFrame | null, tripped: boolean): Health {
  if (!f) return { label: "no telemetry", tone: "off" };
  if (tripped) return { label: "tripped", tone: "bad" };
  if (!f.powerOn) return { label: "de-energised", tone: "off" };
  if (f.loadPct < 80) return { label: "healthy", tone: "ok" };
  if (f.loadPct <= 100) return { label: "stressed", tone: "warn" };
  return { label: "overloaded", tone: "bad" };
}

/** Trip state at t, and the time to the next recorded trip. */
export function txTrip(rec: Recording, world: World, t: number): { tripped: boolean; text: string } {
  const ev = rec.events[world];
  const last = lastEvent(ev, t, (e) => e.type === "trip" || e.type === "power_restored");
  if (last?.type === "trip") return { tripped: true, text: `tripped at t ${last.simMin.toFixed(1)} min` };
  const next = nextEvent(ev, t, (e) => e.type === "trip");
  return { tripped: false, text: next ? `${fmtMin(next.simMin - t)}` : "no trip in this run" };
}

export function fmtMin(m: number): string {
  if (m < 1) return "< 1 min";
  if (m < 60) return `${Math.round(m)} min`;
  return `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`;
}
