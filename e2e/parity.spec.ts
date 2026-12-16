import { test, expect } from "@playwright/test";
import { keepSession, loadAndMeasure, mainText, pickYearToDate } from "./helpers";

// The Sales pages must show exactly the same figures from the short copy of the days (day_slim) as from the full days.
// Slim: the page is opened cold, so it reads only the short copy. Full: the Dashboard is opened first (it reads every full day), then the Sales page
// is opened inside the app, so it works from the full days. The text of the page, Year to date, must be identical.
for (const path of ["/sales/by-channel", "/sales/by-outlet"]) {
  test(`same figures, slim and full: ${path}`, async ({ browser }) => {
    const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();

    const slimStats = await loadAndMeasure(page, path);
    expect(slimStats.drawnSec).not.toBeNull();
    expect(slimStats.byTable["datasets_light"] ?? 0).toBeLessThan(20); // really the short copy
    await pickYearToDate(page);
    const slim = await mainText(page);
    expect(slim.length).toBeGreaterThan(1000);

    // Full days: open the Dashboard (all full days), then move to the Sales page without reloading.
    await loadAndMeasure(page, "/", 240);
    await page.evaluate((p) => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push(p), path);
    await page.waitForFunction(() => !document.body.innerText.includes("Loading your data") && document.body.innerText.length > 400, undefined, { timeout: 60_000, polling: 100 });
    await pickYearToDate(page);
    const full = await mainText(page);

    await keepSession(context);
    expect(full).toBe(slim);
    await context.close();
  });
}
