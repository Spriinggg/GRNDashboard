import { test, expect, type Page } from "@playwright/test";
import { keepSession, loadAndMeasure } from "./helpers";

// The Dashboard now reads only the days of the dates picked (and the dates before them). Its cards must show exactly what they showed when every day was loaded.
// Range: the Dashboard is opened cold, so only the latest week, each outlet's latest day and the dates picked are in. Full: the P&L page is opened first (it reads
// every day), then the Dashboard is opened inside the app, so it works from every day. The text of the Dashboard must be identical for each set of dates.
const PRESETS = ["Today", "Last 7 days", "Month to date", "Nov"];

async function settled(page: Page) {
  await page.waitForTimeout(400);
  await page.waitForFunction(
    () => {
      const t = document.body.innerText;
      return !t.includes("Loading the days for these dates") && !t.includes("Loading your data") && !t.includes("Loading item sales") && !t.includes("Reading the last upload");
    },
    undefined,
    { timeout: 120_000, polling: 100 },
  );
  await page.waitForTimeout(1500); // the charts finish drawing
}

// The text of the main area, one line per element, without the clock digits. The footer says how many days are loaded right now ("313 loaded" or "15,923 loaded"):
// that count differs on purpose, so it is left out; every figure on a card must still be identical.
async function dashboardText(page: Page): Promise<string> {
  const t = await page.evaluate(() => (document.querySelector("main") ?? document.body).innerText);
  return t.split("\n").map((x) => x.trim()).filter((x) => x.length > 1).join("|").replace(/ · [\d,]+ loaded/, " · N loaded");
}

async function pick(page: Page, preset: string) {
  await page.getByRole("button", { name: preset, exact: true }).click();
  await settled(page);
}

test("Dashboard: the same cards from the dates picked as from every day", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  // Range: opened cold on the Dashboard.
  const stats = await loadAndMeasure(page, "/", 120);
  expect(stats.drawnSec, "the Dashboard never drew").not.toBeNull();
  expect(stats.failed).toEqual([]);
  console.log(`Dashboard opened cold: ${stats.drawnSec} s, ${stats.requests} requests, ${stats.mb} MB, datasets_light ${stats.byTable["datasets_light"] ?? 0}`);
  await settled(page);
  const range: Record<string, string> = {};
  const times: Record<string, number> = {};
  for (const p of PRESETS) {
    const t0 = Date.now();
    await pick(page, p);
    times[p] = +((Date.now() - t0) / 1000).toFixed(1);
    range[p] = await dashboardText(page);
  }
  console.log("Time to show each set of dates (s):", JSON.stringify(times));

  // Full: every day loaded through the P&L page, then the Dashboard inside the app.
  await loadAndMeasure(page, "/variance/day", 240);
  await page.evaluate(() => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push("/"));
  await page.waitForFunction(() => document.body.innerText.includes("Item sales") && !document.body.innerText.includes("Loading your data"), undefined, { timeout: 60_000, polling: 100 });
  await settled(page);
  const full: Record<string, string> = {};
  for (const p of PRESETS) {
    await pick(page, p);
    full[p] = await dashboardText(page);
  }

  await keepSession(context);
  const problems: string[] = [];
  for (const p of PRESETS) {
    expect(range[p].length, `${p}: the Dashboard had no content`).toBeGreaterThan(1500);
    if (range[p] !== full[p]) {
      // Say exactly which pieces of text differ, not the whole page.
      const a = range[p].split("|");
      const b = full[p].split("|");
      const diffs: string[] = [];
      for (let i = 0; i < Math.max(a.length, b.length) && diffs.length < 12; i++) if (a[i] !== b[i]) diffs.push(`#${i} range=${JSON.stringify(a[i])} full=${JSON.stringify(b[i])}`);
      problems.push(`${p}: ${diffs.join("; ")}`);
    }
  }
  await context.close();
  expect(problems, "Dashboard text differs between the dates picked and every day").toEqual([]);
});
