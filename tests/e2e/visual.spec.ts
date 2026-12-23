import { expect, test, type Page } from "@playwright/test";
import { pages } from "./site.ts";

// Visual regression: full-page screenshots of every page at a phone and a desktop width,
// in both themes, compared against the committed baseline images.
//
// Screenshots depend on fonts and the browser build, so baselines are only generated and
// compared inside the official Playwright container (CI does the same). See README.md
// → "Browser tests" for the command to update them after an intended visual change.

const widths = [390, 1280];
const schemes = ["light", "dark"] as const;

/** Make the page deterministic before taking a screenshot. */
async function settle(page: Page) {
  // Load lazy images so they are in the screenshot.
  await page.evaluate(async () => {
    const images = [...document.images];
    for (const image of images) image.loading = "eager";
    await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
  });
}

for (const width of widths) {
  for (const scheme of schemes) {
    test.describe(`${width}px ${scheme}`, () => {
      test.use({
        viewport: { width, height: 900 },
        colorScheme: scheme,
        isMobile: width < 800,
        hasTouch: width < 800,
      });

      for (const { name, path } of pages) {
        test(name, async ({ page }) => {
          // Freeze the page's clock before it loads, so the hero phrase's typing timers never
          // fire, however slowly the page loads.
          const frozenAt = new Date("2026-06-01T12:00:00Z");
          await page.clock.install({ time: frozenAt });
          await page.clock.pauseAt(new Date(frozenAt.getTime() + 1));
          await page.goto(path);
          await settle(page);

          await expect(page).toHaveScreenshot(`${name}-${width}-${scheme}.png`, {
            fullPage: true,
            animations: "disabled",
            caret: "hide",
            // Values that change with the calendar year, not with code.
            mask: [
              page.locator(".site-footer__copy"),
              page.locator(".hero__facts div:first-child dt"),
              // The billing tool's issue date defaults to the server's current date.
              page.locator('[data-date="issueDate"] input'),
              page.locator(".bill-print__date"),
              // The logo scaled down inside the billing preview: Chromium's antialiasing of the
              // scaled bitmap varies by a few pixels between runs. The logo itself is unchanged.
              page.locator(".bill-print__logo"),
            ],
          });
        });
      }
    });
  }
}
