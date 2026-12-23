import { expect, test } from "@playwright/test";

// Without JavaScript the mobile menu can't be toggled, so css/noscript.css shows it as a normal
// block under the logo, and the header stops being sticky so the open menu can't cover the page
// while scrolling (regression test for issue #2).

// 375px: a phone. 900px: below the menu breakpoint (1024px), so the menu is still collapsed,
// but above the logo breakpoint (860px), so the header has its full-size logo.
for (const width of [375, 900]) {
  test.describe(`${width}px`, () => {
    test.use({ javaScriptEnabled: false, viewport: { width, height: 700 }, isMobile: width < 800 });

    test("the navigation is shown in normal flow and the header doesn't stick", async ({
      page,
    }) => {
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
  });
}
