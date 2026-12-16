import type { BrowserContext, Page } from "@playwright/test";

/** What a page load cost: time until it was drawn, and the Supabase requests it made. */
export type LoadStats = {
  page: string;
  drawnSec: number | null;
  requests: number;
  byTable: Record<string, number>;
  failed: { status: number; url: string }[];
  consoleErrors: string[];
  mb: number;
};

const tableOf = (url: string) => /\/rest\/v1\/([a-z_]+)/.exec(url)?.[1];

/** Opens the path and waits until the "Loading your data" card is gone and the page has content. Counts the Supabase requests on the way. */
export async function loadAndMeasure(page: Page, path: string, maxSec = 200): Promise<LoadStats> {
  const byTable: Record<string, number> = {};
  const failed: { status: number; url: string }[] = [];
  const consoleErrors: string[] = [];
  let requests = 0;
  let bytes = 0;
  page.on("response", async (res) => {
    const t = tableOf(res.url());
    if (!t) return;
    requests++;
    byTable[t] = (byTable[t] ?? 0) + 1;
    if (res.status() >= 400) failed.push({ status: res.status(), url: res.url().slice(0, 160) });
    try {
      bytes += (await res.body()).length;
    } catch {
      /* a cancelled request has no body */
    }
  });
  page.on("console", (m) => {
    if (m.type() === "error" && /load your data|statement timeout|57014|Refused/i.test(m.text())) consoleErrors.push(m.text().slice(0, 200));
  });

  const t0 = Date.now();
  await page.goto(path);
  let drawnSec: number | null = null;
  try {
    await page.waitForFunction(() => !document.body.innerText.includes("Loading your data") && document.body.innerText.length > 400, undefined, { timeout: maxSec * 1000, polling: 100 });
    drawnSec = +((Date.now() - t0) / 1000).toFixed(1);
  } catch {
    /* never drew inside the limit */
  }
  await page.waitForTimeout(3000); // let the last requests finish so they are counted
  return { page: path, drawnSec, requests, byTable, failed, consoleErrors, mb: +(bytes / 1048576).toFixed(1) };
}

/**
 * Writes the session of this browser back to e2e/.auth/state.json. Supabase renews the login token as the app runs and the old one stops working, so the saved
 * file must follow it; call this before a test closes its browser. (If the file is too old to renew, `npm run e2e:login` signs in again.)
 */
export async function keepSession(context: BrowserContext) {
  await context.storageState({ path: "e2e/.auth/state.json" });
}

/** Picks "Year to date" in the date picker of a Sales page. */
export async function pickYearToDate(page: Page) {
  const ytd = page.getByText("Year to date", { exact: true }).first();
  // The picker sometimes ignores the first click (the page is still settling), or a second click closes it again: click until the choice is on screen.
  for (let i = 0; i < 5 && !(await ytd.isVisible()); i++) {
    await page.getByRole("button", { name: /^Dates:/ }).click();
    await ytd.waitFor({ state: "visible", timeout: 2500 }).catch(() => {});
  }
  await ytd.click();
  await page.getByRole("button", { name: "Apply" }).click();
  await page.waitForTimeout(3500);
}

/** The text of the page's main area from the first "RM " figure, one line per element, without the clock. */
export async function mainText(page: Page): Promise<string> {
  const t = await page.evaluate(() => (document.querySelector("main") ?? document.body).innerText);
  const from = t.indexOf("RM ");
  const to = t.indexOf("Daily inventory");
  return t.slice(from < 0 ? 0 : from, to > from ? to : undefined).split("\n").filter((x) => x.trim()).join("|");
}
