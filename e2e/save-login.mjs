// Opens a browser window, waits for you to sign in, and saves the session to e2e/.auth/state.json.
// Run it once with `npm run e2e:login` (the dev server must be running). The password is typed by you, never by a script.
// The saved file holds your login tokens: it is ignored by git, never share or commit it. Delete it when you are done.
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
mkdirSync("e2e/.auth", { recursive: true });

// The newest Chromium already downloaded for Playwright (same rule as playwright.config.ts), so nothing has to be downloaded.
function installedChromium() {
  if (process.env.E2E_CHROMIUM) return process.env.E2E_CHROMIUM;
  const root = join(process.env.LOCALAPPDATA ?? "", "ms-playwright");
  if (!existsSync(root)) return undefined;
  const dirs = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const d of dirs) {
    const exe = join(root, d, "chrome-win64", "chrome.exe");
    if (existsSync(exe)) return exe;
  }
  return undefined;
}

const browser = await chromium.launch({ headless: false, executablePath: installedChromium() });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
await page.goto(base);
console.log("A browser window is open. Sign in there; this script continues by itself once the dashboard appears (waiting up to 5 minutes).");

// Signed in = the "Sign in to view the dashboard" text is gone and the user menu or sidebar is on the page.
await page.waitForFunction(() => !document.body.innerText.includes("Sign in to view") && document.body.innerText.includes("US Pizza"), undefined, { timeout: 300_000 });
await page.waitForTimeout(2000);
await context.storageState({ path: "e2e/.auth/state.json" });
console.log("Session saved to e2e/.auth/state.json");
await browser.close();
