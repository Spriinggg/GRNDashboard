import { test, expect, type Page } from "@playwright/test";
import { keepSession, loadAndMeasure } from "./helpers";

// A person who opens a Sales page first (it reads only the short copy of every day) and then goes to the Dashboard must see the same Dashboard as a person who
// opens the Dashboard first: the Dashboard asks for the latest week and each outlet's latest day itself. Both routes are compared for two sets of dates.
const PRESETS = ["Today", "Nov"];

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
  await page.waitForTimeout(1500);
}

async function dashboardText(page: Page): Promise<string> {
  const t = await page.evaluate(() => (document.querySelector("main") ?? document.body).innerText);
  return t.split("\n").map((x) => x.trim()).filter((x) => x.length > 1).join("|").replace(/ · [\d,]+ loaded/, " · N loaded");
}

async function textsFor(page: Page): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const p of PRESETS) {
    await page.getByRole("button", { name: p, exact: true }).click();
    await settled(page);
    out[p] = await dashboardText(page);
  }
  return out;
}

test("Dashboard reached from a Sales page shows the same as the Dashboard opened first", async ({ browser }) => {
  const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  const direct = await loadAndMeasure(page, "/", 120);
  expect(direct.drawnSec).not.toBeNull();
  await settled(page);
  const first = await textsFor(page);

  const sales = await loadAndMeasure(page, "/sales/by-channel", 120);
  expect(sales.drawnSec).not.toBeNull();
  const t0 = Date.now();
  await page.evaluate(() => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push("/"));
  await page.waitForFunction(() => document.body.innerText.includes("Item sales") && !document.body.innerText.includes("Loading your data"), undefined, { timeout: 90_000, polling: 100 });
  await settled(page);
  console.log(`Sales page to Dashboard: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const viaSales = await textsFor(page);

  await keepSession(context);
  await context.close();
  for (const p of PRESETS) {
    expect(first[p].length, `${p}: the Dashboard had no content`).toBeGreaterThan(1500);
    expect(viaSales[p], `Dashboard text differs for ${p}`).toBe(first[p]);
  }
});
