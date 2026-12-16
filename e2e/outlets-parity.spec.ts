import { test, expect, type Page } from "@playwright/test";
import { keepSession, loadAndMeasure } from "./helpers";

// Outlets reads only the days of the dates picked. The page, and the card of an outlet, must read exactly as they did when every day was loaded.
// Range: opened cold on the page. Full: "Food variance, one day" is opened first (it reads every full day), then Outlets inside the app.
// The ranges go back in time from the default (the 30 days to the newest saved day, 1 to 30 Nov): [name, month name, first day, last day].
const RANGES: [string, string, number, number][] = [
  ["3 to 5 Nov", "November", 3, 5], // fewer than seven days, so the card looks at days outside the dates
  ["5 to 25 Oct", "October", 5, 25],
];
const NAMES = ["default", ...RANGES.map((r) => r[0])];

async function settled(page: Page) {
  await page.waitForTimeout(400);
  await page.waitForFunction(
    () => {
      const t = document.body.innerText;
      return t.includes("HQ outlets") && t.includes("Which days are worse") && !t.includes("Loading the days for these dates") && !t.includes("Loading your data");
    },
    undefined,
    { timeout: 150_000, polling: 100 },
  );
  await page.mouse.move(1, 1);
  await page.waitForTimeout(1500);
}

const mask = (t: string) =>
  t
    .split("\n")
    .map((x) => x.trim())
    .filter((x) => x.length > 1)
    .join("|")
    .replace(/ · [\d,]+ loaded/g, " · N loaded");

const pageText = (page: Page) => page.evaluate(() => (document.querySelector("main") ?? document.body).innerText).then(mask);

// The card of the first outlet in the table, once the days of that outlet are in.
async function cardText(page: Page): Promise<string> {
  const first = page.getByRole("button", { name: /^Open / }).first();
  const name = (await first.getAttribute("aria-label")) ?? "";
  await first.click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible", timeout: 20_000 });
  await page.waitForFunction(() => !(document.querySelector('[role="dialog"]') as HTMLElement | null)?.innerText.includes("Loading"), undefined, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(2500); // the days of the outlet arrive, then the week and the week to date are drawn
  const text = mask(await dialog.innerText());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  return `${name}::${text}`;
}

async function pick(page: Page, [, month, d1, d2]: [string, string, number, number]) {
  const prev = page.getByRole("button", { name: "Go to the Previous Month" });
  for (let i = 0; i < 5 && !(await prev.isVisible()); i++) {
    await page.getByRole("button", { name: /^Days:/ }).click();
    await prev.waitFor({ state: "visible", timeout: 2500 }).catch(() => {});
  }
  const day = (n: number) => page.getByRole("button", { name: new RegExp(`${month} ${n}(st|nd|rd|th), 2026`) }).first();
  for (let i = 0; i < 8 && !(await day(d1).isVisible()); i++) await prev.click();
  await day(d1).click();
  await day(d2).click();
  await page.getByRole("button", { name: "Apply" }).click();
  await settled(page);
}

async function collect(page: Page, first: boolean): Promise<Record<string, { page: string; card: string }>> {
  const out: Record<string, { page: string; card: string }> = {};
  out.default = { page: await pageText(page), card: await cardText(page) };
  for (const r of RANGES) {
    const t0 = Date.now();
    await pick(page, r);
    if (first) console.log(`${r[0]}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    out[r[0]] = { page: await pageText(page), card: await cardText(page) };
  }
  return out;
}

test("Outlets: the same page and card from the dates picked as from every day", async ({ browser }) => {
  test.setTimeout(540_000); // two passes over three sets of dates, one of them after every day is loaded
  const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  const stats = await loadAndMeasure(page, "/outlets", 150);
  expect(stats.drawnSec, "Outlets never drew").not.toBeNull();
  // A read that hits the database's 8 second limit (HTTP 500) is asked again in smaller pieces by the app and the page still draws, so it is reported, not failed:
  // what matters here is that the page text below is identical.
  expect(stats.failed.length, "too many failed requests").toBeLessThan(6);
  console.log(`Outlets opened cold: ${stats.drawnSec} s, ${stats.requests} requests, ${stats.mb} MB, datasets_light ${stats.byTable["datasets_light"] ?? 0}, failed and asked again ${stats.failed.length}`);
  await settled(page);
  const range = await collect(page, true);

  const everyDay = await loadAndMeasure(page, "/variance/day", 300);
  expect(everyDay.drawnSec, "P&L (every day) never drew, so there is nothing to compare with; the database may be busy, try again later").not.toBeNull();
  await page.evaluate(() => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push("/outlets"));
  await settled(page);
  const full = await collect(page, false);

  await keepSession(context);
  await context.close();
  if (process.env.E2E_DUMP) (await import("node:fs")).writeFileSync("e2e/results/outlets-dump.json", JSON.stringify({ range, full }, null, 1));
  const problems: string[] = [];
  for (const k of NAMES) {
    expect(range[k].page.length, `${k}: the page had no content`).toBeGreaterThan(800);
    for (const part of ["page", "card"] as const) {
      if (range[k][part] === full[k][part]) continue;
      const a = range[k][part].split("|");
      const b = full[k][part].split("|");
      const diffs: string[] = [];
      for (let i = 0; i < Math.max(a.length, b.length) && diffs.length < 10; i++) if (a[i] !== b[i]) diffs.push(`#${i} range=${JSON.stringify(a[i])} full=${JSON.stringify(b[i])}`);
      problems.push(`${k} ${part}: ${diffs.join("; ")}`);
    }
  }
  expect(problems, "Outlets differs between the dates picked and every day").toEqual([]);
});
