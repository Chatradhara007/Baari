// Drives the interactions in headless Chromium and saves shots/ui-*.png:
// hover a house window, hover + click the TX (card), each camera preset, Free look drag,
// Reset, and Capture PNG (checks a PNG download happens). Exits non-zero on any failure.
//
//   npm run ui
import { mkdir, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const server = await createServer({ root, logLevel: "error", server: { port: 0, host: "127.0.0.1" } });
let browser;
let code = 0;
const shot = async (page, name) => {
  const out = resolve(root, `shots/ui-${name}.png`);
  await mkdir(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log(`shots/ui-${name}.png`);
};
const must = async (cond, msg) => {
  if (!(await cond)) throw new Error(msg);
};
try {
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?replay&debug&t=30&world=baari`, { waitUntil: "load" });
  await page.waitForSelector("body[data-street-ready='true'] canvas", { timeout: 30_000 });
  await page.waitForSelector("[data-testid='hud'][data-status='ready']", { timeout: 30_000 });
  await page.waitForTimeout(500);
  const project = (p) => page.evaluate(([x, y, z]) => window.__streetProject(x, y, z), p);
  const hoverAt = async (p) => {
    const [x, y] = await project(p);
    await page.mouse.move(x, y);
    await page.waitForTimeout(300);
  };

  // A lit window of B8 (north row), from the pane positions the street publishes.
  const pane = await page.evaluate(() => document.body.dataset.homePanes);
  await must(Number(pane) > 0, "no home panes");
  const [lx, ly] = await project([20, 6, 4.5]);
  await page.mouse.move(lx, ly);
  await page.waitForTimeout(300);
  await must(page.isVisible("[data-testid='hover-card']"), "no hover card on a house");
  console.log("hover:", (await page.innerText("[data-testid='hover-card']")).split("\n").slice(0, 3).join(" | "));
  await shot(page, "hover-house");

  for (const v of ["aerial", "tx"]) {
    await page.click(`[data-view='${v}']`);
    await page.waitForTimeout(1300);
    await shot(page, `view-${v}`);
  }

  // Transformer tank (Close TX view): hover, then click for the card.
  await hoverAt([22, 4.2, -2.2]);
  await must((await page.innerText("[data-testid='hover-card']")).includes("Transformer"), "TX hover not detected");
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(200);
  await must(page.isVisible("[data-testid='tx-card']"), "no TX card after click");
  console.log("tx card:", (await page.innerText("[data-testid='tx-card']")).replace(/\n/g, " | "));
  await shot(page, "tx-card");
  await page.mouse.move(5, 700);

  await page.click("[data-view='free']");
  await page.waitForTimeout(800);
  await page.mouse.move(900, 600);
  await page.mouse.down();
  await page.mouse.move(1500, 500, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  await shot(page, "view-free");
  await page.click("text=Reset");
  await page.waitForTimeout(1300);
  await shot(page, "view-reset");

  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("text=Capture PNG")]);
  const out = resolve(root, `shots/ui-capture.png`);
  await dl.saveAs(out);
  const size = (await stat(out)).size;
  console.log(`capture: ${dl.suggestedFilename()} -> shots/ui-capture.png (${size} bytes)`);
  await must(size > 10_000, "capture PNG is too small");
  if (errors.length) throw new Error(`Page errors:\n${errors.join("\n")}`);
} catch (err) {
  console.error(err);
  code = 1;
} finally {
  await browser?.close();
  await server.close();
}
process.exit(code);
