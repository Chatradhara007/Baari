// Drives the model street lab (#lab) end to end against a dev server and a /whatif API:
//   npm run api (or python3 scripts/whatif_dev.py) ; VITE_API_BASE=http://127.0.0.1:8787 npx vite --port 5199
//   LAB_URL=http://localhost:5199 node scripts/lab-check.mjs
// Cut, restore, unplug the pole unit, and check the page shows what the engine returned.
import { chromium } from "playwright";

const URL = (process.env.LAB_URL ?? "http://localhost:5199") + "/#lab";
const launch = process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {};
const browser = await chromium.launch(launch);
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const fail = (msg) => {
  console.error("FAIL", msg);
  process.exitCode = 1;
};
try {
  await page.goto(URL);
  await page.click("[data-testid=lab-cut]");
  await page.waitForSelector("[data-testid=lab-restore]:not([disabled])", { timeout: 30_000 });
  await page.click("[data-testid=lab-restore]");
  await page.waitForTimeout(2500);
  if (!/Power back · minute \d+/.test((await page.textContent("[data-testid=lab-clock]")) ?? "")) fail("clock did not start");
  const results = (await page.textContent("[data-testid=lab-results]")) ?? "";
  if (!results.includes("Trips") || !results.includes("Fallback only")) fail("results table missing");
  await page.click("[data-testid=lab-unplug]");
  await page.waitForSelector("[data-testid=lab-plug]", { timeout: 30_000 });
  await page.waitForTimeout(3000);
  const log = (await page.textContent("[data-testid=lab-events]")) ?? "";
  if (!log.includes("heartbeat lost")) fail("no heartbeat_lost event in the log after unplugging");
  if (errors.length) fail(errors.join("; "));
  if (!process.exitCode) console.log("lab ok");
} finally {
  await browser.close();
}
