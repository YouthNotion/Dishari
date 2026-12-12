import { expect, test } from "@playwright/test";

// Without JavaScript the mobile menu can't be toggled, so css/noscript.css shows it as a normal
// block under the logo, and the header stops being sticky so the open menu can't cover the page
// while scrolling (regression test for issue #2).

test.use({ javaScriptEnabled: false, viewport: { width: 375, height: 700 }, isMobile: true });

test("the navigation is shown in normal flow and the header doesn't stick", async ({ page }) => {
  await page.goto("/");

  const nav = page.locator("[data-nav]");
  await expect(nav).toBeVisible();
  await expect(page.locator("[data-nav-toggle]")).toBeHidden();
  await expect(page.locator("[data-theme-toggle]")).toBeHidden();

  const positions = await page.evaluate(() => ({
    header: getComputedStyle(document.querySelector(".site-header")!).position,
    nav: getComputedStyle(document.querySelector(".site-nav")!).position,
  }));
  expect(positions).toEqual({ header: "static", nav: "static" });

  // After scrolling, neither the header nor the menu stays over the content.
  await page.evaluate(() => window.scrollTo({ top: 1200, behavior: "instant" }));
  expect((await nav.boundingBox())!.y).toBeLessThan(0);
});
