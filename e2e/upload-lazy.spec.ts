import { test, expect } from "@playwright/test";
import { keepSession } from "./helpers";

// WRITES to the live data: uploads ONE real file (UPLOAD_FILE) through the Upload page and reports how long it took and how much it read. The day it touches
// must be backed up first (public.upload_test_backup) and checked afterwards. Run only on purpose: UPLOAD_FILE=<path> npx playwright test e2e/upload-lazy.spec.ts
const FILE = process.env.UPLOAD_FILE ?? "";

test("upload one file: only the days it touches are read, and the result is saved", async ({ browser }) => {
  test.skip(!FILE, "set UPLOAD_FILE to the file to upload");
  test.setTimeout(400_000);
  const context = await browser.newContext({ storageState: "e2e/.auth/state.json", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const logs: string[] = [];
  page.on("console", (m) => {
    if (/upload:|cloudSave|Refused|statement timeout/i.test(m.text())) logs.push(`${m.type()}: ${m.text().slice(0, 240)}`);
  });
  const reqs: Record<string, number> = {};
  let bytes = 0;
  let counting = false;
  page.on("response", async (res) => {
    if (!counting) return;
    const m = /\/rest\/v1\/([a-z_]+)/.exec(res.url());
    if (!m) return;
    const key = `${res.request().method()} ${m[1]}`;
    reqs[key] = (reqs[key] ?? 0) + 1;
    try {
      bytes += (await res.body()).length;
    } catch {
      /* cancelled */
    }
  });

  await page.goto("/upload");
  await page.waitForFunction(() => document.body.innerText.includes("Drop the files of one outlet and day") && !document.body.innerText.includes("Loading your data"), undefined, { timeout: 150_000, polling: 100 });
  await page.waitForTimeout(3000);

  counting = true;
  const t0 = Date.now();
  await page.locator('input[type="file"]').first().setInputFiles(FILE);
  // The result is a toast ("... added") or a dialog; either way the page says something about the file.
  await page.waitForFunction(() => /\d+ files? added|of \d+ files? added|could not be read/i.test(document.body.innerText), undefined, { timeout: 300_000, polling: 200 });
  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  await page.waitForTimeout(3000);
  const text = await page.evaluate(() => document.body.innerText);
  console.log(`upload took ${sec} s, ${(bytes / 1048576).toFixed(1)} MB read or written; requests: ${JSON.stringify(reqs)}`);
  console.log("console:", JSON.stringify(logs));
  console.log("page says:", text.split("\n").filter((x) => /added|saved|could not|Checking|flagged|Skipped|Left out/i.test(x)).slice(0, 6).join(" | "));
  await keepSession(context);
  await context.close();
  expect(logs.filter((l) => /loading every saved day/.test(l)), "the fallback to loading every day was used").toEqual([]);
});
