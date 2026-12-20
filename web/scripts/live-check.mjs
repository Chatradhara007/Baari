// End-to-end check of the live feed against the local stand-in (scripts/api_dev.mjs), in
// headless Chromium. Saves shots/live-*.png. Exits non-zero on any failure.
//  1. No run active: no frame within 3 s -> Replay badge, street12 replay plays.
//  2. Go live: POST /live/start -> run status on baari/run/{runId}/status -> frames -> LIVE;
//     the TX card and HUD follow live frames; the test stand-in "real" home gets a pin.
//  3. A second page opened while another run is going: stays on the replay, and a plain visit
//     still opens on the landing.
//
//   npm run live:check
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [HTTP, MQTT] = [8795, 8796];
const REAL = "tg-devtest";
const must = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const api = spawn("node", ["scripts/api_dev.mjs", "--port", String(HTTP), "--mqtt-port", String(MQTT), "--real-home", REAL], {
  cwd: root,
  env: { ...process.env, BAARI_DEV_TICK_S: "0.25" },
  stdio: ["ignore", "pipe", "inherit"],
});
await new Promise((ok) => api.stdout.once("data", ok));
api.stdout.on("data", (d) => process.stdout.write(`  [api] ${d}`));

process.env.VITE_API_BASE = `http://127.0.0.1:${HTTP}`;
const vite = await createServer({ root, logLevel: "error", server: { port: 0, host: "127.0.0.1" } });
await vite.listen();
const url = vite.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
let code = 0;
// `?explore` skips the landing so the feed badge and Go live button show.
const open = async (query = "?explore") => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const t0 = Date.now();
  await page.goto(url + query, { waitUntil: "load" });
  return { page, errors, t0 };
};
try {
  // 1. Fallback.
  const a = await open();
  await a.page.waitForSelector("[data-testid='feed'][data-mode='replay'] [data-testid='replay-badge']", { timeout: 15_000 });
  const fellBackAfter = (Date.now() - a.t0) / 1000;
  await a.page.waitForSelector("[data-testid='hud'][data-status='ready']");
  console.log(`1. replay badge after ${fellBackAfter.toFixed(1)} s: ${await a.page.innerText("[data-testid='feed']")}`);
  must(fellBackAfter >= 2.5, "fell back before the 3 s window");
  await a.page.screenshot({ path: resolve(root, "shots/live-replay-fallback.png") });

  // 2. Go live.
  await a.page.click("text=Go live");
  await a.page.waitForSelector("[data-testid='run-status']", { timeout: 15_000 });
  await a.page.waitForSelector("[data-testid='feed'][data-mode='live']", { timeout: 15_000 });
  await a.page.waitForFunction(() => /restoring [1-9]/.test(document.querySelector("[data-testid='run-status']")?.textContent ?? ""), null, { timeout: 20_000 });
  const tA = await a.page.evaluate(() => document.querySelector("canvas")?.parentElement?.parentElement?.dataset.simMin ?? "");
  await a.page.waitForTimeout(1500);
  const feedText = await a.page.innerText("[data-testid='feed']");
  const hud = await a.page.innerText("[data-testid='hud']");
  console.log(`2. ${feedText.replace(/\n/g, " ")}`);
  console.log(`   HUD: ${hud.replace(/\n/g, " | ")}`);
  must(/LIVE · r-/.test(feedText), "feed badge is not LIVE with a runId");
  must(/simulated/.test(hud) && /Power|Tripped/.test(hud), "HUD is not following the live run");
  const pin = await a.page.waitForSelector(".label-real", { timeout: 10_000 });
  const pinText = await pin.innerText();
  console.log(`   pin: ${pinText}`);
  must(pinText.includes(REAL), "no pin for the real home");
  // TX card from live frames.
  await a.page.click("[data-view='tx']");
  await a.page.waitForTimeout(1200);
  const [x, y] = await a.page.evaluate(() => window.__streetProject(22, 4.2, -2.2));
  await a.page.mouse.move(x, y);
  await a.page.waitForTimeout(300);
  await a.page.mouse.down();
  await a.page.mouse.up();
  await a.page.waitForSelector("[data-testid='tx-card']");
  console.log(`   TX card: ${(await a.page.innerText("[data-testid='tx-card']")).split("\n").slice(2, 7).join(" | ")}`);
  await a.page.click("[data-view='hero']");
  await a.page.waitForTimeout(1200);
  await a.page.screenshot({ path: resolve(root, "shots/live-running.png") });
  must(!a.errors.length, `page errors: ${a.errors.join("; ")}`);
  await a.page.close(); // one software-rendered page at a time

  // 3. A run already going (started by someone else on the API), then a new page: it must not be
  //    pulled into that run; it falls back to the replay so its own landing and story still play.
  const res = await fetch(`http://127.0.0.1:${HTTP}/live/start`, { method: "POST", body: JSON.stringify({ overrides: { homes: 12, ratedKva: 15 } }) });
  console.log(`3. started ${(await res.json()).runId} directly`);
  await new Promise((ok) => setTimeout(ok, 1500));
  const b = await open();
  b.page.on("console", (m) => console.log(`   [page] ${m.text()}`));
  await b.page.waitForSelector("[data-testid='feed'][data-mode='replay']", { timeout: 30_000 }).catch(async (e) => {
    console.log(`   feed: ${await b.page.innerText("[data-testid='feed']").catch(() => "?")}`);
    throw e;
  });
  console.log("   new page stayed on the replay while another run was live");
  await b.page.close();
  const c = await open("");
  await c.page.waitForSelector("[data-landing-window]", { timeout: 15_000 });
  await c.page.waitForTimeout(4000);
  must(await c.page.$("[data-landing-window]"), "the landing went away while another run was live");
  console.log("   a plain visit kept its landing");
  void tA;
} catch (e) {
  console.error(e);
  code = 1;
} finally {
  await browser.close();
  await vite.close();
  api.kill();
}
process.exit(code);
