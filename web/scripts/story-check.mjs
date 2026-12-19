// Plays the guided story end to end in headless Chromium and saves one screenshot per step:
//   npm run story  ->  shots/story-1.png .. shots/story-5.png
// Checks: every step is reached, the "today" step shows the trip, the last step names both
// outcomes. Exits non-zero on a page error or a step that never arrives.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const server = await createServer({ root, logLevel: "error", server: { port: 0, host: "127.0.0.1" } });
let browser;
let code = 0;
const must = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
try {
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/evidence|Failed to load resource/i.test(m.text()) && errors.push(m.text()));
  await page.goto(`${url}?replay`, { waitUntil: "load" });
  await page.waitForSelector("body[data-street-ready='true'] canvas", { timeout: 30_000 });
  // The landing screen comes first: screenshot it, then start the story.
  await page.waitForSelector("[data-testid='intro-start']:not([disabled])", { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: resolve(root, "shots/story-0-intro.png") });
  console.log(`intro: ${(await page.innerText("[data-testid='intro']")).split("\n").slice(0, 4).join(" | ")}`);
  await page.click("[data-testid='intro-start']");
  const shot = async (k) => {
    // Read first: a screenshot under software rendering takes seconds while the story moves on.
    const caption = (await page.innerText("[data-testid='story']")).split("\n").slice(0, 2).join(" | ");
    const meter = (await page.innerText("[data-testid='meter']")).replace(/\n/g, " · ");
    await page.screenshot({ path: resolve(root, `shots/story-${k}.png`) });
    console.log(`step ${k}: ${caption}\n         meter: ${meter}`);
  };
  for (let k = 0; k < 5; k++) {
    await page.waitForSelector(`[data-testid='story'][data-step='${k}']`, { timeout: 400_000 });
    if (k === 2) {
      await page.waitForFunction(() => /TRIPPED/.test(document.querySelector("[data-testid='meter']")?.textContent ?? ""), null, { timeout: 120_000 });
      await page.waitForTimeout(800);
    } else if (k === 3) {
      await page.waitForFunction(() => /heating: [1-9]/.test(document.querySelector("[data-testid='meter']")?.textContent ?? ""), null, { timeout: 120_000 });
      await page.waitForTimeout(4000);
    } else await page.waitForTimeout(k === 1 ? 2500 : 1500);
    await shot(k + 1);
  }
  const last = await page.innerText("[data-testid='story']");
  must(/everyone at once/.test(last) && /Baari/.test(last), "last step does not name both outcomes");
  if (errors.length) throw new Error(`Page errors:\n${errors.join("\n")}`);
} catch (err) {
  console.error(err);
  code = 1;
} finally {
  await browser?.close();
  await server.close();
  process.exit(code);
}
