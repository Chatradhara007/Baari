/**
 * One theme for the street chrome and the dashboard: a Kashmir winter night (deep blue-black,
 * snow-white text) with a candle-warm accent for the brand only. Data colours are not here:
 * the policy colours are fixed by CLAUDE.md (panel.ts POLICY_COLOR) and status tones live with
 * the charts that use them.
 */
export const FONT = {
  text: '"Inter Variable", system-ui, -apple-system, "Segoe UI", sans-serif',
  display: '"Fraunces Variable", Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "SF Mono", Menlo, monospace',
} as const;

export const C = {
  bg: "#070C16",
  bgRaise: "#0C1424",
  card: "#0E1626",
  cardHi: "#14203A",
  glass: "rgba(10, 16, 28, 0.82)",
  border: "rgba(170, 195, 235, 0.12)",
  borderHi: "rgba(170, 195, 235, 0.24)",
  ink: "#EEF2F8",
  muted: "#97A5BA",
  faint: "#65738B",
  /** Brand accent (candle light): wordmark, eyebrows, focus. Never a data series. */
  accent: "#F3C98B",
  link: "#9CC2FF",
} as const;
