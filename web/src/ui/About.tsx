/**
 * How it's built (#about): what each part of the original hardware design became in software, how it runs on AWS,
 * and what the simulation leaves out. Descriptions and stated assumptions only: no results are written here
 * (results live on the pages that read them from the API).
 */
import type { CSSProperties, ReactNode } from "react";
import { SiteNav } from "./SiteNav";
import { C, FONT } from "./theme";

const MAP: [string, string][] = [
  ["Smart plug in each home (ESP32, relay)", "Each home's heater follows its turn; homes without a plug switch on whenever they like"],
  ["Pole unit metering the transformer", "The Baari scheduler reads the transformer's load and temperature and hands out turns, coldest home first"],
  ["Power resistor that made the voltage sag", "A street cable that drops 6% at the far end at full load (assumed), so each plug can sense the sag"],
  ["Safe cutoff when current passes the limit", "The trip rule: over 150% of rating for 2 minutes, or a 140 °C hot-spot"],
  ["Heartbeat over the ESP-NOW mesh", "Unplug the pole unit in the lab: each plug then backs off on its own voltage (AIMD, after nPlug)"],
  ["Fan standing in for an oxygen concentrator", "A registered priority device that Baari never delays"],
  ["LED ring showing place in line", "#1, #2… over each waiting house, and a Telegram message with a Hindi voice note"],
  ["Live event log in a database", "Every grant, release, trip and back-off, in the lab and in DynamoDB"],
];

const AWS: [string, string][] = [
  ["Lambda", "Runs the simulator (one shared copy, as a layer) for every what-if, restore check and live tick"],
  ["Step Functions", "The live clock (one tick a second) and the many-evening study as a distributed map"],
  ["IoT Core (MQTT)", "Streams live street frames and turn events to the browser and the bot"],
  ["DynamoDB and S3", "Runs, events and study results; S3 also hosts this site"],
  ["API Gateway, Polly, CloudWatch", "The HTTP API, Hindi voice notes, dashboards and alarms"],
];

const LIMITS = [
  "Every street, home and result is simulated. The only real inputs are Srinagar weather (Open-Meteo) and phones that join through Telegram.",
  "Room heat, heater sizes, cable drop and the trip rule are stated assumptions, not measurements from a real feeder.",
  "When only some homes use Baari, it avoids trips mainly by keeping its own homes waiting. It does not create capacity.",
  "Baari often runs the transformer above its rating instead of letting it trip. The evidence page shows how long.",
  "Not modelled: radio loss on the mesh, message signing, a plug that fails, and people bypassing the plug.",
];

export function About() {
  return (
    <div style={{ height: "100%", overflowY: "auto", background: C.bg }}>
      <SiteNav active="about" />
      <main style={{ maxWidth: 920, margin: "0 auto", padding: "32px 24px 64px", color: C.body, font: `14px/1.6 ${FONT.text}` }}>
        <h1 style={{ font: `700 34px/1.15 ${FONT.display}`, color: C.ink, margin: 0, letterSpacing: -0.4 }}>How it's built</h1>
        <p style={{ color: C.muted, margin: "8px 0 0", maxWidth: 680 }}>
          Baari was designed as a 12 V model street with smart plugs and a pole unit. For this entry, every part of it runs as software on
          AWS, so anyone can try it from a browser.
        </p>

        <Block title="From the hardware design to the software">
          <Table head={["In the hardware design", "In this software"]} rows={MAP} />
        </Block>

        <Block title="How it runs on AWS (Mumbai, ap-south-1)">
          <Table head={["Service", "What it does"]} rows={AWS} />
        </Block>

        <Block title="What this does not claim">
          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
            {LIMITS.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </Block>

        <div style={{ display: "flex", gap: 10, marginTop: 32, flexWrap: "wrap" }}>
          <a href="#story" style={btn(true)}>
            Watch the story
          </a>
          <a href="#lab" style={btn(false)}>
            Try it yourself
          </a>
          <a href="https://github.com/Chatradhara007/Baari" style={btn(false)}>
            Source code
          </a>
        </div>
      </main>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ marginTop: 32 }}>
      <h2 style={{ font: `700 20px/1.3 ${FONT.display}`, color: C.ink, margin: "0 0 12px" }}>{title}</h2>
      {children}
    </section>
  );
}

function Table({ head, rows }: { head: [string, string]; rows: [string, string][] }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, overflow: "hidden" }}>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} style={{ ...cell, color: C.muted, fontWeight: 500, textAlign: "left", width: "40%" }}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([a, b]) => (
          <tr key={a}>
            <td style={{ ...cell, color: C.ink }}>{a}</td>
            <td style={cell}>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const cell: CSSProperties = { padding: "10px 14px", borderTop: `1px solid ${C.border}`, verticalAlign: "top" };
const btn = (primary: boolean): CSSProperties => ({
  color: primary ? "#FFFFFF" : C.ink,
  background: primary ? C.accent : "transparent",
  border: `1px solid ${C.borderHi}`,
  borderRadius: 9,
  padding: "8px 14px",
  textDecoration: "none",
  fontWeight: 600,
});
