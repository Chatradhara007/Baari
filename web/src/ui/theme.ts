/**
 * One theme for every page, "field report": warm paper, navy ink and one burnt-orange accent, like a
 * printed engineering field report. Colour is kept for state (heater on, waiting, trip, the policies);
 * the accent marks the brand and the main action only. Grotesk headings, Inter text, mono numbers.
 * The 3D street and the house drawings are lit as a snowy dusk, framed on the paper like photographs.
 * Data colours are not here: the policy colours are fixed by CLAUDE.md (panel.ts POLICY_COLOR) and
 * status tones live with the charts that use them.
 */
export const FONT = {
  text: '"Inter Variable", system-ui, -apple-system, "Segoe UI", sans-serif',
  /** Headings. */
  display: '"Space Grotesk", "Inter Variable", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace',
} as const;

export const C = {
  bg: "#F4F1EA",
  bgRaise: "#EFEBE2",
  card: "#FBF9F4",
  cardHi: "#FFFFFF",
  glass: "rgba(251, 249, 244, 0.985)",
  border: "rgba(27, 36, 51, 0.13)",
  borderHi: "rgba(27, 36, 51, 0.28)",
  ink: "#1B2433",
  /** Body copy, a step softer than headings. */
  body: "#343C4B",
  muted: "#5A6272",
  faint: "#686E79",
  /** Text tokens all reach WCAG AA (4.5:1) on bg and card; white on accent is 5.1:1. */
  /** Brand accent (burnt orange): wordmark, eyebrows, the main action, focus. Never a data series. */
  accent: "#B4500E",
  link: "#A84A0C",
  /** Text and marks for good and bad outcomes on paper (darker steps of the policy green and red). */
  good: "#1B7343",
  bad: "#C2363C",
  /** Dusk inset behind the drawn houses, matching the 3D street. */
  night: "#3F4B59",
} as const;
