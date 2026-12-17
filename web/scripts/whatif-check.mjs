// Checks the What-if panel end to end in headless Chromium:
//  1. API base pointing at a dead port -> the error message shows.
//  2. API base at the local server (scripts/whatif_dev.py, the real Lambda handler) -> loading
//     state, then the table matches the API's own JSON for the same request, and the chart draws.
//
//   npm run whatif:check
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API_PORT = 8791;
const must = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

async function withVite(apiBase, fn) {
  process.env.VITE_API_BASE = apiBase;
  const server = await createServer({ root, logLevel: "error", server: { port: 0, host: "127.0.0.1" } });
  await server.listen();
  try {
    await fn(server.resolvedUrls.local[0]);
  } finally {
    await server.close();
  }
}

async function openPanel(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${url}?replay&t=30&whatif`, { waitUntil: "load" });
  await page.waitForSelector("[data-testid='hud'][data-status='ready']", { timeout: 30_000 });
  await page.waitForFunction(() => document.querySelector("input[name='homes']")?.value !== "", null, { timeout: 10_000 });
  return { page, errors };
}

const api = spawn("python3", ["scripts/whatif_dev.py", String(API_PORT)], { cwd: root, stdio: ["ignore", "ignore", "pipe"] });
await new Promise((ok) => api.stderr.once("data", ok));
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
let code = 0;
try {
  await withVite("http://127.0.0.1:9", async (url) => {
    const { page } = await openPanel(browser, url);
    await page.click("text=Run");
    await page.waitForSelector("[data-testid='whatif-error']", { timeout: 30_000 });
    console.log("error state:", await page.innerText("[data-testid='whatif-error']"));
    await page.screenshot({ path: resolve(root, "shots/whatif-error.png") });
    await page.close();
  });

  await withVite(`http://127.0.0.1:${API_PORT}`, async (url) => {
    const { page, errors } = await openPanel(browser, url);
    const req = await page.evaluate(() =>
      Object.fromEntries(["tempC", "cutHours", "adoptionPct", "homes", "ratedKva", "seed"].map((k) => [k, Number(document.querySelector(`input[name='${k}']`).value)])),
    );
    console.log("form (from street12 scenario):", JSON.stringify(req));
    // Hold the request 3 s so the loading state is visible to the check.
    await page.route(`http://127.0.0.1:${API_PORT}/whatif`, async (route) => {
      console.log(`held ${route.request().method()} /whatif 3 s`);
      await new Promise((ok) => setTimeout(ok, 3000));
      await route.continue();
    });
    await page.click("text=Run");
    const loading = await page.waitForSelector("[data-testid='whatif'][data-status='loading'] [role='status']", { timeout: 10_000, state: "attached" });
    const sawLoading = await loading.innerText();
    await page.waitForSelector("[data-testid='whatif-table']", { timeout: 60_000 });
    await page.waitForTimeout(300);
    console.log("loading state seen:", sawLoading);

    const direct = await (await fetch(`http://127.0.0.1:${API_PORT}/whatif`, { method: "POST", body: JSON.stringify(req) })).json();
    const rows = await page.$$eval("[data-testid='whatif-table'] tbody tr", (trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.innerText.trim())));
    const keys = ["trips", "overloadMin100", "lossOfLifeMin", "peakPct", "maxWaitMin"];
    const digits = [0, 1, 2, 1, 0];
    for (const [w, ...cells] of rows) {
      const m = direct.policies[w]?.metrics;
      must(m, `no policy ${w} in the API response`);
      keys.forEach((k, i) => must(cells[i] === m[k].toFixed(digits[i]), `${w}.${k}: table ${cells[i]} != API ${m[k]}`));
      console.log(`${w.padEnd(12)} ${keys.map((k, i) => `${k} ${cells[i]}`).join(" · ")}`);
    }
    must(rows.length === 4, `expected 4 policies, got ${rows.length}`);
    const bars = await page.$$eval("[data-testid='whatif-chart'] .recharts-bar-rectangle", (els) => els.length);
    must(bars >= 4 * 5 - 5, `chart has ${bars} bars`); // zero-value bars may not draw
    console.log(`table matches the API; chart bars drawn: ${bars}`);
    await page.screenshot({ path: resolve(root, "shots/whatif-results.png") });
    must(!errors.length, `page errors: ${errors.join("; ")}`);
  });
} catch (e) {
  console.error(e);
  code = 1;
} finally {
  await browser.close();
  api.kill();
}
process.exit(code);
