import { defineConfig } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

// The newest Chromium already downloaded for Playwright (E2E_CHROMIUM overrides). Used when the one this Playwright version asks for is not installed,
// so nothing has to be downloaded. Undefined means "use Playwright's own".
function installedChromium(): string | undefined {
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

// End-to-end tests against the running app (npm run dev, port 3000) and the real Supabase project. They only READ data.
// The signed-in session is saved once by `npm run e2e:login` into e2e/.auth/state.json (ignored by git: it is as sensitive as a password).
export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  timeout: 240_000,
  workers: 1, // one browser at a time, so the timings are not disturbed by another test
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./e2e/results/artifacts",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    storageState: "e2e/.auth/state.json",
    viewport: { width: 1280, height: 900 },
    trace: "off",
    launchOptions: { executablePath: installedChromium() },
  },
});
