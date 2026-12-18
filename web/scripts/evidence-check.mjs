// Evidence page check: the 30 % row comes first, every lead-table mean equals GET /evidence,
// and a failed request shows the error. Needs the dev server (npm run dev) on BASE_URL.
//   npm run evidence:check
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5173";
const api = (process.env.VITE_API_BASE ?? readFileSync(".env.development", "utf8").match(/^VITE_API_BASE=(.*)$/m)?.[1] ?? "").replace(/\/+$/, "");
const ev = await (await fetch(`${api}/evidence`)).json();
const DIGITS = { trips: 3, overloadMin100: 1, lossOfLifeMin: 2 };
const fail = (m) => {
  console.error("FAIL", m);
  process.exitCode = 1;
};

const b = await chromium.launch();
const p = await b.newPage();
await p.goto(`${BASE_URL}/?replay#evidence`);
await p.waitForSelector("[data-testid=evidence][data-status=ready]", { timeout: 30000 });
const src = await p.textContent("[data-testid=evidence-source]");
if (!src.includes("Simulated") || !src.includes(ev.studyId)) fail(`source line: ${src}`);
const firstRow = await p.getAttribute("[data-testid=evidence-by-trips] tbody tr:first-child", "data-adoption");
if (firstRow !== "30") fail(`first adoption row is ${firstRow}`);
const lead = ev.byAdoption["30"].table;
for (const [world, metrics] of Object.entries(lead)) {
  for (const [m, d] of Object.entries(DIGITS)) {
    const cell = await p.textContent(`[data-testid=evidence-lead-table] tr[data-world=${world}] td[data-metric=${m}] > span:first-child`);
    if (cell !== metrics[m].mean.toFixed(d)) fail(`${world} ${m}: page ${cell}, API ${metrics[m].mean}`);
  }
}
await p.route("**/evidence", (r) => r.abort());
await p.goto(`${BASE_URL}/?replay&x#evidence`);
await p.waitForSelector("[data-testid=evidence-error]", { timeout: 15000 });
await b.close();
console.log(process.exitCode ? "evidence check FAILED" : `evidence check passed (${ev.studyId}, 30 % row first, ${Object.keys(lead).length} policies match the API)`);
