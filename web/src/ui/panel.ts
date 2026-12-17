import type { CSSProperties } from "react";

export const panel: CSSProperties = {
  font: "12px/1.45 ui-monospace, Menlo, monospace",
  color: "#cfd8e0",
  background: "rgba(8, 14, 20, 0.86)",
  border: "1px solid rgba(230, 237, 243, 0.12)",
  borderRadius: 6,
  padding: "8px 10px",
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
