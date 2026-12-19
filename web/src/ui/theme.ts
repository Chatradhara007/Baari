/**
 * One theme for every page, "control room": neutral graphite greys like a grid operator's console, where
 * colour is kept for state (heater on, waiting, trip, the policies) and one amber accent marks the brand
 * and the main action. Plain bold sans for headings, mono for numbers. Data colours are not here:
 * the policy colours are fixed by CLAUDE.md (panel.ts POLICY_COLOR) and status tones live with
 * the charts that use them.
 */
export const FONT = {
  text: '"Inter Variable", system-ui, -apple-system, "Segoe UI", sans-serif',
  /** Headings: the same sans, bold and tight (no display serif). */
  display: '"Inter Variable", system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace',
} as const;

export const C = {
  bg: "#14161A",
  bgRaise: "#181B20",
  card: "#1C1F24",
  cardHi: "#23272D",
  glass: "rgba(20, 22, 26, 0.88)",
  border: "rgba(255, 255, 255, 0.08)",
  borderHi: "rgba(255, 255, 255, 0.16)",
  ink: "#E7E9EC",
  muted: "#9BA1AA",
  faint: "#6B717A",
  /** Brand accent (amber): wordmark dot, eyebrows, the main action, focus. Never a data series. */
  accent: "#F2A33A",
  link: "#F2B866",
} as const;
