import { test, expect, type Page } from "@playwright/test";
import { keepSession, loadAndMeasure } from "./helpers";

// Anomaly variance reads only the days of the dates picked (and two weeks either side, because one rule looks 14 days). Its text must be exactly what it was when every day was loaded.
// Range: opened cold on the page. Full: the P&L page is opened first (it reads every day), then Anomaly variance inside the app.
// Each range: [name, how many months back from December in the calendar, month name, first day, last day]. Mid-month ends, so the two weeks either side matter.
const RANGES: [string, number, string, number, number][] = [
  ["2 to 29 Nov", 1, "November", 2, 29],
  ["5 to 25 Oct", 2, "October", 5, 25],
  ["3 to 20 Sep", 3, "September", 3, 20],
];
const NAMES = RANGES.map((r) => r[0]);

async function settled(page: Page) {
  await page.waitForTimeout(400);
  // The page itself is on screen (its own subtitle, not just the sidebar link) and nothing is loading.
  await page.waitForFunction(
    () => {
      const t = document.body.innerText;
      return t.includes("Counts that look like data entry mistakes") && !t.includes("Loading the days for these dates") && !t.includes("Loading your data");
    },
    undefined,
    { timeout: 150_000, polling: 100 },
  );
  await page.mouse.move(1, 1); // a mouse left over a chart would show its tooltip in the text
  await page.waitForTimeout(1500);
}

// The text of the main area without the clock digits. Counts of how many days are loaded right now differ on purpose, so they are masked.
async function pageText(page: Page): Promise<string> {
  const t = await page.evaluate(() => (document.querySelector("main") ?? document.body).innerText);
  return t
    .split("\n")
    .map((x) => x.trim())
    .filter((x) => x.length > 1)
    .join("|")
    .replace(/ · [\d,]+ loaded/g, " · N loaded")
    .replace(/[\d,]+ outlet days are loaded/g, "N outlet days are loaded");
}

async function pick(page: Page, [, , month, d1, d2]: [string, number, string, number, number]) {
  const prev = page.getByRole("button", { name: "Go to the Previous Month" });
  for (let i = 0; i < 5 && !(await prev.isVisible()); i++) {
    await page.getByRole("button", { name: /^Days:/ }).click();
    await prev.waitFor({ state: "visible", timeout: 2500 }).catch(() => {});
  }
  const day = (n: number) => page.getByRole("button", { name: new RegExp(`${month} ${n}(st|nd|rd|th), 2026`) }).first();
  // The calendar opens on the month of the dates picked last (December at first) and the ranges go back in time, so go back until the first day is on screen.
  for (let i = 0; i < 8 && !(await day(d1).isVisible()); i++) await prev.click();
  await day(d1).click();
  await day(d2).click();
  await page.getByRole("button", { name: "Apply" }).click();
  await settled(page);
}

test("Anomaly variance: the same page from the dates picked as from every day", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  const stats = await loadAndMeasure(page, "/variance/anomalies", 150);
  expect(stats.drawnSec, "Anomaly variance never drew").not.toBeNull();
  expect(stats.failed).toEqual([]);
  console.log(`Anomaly variance opened cold: ${stats.drawnSec} s, ${stats.requests} requests, ${stats.mb} MB, datasets_light ${stats.byTable["datasets_light"] ?? 0}`);
  await settled(page);
  const range: Record<string, string> = { default: await pageText(page) };
  const times: Record<string, number> = {};
  for (const r of RANGES) {
    const p = r[0];
    const t0 = Date.now();
    await pick(page, r);
    times[p] = +((Date.now() - t0) / 1000).toFixed(1);
    range[p] = await pageText(page);
  }
  console.log("Time to show each set of dates (s):", JSON.stringify(times));

  await loadAndMeasure(page, "/variance/day", 240);
  await page.evaluate(() => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push("/variance/anomalies"));
  await page.waitForFunction(() => document.body.innerText.includes("Counts that look like data entry mistakes") && !document.body.innerText.includes("Loading your data"), undefined, { timeout: 60_000, polling: 100 });
  await settled(page);
  const full: Record<string, string> = { default: await pageText(page) };
  for (const r of RANGES) {
    const p = r[0];
    await pick(page, r);
    full[p] = await pageText(page);
  }

  await keepSession(context);
  await context.close();
  const problems: string[] = [];
  for (const k of ["default", ...NAMES]) {
    if (k !== "default") expect(range[k].length, `${k}: the page had no content`).toBeGreaterThan(800); // the default dates (today) have no flagged counts
    if (range[k] !== full[k]) {
      const a = range[k].split("|");
      const b = full[k].split("|");
      const diffs: string[] = [];
      for (let i = 0; i < Math.max(a.length, b.length) && diffs.length < 12; i++) if (a[i] !== b[i]) diffs.push(`#${i} range=${JSON.stringify(a[i])} full=${JSON.stringify(b[i])}`);
      problems.push(`${k}: ${diffs.join("; ")}`);
    }
  }
  expect(problems, "Anomaly variance text differs between the dates picked and every day").toEqual([]);
});
