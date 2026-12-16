import { test, expect } from "@playwright/test";
import { keepSession, loadAndMeasure } from "./helpers";

// The browser copy of the short days (lib/slim-cache.ts): the first visit reads every short day from Supabase and fills the copy; a second visit in the same browser
// reads only the days changed since. The page text must be the same both times. Read only.
test("browser copy: the second visit reads far less and draws the same page", async ({ browser }) => {
  test.setTimeout(400_000);
  const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
  const textOf = (p: import("@playwright/test").Page) => p.evaluate(() => (document.querySelector("main") ?? document.body).innerText.split("\n").map((x) => x.trim()).filter((x) => x.length > 1).join("|").replace(/ · [\d,]+ loaded/g, " · N loaded"));

  const first = await context.newPage();
  const a = await loadAndMeasure(first, "/sales/by-channel", 150);
  expect(a.drawnSec).not.toBeNull();
  await first.waitForTimeout(8000); // the copy is written in the background after the read
  const t1 = await textOf(first);
  await first.close();

  const second = await context.newPage();
  const b = await loadAndMeasure(second, "/sales/by-channel", 150);
  expect(b.drawnSec).not.toBeNull();
  const t2 = await textOf(second);
  console.log(`first visit : ${a.drawnSec} s, ${a.requests} requests, ${a.mb} MB, day_slim ${a.byTable["day_slim"] ?? 0}`);
  console.log(`second visit: ${b.drawnSec} s, ${b.requests} requests, ${b.mb} MB, day_slim ${b.byTable["day_slim"] ?? 0}`);
  await keepSession(context);
  await context.close();
  expect(t2, "the page differs when drawn from the browser copy").toEqual(t1);
  expect(b.byTable["day_slim"] ?? 0, "the second visit should read fewer short-day requests").toBeLessThan((a.byTable["day_slim"] ?? 0) / 2);
});
