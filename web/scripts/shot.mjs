// Starts the Vite dev server, opens the street at 1920x1080 in headless Chromium,
// waits for the first frames, and saves shots/hero.png. Exits non-zero on any failure.
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "shots/hero.png");

const server = await createServer({ root, logLevel: "error", server: { port: 0, host: "127.0.0.1" } });
let browser;
let code = 0;
try {
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("Vite server has no local URL");

  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto(url, { waitUntil: "load" });
  await page.waitForSelector("body[data-street-ready='true'] canvas", { timeout: 30_000 });
  await page.waitForSelector("[data-testid='hud']:is([data-status='ready'], [data-status='error'])", { timeout: 30_000 });
  const hudStatus = await page.getAttribute("[data-testid='hud']", "data-status");
  if (hudStatus !== "ready") errors.push(`telemetry did not load: ${await page.innerText("[data-testid='hud']")}`);
  if (errors.length) throw new Error(`Page errors:\n${errors.join("\n")}`);

  await mkdir(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log(`saved ${out}`);
} catch (err) {
  console.error(err);
  code = 1;
} finally {
  await browser?.close();
  await server.close();
}
process.exit(code);
