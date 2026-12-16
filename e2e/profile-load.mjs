// Prints where the time goes when a page loads: for each Supabase table, when its first request started, when its last one ended, how many, and how much data.
// Usage: node e2e/profile-load.mjs /sales/by-channel   (the app must be running; uses the saved session from `npm run e2e:login`). Read only.
import { chromium } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const path = process.argv[2] ?? "/sales/by-channel";
const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";

function installedChromium() {
  if (process.env.E2E_CHROMIUM) return process.env.E2E_CHROMIUM;
  const root = join(process.env.LOCALAPPDATA ?? "", "ms-playwright");
  if (!existsSync(root)) return undefined;
  const dirs = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const d of dirs) {
    const exe = join(root, d, "chrome-win64", "chrome.exe");
    if (existsSync(exe)) return exe;
  }
  return undefined;
}

const browser = await chromium.launch({ headless: true, executablePath: installedChromium() });
const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const t0 = Date.now();
const starts = new Map();
const rows = [];
page.on("request", (r) => starts.set(r, Date.now() - t0));
page.on("requestfinished", async (r) => {
  const m = /\/rest\/v1\/([a-z_]+)/.exec(r.url());
  if (!m) return;
  let size = 0;
  try {
    size = (await (await r.response()).body()).length;
  } catch {
    /* no body */
  }
  rows.push({ table: m[1], start: starts.get(r), end: Date.now() - t0, size });
});
await page.goto(base + path);
let drawn = null;
await page
  .waitForFunction(() => !document.body.innerText.includes("Loading your data") && document.body.innerText.length > 400, undefined, { timeout: 200_000, polling: 100 })
  .then(() => (drawn = Date.now() - t0))
  .catch(() => {});
await page.waitForTimeout(2500);

const by = {};
for (const r of rows) {
  const b = (by[r.table] ??= { first: Infinity, last: 0, n: 0, mb: 0 });
  b.first = Math.min(b.first, r.start);
  b.last = Math.max(b.last, r.end);
  b.n++;
  b.mb += r.size / 1048576;
}
console.log(`${path}: drawn at ${drawn === null ? "never" : (drawn / 1000).toFixed(1) + " s"}`);
console.table(Object.entries(by).map(([table, b]) => ({ table, firstStartSec: +(b.first / 1000).toFixed(1), lastEndSec: +(b.last / 1000).toFixed(1), requests: b.n, MB: +b.mb.toFixed(1) })).sort((a, b) => a.firstStartSec - b.firstStartSec));
await browser.close();
