import { expect, test } from "@playwright/test";
import { pages, trackCspViolations } from "./site.ts";

// These run against the production build served with its real Vercel headers
// (see playwright.config.ts), so they check what visitors actually receive.

for (const path of ["/", "/js/site.js"]) {
  test(`${path} is served with the security headers`, async ({ request }) => {
    const response = await request.get(path);
    expect(response.status()).toBe(200);

    const headers = response.headers();
    expect(headers["content-security-policy"]).toContain("script-src 'self'");
    expect(headers["content-security-policy"]).toContain("style-src 'self'");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
  });
}

for (const { name, path } of pages) {
  test(`${name} page has no Content-Security-Policy violations`, async ({ page }) => {
    const violations = await trackCspViolations(page);
    await page.goto(path);
    await page.waitForLoadState("load");

    expect(await violations()).toEqual([]);
  });
}

test("the violation check detects a blocked inline script (positive control)", async ({ page }) => {
  // Guards against the check silently passing because violations stopped being reported.
  const violations = await trackCspViolations(page);
  await page.goto("/");
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.__inlineRan = true;";
    document.body.append(script);
  });

  await expect.poll(violations).not.toEqual([]);
  expect(await page.evaluate(() => "__inlineRan" in window)).toBe(false);
});

test("the staff billing route renders directly without authentication and sets noindex", async ({
  page,
}) => {
  const response = await page.goto("/staff/billing");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Service bill and receipt" })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
});
