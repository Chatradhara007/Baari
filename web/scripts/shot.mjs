// Starts the Vite dev server, opens the street at 1920x1080 in headless Chromium, waits for the
// first frames and the telemetry, checks the render budget, and saves screenshots.
//
//   npm run shot                 -> shots/hero.png (plan camera, t = 30, baari)
//   npm run shots                -> the four lighting states (lane camera), see STATES
//   npm run shots:engine         -> street12: uncontrolled trip and Baari peak (hero camera, TX card)
//   SHOT_OUT=... SHOT_QUERY="cam=px,py,pz,tx,ty,tz&t=30&world=uncontrolled&bright" npm run shot
//
// Exits non-zero on any page error, a failed telemetry load, or an over-budget render.
import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LANE_CAM = "cam=-8,13,-2,26,2,1";

/** The four states asked for, from the down-the-lane camera. */
const STATES = [
  { out: "shots/state-normal.png", query: `${LANE_CAM}&t=-1.5` },
  { out: "shots/state-cut.png", query: `${LANE_CAM}&t=-0.5` },
  { out: "shots/state-baari-restore.png", query: `${LANE_CAM}&t=30&world=baari` },
  // Play the uncontrolled ("Today") world into its trip and catch the spark burst.
  // tripfx holds the effect 0.1 s after the trip (spark + flash), so the shot is repeatable.
  { out: "shots/state-today-tripped.png", query: `${LANE_CAM}&t=1.3&world=uncontrolled&play&tripfx=0.1`, waitForTrip: 300 },
  { out: "shots/state-today-blackout.png", query: `${LANE_CAM}&t=1.3&world=uncontrolled&play`, waitForTrip: 2500 },
];

/**
 * Engine check on the 12-home street (public/mock/street12.json), hero camera, TX card open:
 * uncontrolled at its trip, Baari at its peak load. Times come from the recording itself.
 */
async function engineJobs() {
  const rec = JSON.parse(await readFile(resolve(root, "public/mock/street12.json"), "utf8"));
  const trip = rec.events.find((e) => e.world === "uncontrolled" && e.type === "trip");
  const baari = rec.telemetry.filter((f) => f.world === "baari");
  const peak = baari.reduce((a, b) => (b.loadPct > a.loadPct ? b : a));
  const baariTrips = rec.events.filter((e) => e.world === "baari" && e.type === "trip").length;
  console.log(`street12: uncontrolled trip at ${trip?.simMin.toFixed(2)} min; baari peak ${peak.loadPct}% at ${peak.simMin} min, ${baariTrips} trips`);
  return [
    { out: "shots/engine-uncontrolled-trip.png", query: `t=${Math.max(0, trip.simMin - 0.5)}&world=uncontrolled&play&tripfx=0.1&txcard`, waitForTrip: 300 },
    { out: "shots/engine-uncontrolled-after.png", query: `t=${trip.simMin + 1}&world=uncontrolled&txcard` },
    { out: "shots/engine-baari-peak.png", query: `t=${peak.simMin}&world=baari&txcard` },
  ];
}

const jobs =
  process.env.SHOT_SET === "states"
    ? STATES
    : process.env.SHOT_SET === "engine"
      ? await engineJobs()
      : [{ out: process.env.SHOT_OUT ?? "shots/hero.png", query: process.env.SHOT_QUERY ?? "t=30" }];

// Budget (docs/3d-plan.md): < 150 draw calls for the scene, < 150k triangles per street.
// Post-processing adds full-screen passes (2 triangles each), counted separately below.
const BUDGET_CALLS = 150;
const BUDGET_TRIS = 150_000;

const server = await createServer({ root, logLevel: "error", server: { port: 0, host: "127.0.0.1" } });
let browser;
let code = 0;
try {
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("Vite server has no local URL");
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });

  for (const job of jobs) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

    await page.goto(`${url}?replay&${job.query}`, { waitUntil: "load" });
    await page.waitForSelector("body[data-street-ready='true'] canvas", { timeout: 30_000 });
    await page.waitForSelector("[data-testid='hud']:is([data-status='ready'], [data-status='error'])", { timeout: 30_000 });
    const hudStatus = await page.getAttribute("[data-testid='hud']", "data-status");
    if (hudStatus !== "ready") errors.push(`telemetry did not load: ${await page.innerText("[data-testid='hud']")}`);
    if (job.waitForTrip) {
      await page.waitForSelector("body[data-trip]", { timeout: 30_000 });
      await page.waitForTimeout(job.waitForTrip);
    } else {
      await page.waitForTimeout(600); // let tweens settle
    }

    const info = await page.evaluate(() => ({
      calls: Number(document.body.dataset.drawCalls),
      triangles: Number(document.body.dataset.triangles),
    }));
    const trip = await page.evaluate(() => document.body.dataset.trip ?? null);
    console.log(`${job.out}: ${info.calls} draw calls, ${info.triangles} triangles (all passes)${trip ? `, trip seen at t ${Number(trip).toFixed(2)}` : ""}`);
    if (!(info.calls <= BUDGET_CALLS)) errors.push(`over budget: ${info.calls} draw calls > ${BUDGET_CALLS}`);
    if (!(info.triangles <= BUDGET_TRIS)) errors.push(`over budget: ${info.triangles} triangles > ${BUDGET_TRIS}`);
    if (errors.length) throw new Error(`Page errors (${job.out}):\n${errors.join("\n")}`);

    const out = resolve(root, job.out);
    await mkdir(dirname(out), { recursive: true });
    await page.screenshot({ path: out });
    await page.close();
  }
} catch (err) {
  console.error(err);
  code = 1;
} finally {
  await browser?.close();
  await server.close();
}
process.exit(code);
