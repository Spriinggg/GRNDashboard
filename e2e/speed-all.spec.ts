import { test, expect } from "@playwright/test";
import { keepSession, loadAndMeasure } from "./helpers";

// Time to draw every page that was made faster, one fresh browser each (so the browser copy of the short days is empty), read only.
// Run it against the production build for the real figures: npm run build, npm run start, then npx playwright test e2e/speed-all.spec.ts
const ALL = ["/", "/sales", "/sales/by-channel", "/sales/by-outlet", "/pnl", "/variance", "/variance/anomalies", "/outlets", "/discipline", "/upload", "/labor"];
// SPEED_PAGES="pnl,pnl,pnl" measures only those pages (repeat a page to repeat the run)
const PAGES = process.env.SPEED_PAGES ? process.env.SPEED_PAGES.split(",").map((p) => "/" + p.replace(/^\/+/, "")) : ALL;

test("speed of every faster page, cold browser", async ({ browser }) => {
  test.setTimeout(1_500_000);
  const rows: Record<string, unknown>[] = [];
  for (const path of PAGES) {
    const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const s = await loadAndMeasure(page, path, 90);
    const row = { page: path, drawnSec: s.drawnSec, requests: s.requests, MB: s.mb, failed: s.failed.length, light: s.byTable["datasets_light"] ?? 0, slim: s.byTable["day_slim"] ?? 0 };
    rows.push(row);
    console.log(JSON.stringify(row));
    await keepSession(context);
    await context.close();
    await new Promise((r) => setTimeout(r, 15_000)); // give the Free plan database a rest between pages
  }
  console.table(rows);
  for (const r of rows) expect(r.drawnSec, `${String(r.page)} never drew`).not.toBeNull();
});
