import type { CSSProperties } from "react";
import { C, FONT } from "./theme";

export const panel: CSSProperties = {
  font: `13px/1.5 ${FONT.text}`,
  color: "#D5DEEA",
  background: C.glass,
  border: `1px solid ${C.border}`,
  borderRadius: 14,
  padding: "10px 12px",
  boxShadow: "0 10px 40px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.04)",
  backdropFilter: "blur(10px) saturate(1.2)",
  userSelect: "none",
};

export const muted: CSSProperties = { color: C.muted };

export const TONE = { ok: "#30A46C", warn: "#F5A524", bad: "#E5484D", off: "#8E8E93" } as const;

/** Policy colours from CLAUDE.md. */
export const POLICY_COLOR = { uncontrolled: "#E5484D", stagger: "#F5A524", roundrobin: "#8E8E93", baari: "#30A46C" } as const;

export const swatch = (color: string, round = false): CSSProperties => ({
  display: "inline-block",
  width: 10,
  height: 10,
  marginRight: 6,
  verticalAlign: "-1px",
  background: color,
  borderRadius: round ? "50%" : 2,
  border: "1px solid rgba(255,255,255,0.25)",
});

/** Buttons on the dark panels: "primary" (light fill), "ghost" (outline), or a segment of a segmented control. */
export const btn = (kind: "primary" | "ghost" | "on" | "off" = "ghost"): CSSProperties => ({
  font: "inherit",
  fontSize: 13,
  lineHeight: "18px",
  fontWeight: kind === "primary" ? 600 : 500,
  color: kind === "primary" || kind === "on" ? C.bg : "#DDE5F0",
  background: kind === "primary" || kind === "on" ? C.ink : "transparent",
  border: kind === "off" ? "1px solid transparent" : `1px solid ${C.borderHi}`,
  borderRadius: 9,
  padding: "5px 11px",
  cursor: "pointer",
  textDecoration: "none",
  whiteSpace: "nowrap",
});

/** The track a segmented control sits in. */
export const segTrack: CSSProperties = {
  display: "inline-flex",
  gap: 2,
  padding: 2,
  background: "rgba(170, 195, 235, 0.06)",
  border: `1px solid ${C.border}`,
  borderRadius: 11,
};
