import { test, expect, type Page } from "@playwright/test";
import { keepSession, loadAndMeasure } from "./helpers";

// Profit & loss and Upload now read the short copy of every day (day_slim, with the numbers the database worked out from the long part). Their text must be
// exactly what it is when every full day is loaded. Short: the page opened cold. Full: "Food variance, one day" is opened first (it reads every full day),
// then the page inside the app, where the full days are already in the store.
const PNL_MARKER = "What the sales leave after platform fees";
const UPLOAD_MARKER = "Drop the files of one outlet and day";
// Profit & loss dates: [name, month name, first day, last day]. The default (Today) has no data, so it proves nothing on its own.
const RANGES: [string, string, number, number][] = [
  ["2 to 29 Nov", "November", 2, 29],
  ["5 to 25 Oct", "October", 5, 25],
];

const mask = (t: string) =>
  t
    .split("\n")
    .map((x) => x.trim())
    .filter((x) => x.length > 1)
    .join("|")
    .replace(/ · [\d,]+ loaded/g, " · N loaded")
    .replace(/[\d,]+ outlet days loaded/g, "N outlet days loaded");

async function settled(page: Page, marker: string) {
  await page.waitForTimeout(400);
  await page.waitForFunction(
    (m) => {
      const t = document.body.innerText;
      return t.includes(m) && !t.includes("Loading your data") && !t.includes("Loading days") && !t.includes("Working out the figures") && !t.includes("Loading the days");
    },
    marker,
    { timeout: 200_000, polling: 100 },
  );
  await page.mouse.move(1, 1);
  await page.waitForTimeout(2500);
}
const text = (page: Page) => page.evaluate(() => (document.querySelector("main") ?? document.body).innerText).then(mask);
const go = (page: Page, path: string) => page.evaluate((p) => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push(p), path);

async function pick(page: Page, [, month, d1, d2]: [string, string, number, number]) {
  const prev = page.getByRole("button", { name: "Go to the Previous Month" });
  for (let i = 0; i < 5 && !(await prev.isVisible()); i++) {
    await page.getByRole("button", { name: /^Dates:/ }).click();
    await prev.waitFor({ state: "visible", timeout: 2500 }).catch(() => {});
  }
  const day = (n: number) => page.getByRole("button", { name: new RegExp(`${month} ${n}(st|nd|rd|th), 2026`) }).first();
  for (let i = 0; i < 8 && !(await day(d1).isVisible()); i++) await prev.click();
  await day(d1).click();
  await day(d2).click();
  await page.getByRole("button", { name: "Apply" }).click();
  await settled(page, PNL_MARKER);
}

async function collect(page: Page): Promise<Record<string, string>> {
  const out: Record<string, string> = { "pnl default": await text(page) };
  for (const r of RANGES) {
    await pick(page, r);
    out[`pnl ${r[0]}`] = await text(page);
  }
  await go(page, "/upload");
  await settled(page, UPLOAD_MARKER);
  out.upload = await text(page);
  return out;
}

test("Profit & loss and Upload: the same page from the short days as from every full day", async ({ browser }) => {
  test.setTimeout(900_000);
  const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  const stats = await loadAndMeasure(page, "/pnl", 150);
  expect(stats.drawnSec, "/pnl never drew").not.toBeNull();
  console.log(`/pnl opened cold: ${stats.drawnSec} s, ${stats.requests} requests, ${stats.mb} MB, datasets_light ${stats.byTable["datasets_light"] ?? 0}, day_slim ${stats.byTable["day_slim"] ?? 0}, failed ${stats.failed.length}`);
  await settled(page, PNL_MARKER);
  const short = await collect(page);

  const everyDay = await loadAndMeasure(page, "/variance/day", 300);
  expect(everyDay.drawnSec, "the page that reads every full day never drew, so there is nothing to compare with; the database may be busy, try again later").not.toBeNull();
  await go(page, "/pnl");
  await settled(page, PNL_MARKER);
  const full = await collect(page);

  await keepSession(context);
  await context.close();
  const problems: string[] = [];
  for (const k of Object.keys(short)) {
    expect(short[k].length, `${k}: the page had no content`).toBeGreaterThan(500);
    if (short[k] === full[k]) continue;
    const a = short[k].split("|");
    const b = full[k].split("|");
    const diffs: string[] = [];
    for (let i = 0; i < Math.max(a.length, b.length) && diffs.length < 12; i++) if (a[i] !== b[i]) diffs.push(`#${i} short=${JSON.stringify(a[i])} full=${JSON.stringify(b[i])}`);
    problems.push(`${k}: ${diffs.join("; ")}`);
  }
  expect(problems, "a page differs between the short days and every full day").toEqual([]);
});
