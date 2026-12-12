import { defineConfig, devices } from "@playwright/test";

// Browser tests run against the *production* build (`npm run build` → .vercel/output),
// served locally with the same security headers Vercel sends. Run `npm run build` first.
// Visual snapshots must be generated and compared inside the official Playwright
// container, so fonts and rendering match CI (see README.md → "Browser tests").

// A dedicated variable: the generic PORT is often already set (e.g. to the dev server's 3000).
// `||` also covers an empty or non-numeric value, which would otherwise become 0 or NaN.
const port = Number(process.env.E2E_PORT) || 4173;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}{ext}",
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0 },
  },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node scripts/serve-vercel-output.mjs",
    env: { PORT: String(port) },
    url: `http://127.0.0.1:${port}/healthz`,
    // Always start a fresh server: it loads the build output once, so a server left running
    // from an earlier build would test stale output (and record stale snapshots).
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
