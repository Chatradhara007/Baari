/**
 * Read-outs for the hover card and the transformer card, from adapted frames (adapt.ts) and
 * the recorded events. Nothing here is invented: every value is in the frame or an event.
 */
import type { StreetFrame, StreetHome, StreetRecording } from "./adapt";
import { nextEvent, type World } from "./telemetry";

export type HomeStatus = "heating" | "on" | "queued" | "dark";

export function homeStatus(f: StreetFrame, h: StreetHome): HomeStatus {
  if (!f.powerOn) return "dark";
  if (h.on) return "heating";
  if (h.queuePos !== null) return "queued";
  return "on";
}

/** "Turn #n" for a home waiting in Baari's line; nothing otherwise. */
export const turnLabel = (h: StreetHome): string | null => (h.queuePos !== null ? `Turn #${h.queuePos}` : null);

export type Health = { label: string; tone: "ok" | "warn" | "bad" | "off" };

/** Health band from load (plan: under 80 % green, 80-100 % amber, over 100 % red). */
export function txHealth(f: StreetFrame | null): Health {
  if (!f) return { label: "no telemetry", tone: "off" };
  if (f.tripped) return { label: "tripped", tone: "bad" };
  if (f.loadPct < 80) return { label: "healthy", tone: "ok" };
  if (f.loadPct <= 100) return { label: "stressed", tone: "warn" };
  return { label: "overloaded", tone: "bad" };
}

/** Trip text at t: when it tripped, or the time to the next trip in this recorded run. */
export function txTripText(rec: StreetRecording, world: World, f: StreetFrame | null, t: number): string {
  if (f?.tripped) return f.tripAt !== null ? `tripped at t ${f.tripAt.toFixed(1)} min` : "tripped";
  const next = nextEvent(rec.events[world], t, (e) => e.type === "trip");
  return next ? `in ${fmtMin(next.simMin - t)} (recorded run)` : "no trip in this run";
}

export function fmtMin(m: number): string {
  if (m < 1) return "< 1 min";
  if (m < 60) return `${Math.round(m)} min`;
  return `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`;
}
