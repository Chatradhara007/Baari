import type { CSSProperties } from "react";

export const panel: CSSProperties = {
  font: "13px/1.45 system-ui, -apple-system, Segoe UI, sans-serif",
  color: "#cfd8e0",
  background: "rgba(8, 14, 20, 0.88)",
  border: "1px solid rgba(230, 237, 243, 0.12)",
  borderRadius: 10,
  padding: "10px 12px",
  boxShadow: "0 6px 24px rgba(0,0,0,0.35)",
  backdropFilter: "blur(6px)",
  userSelect: "none",
};

export const muted: CSSProperties = { color: "#7f8b96" };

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
  color: kind === "primary" || kind === "on" ? "#0e1820" : "#dbe3ea",
  background: kind === "primary" || kind === "on" ? "#E6EDF3" : "transparent",
  border: kind === "off" ? "1px solid transparent" : "1px solid rgba(230, 237, 243, 0.22)",
  borderRadius: 7,
  padding: "4px 10px",
  cursor: "pointer",
  textDecoration: "none",
  whiteSpace: "nowrap",
});

/** The track a segmented control sits in. */
export const segTrack: CSSProperties = {
  display: "inline-flex",
  gap: 2,
  padding: 2,
  background: "rgba(230, 237, 243, 0.06)",
  border: "1px solid rgba(230, 237, 243, 0.1)",
  borderRadius: 9,
};
