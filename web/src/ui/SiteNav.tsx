/**
 * The one header every page shares: the brand, the three steps a first-time visitor takes in order, and
 * "How it's built". Over the 3D street it sits on a translucent band; on the flat pages it is solid.
 */
import type { CSSProperties } from "react";
import { C, FONT } from "./theme";

export type Section = "story" | "lab" | "evidence" | "homes" | "about";
export const NAV_H = 56;

const ITEMS: { id: Section; n?: number; label: string; href: string }[] = [
  { id: "story", n: 1, label: "Watch", href: "#story" },
  { id: "lab", n: 2, label: "Try it", href: "#lab" },
  { id: "evidence", n: 3, label: "Evidence", href: "#dashboard" },
  { id: "homes", label: "For homes", href: "#homes" },
  { id: "about", label: "How it's built", href: "#about" },
];

export function SiteNav({ active, overlay = false }: { active: Section | null; overlay?: boolean }) {
  return (
    <header
      className="site-nav"
      data-testid="site-nav"
      style={{
        position: overlay ? "fixed" : "sticky",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 20,
        height: NAV_H,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 28,
        padding: "0 24px",
        background: overlay ? C.glass : C.bg,
        borderBottom: `1px solid ${C.border}`,
        backdropFilter: overlay ? "blur(8px)" : undefined,
        font: `14px/1 ${FONT.text}`,
      }}
    >
      <a href="#" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }} aria-label="Baari home">
        <span style={{ font: `700 21px/1 ${FONT.display}`, color: C.ink }}>Baari</span>
        <span style={{ width: 6, height: 6, borderRadius: 3, background: C.accent }} />
      </a>
      <nav className="site-nav-items" style={{ display: "flex", gap: 4, height: "100%" }}>
        {ITEMS.map((it) => (
          <a key={it.id} href={it.href} aria-current={active === it.id ? "page" : undefined} style={item(active === it.id)} data-nav={it.id}>
            {it.n !== undefined && <span style={{ color: active === it.id ? C.accent : C.faint, marginRight: 7, fontVariantNumeric: "tabular-nums" }}>{it.n}</span>}
            {it.label}
          </a>
        ))}
      </nav>
      <span style={{ flex: 1 }} />
      <span className="hide-sm" style={{ fontSize: 12, color: C.muted }}>All results simulated</span>
    </header>
  );
}

const item = (on: boolean): CSSProperties => ({
  display: "flex",
  alignItems: "center",
  padding: "0 12px",
  color: on ? C.ink : C.muted,
  textDecoration: "none",
  fontWeight: on ? 600 : 500,
  borderBottom: `2px solid ${on ? C.accent : "transparent"}`,
  marginBottom: -1,
});
