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
          // Freeze timers so the hero phrase never starts typing mid-screenshot.
          await page.clock.install();
          await page.goto(path);
          await page.clock.pauseAt(Date.now() + 1000);
          await settle(page);

          await expect(page).toHaveScreenshot(`${name}-${width}-${scheme}.png`, {
            fullPage: true,
            animations: "disabled",
            caret: "hide",
            // Values that change with the calendar year, not with code.
            mask: [
              page.locator(".site-footer__copy"),
              page.locator(".hero__facts div:first-child dt"),
            ],
          });
        });
      }
    });
  }
}
