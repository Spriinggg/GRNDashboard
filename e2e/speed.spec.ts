import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { keepSession, loadAndMeasure, type LoadStats } from "./helpers";

// How long each page takes to draw, and what it asks Supabase for. Read only. Each page is opened in a fresh browser context (cold, nothing cached
// by the app), signed in with the saved session. The results are printed and written to e2e/results/speed.json.
// The dev server compiles a page the first time it is opened, so the first run of a page also includes that; run the file twice for steady numbers.
const SLIM_PAGES = ["/sales/by-channel", "/sales/by-outlet", "/sales"];
const OTHER_PAGES = ["/discipline", "/"]; // Dashboard reads every full day: the slow one

const results: LoadStats[] = [];
test.afterAll(() => {
  mkdirSync("e2e/results", { recursive: true });
  writeFileSync("e2e/results/speed.json", JSON.stringify(results, null, 2));
  console.table(results.map((r) => ({ page: r.page, drawnSec: r.drawnSec, requests: r.requests, MB: r.mb, failed: r.failed.length, light: r.byTable["datasets_light"] ?? 0, slim: r.byTable["day_slim"] ?? 0, summary: r.byTable["day_summary"] ?? 0 })));
});

for (const path of [...SLIM_PAGES, ...OTHER_PAGES]) {
  test(`speed ${path}`, async ({ browser }) => {
    const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const stats = await loadAndMeasure(page, path);
    results.push(stats);
    await keepSession(context);
    await context.close();

    expect(stats.drawnSec, "the page never drew").not.toBeNull();
    expect(stats.failed, "requests that failed").toEqual([]);
    expect(stats.consoleErrors, "load errors in the console").toEqual([]);
    if (SLIM_PAGES.includes(path)) {
      expect(stats.drawnSec!).toBeLessThan(30);
      expect(stats.byTable["datasets_light"] ?? 0, "a slim page should read only the first week of full days").toBeLessThan(20);
    }
  });
}
