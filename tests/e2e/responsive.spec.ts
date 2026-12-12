import { expect, test, type Page } from "@playwright/test";
import { pages } from "./site.ts";

// Layout checks at common phone, tablet and desktop widths:
// no sideways scrolling, tap targets of at least 24x24px (WCAG 2.2 AA), readable text,
// hero phrases that fit on one line, and a working mobile menu.

// 900-1000 cover the range just below the menu breakpoint (1024px), where the full nav is tightest.
const widths = [320, 360, 375, 390, 414, 768, 820, 900, 960, 1000, 1024, 1280, 1440];

/** Measure the rendered layout in the browser. */
function measureLayout(page: Page) {
  return page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const visible = (el: Element) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== "hidden" &&
        style.display !== "none"
      );
    };
    const insideClippingAncestor = (el: Element) => {
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.overflowX !== "visible" || style.overflow === "hidden") return true;
      }
      return false;
    };
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}.${[...el.classList].join(".")} "${(el.textContent ?? "").trim().slice(0, 30)}"`;

    const overflowing = [...document.querySelectorAll("body *")]
      .filter(
        (el) =>
          visible(el) &&
          el.getBoundingClientRect().right > viewportWidth + 1 &&
          !insideClippingAncestor(el),
      )
      .slice(0, 8)
      .map(describe);

    const smallTargets = [...document.querySelectorAll<HTMLElement>("a, button")]
      .filter((el) => visible(el) && !el.classList.contains("skip-link"))
      .map((el) => {
        let rect = el.getBoundingClientRect();
        // A "stretched link" (absolutely positioned ::after) is tappable over its container;
        // confirm by hit-testing the container's corners.
        const after = getComputedStyle(el, "::after");
        if (after.content !== "none" && after.position === "absolute" && el.offsetParent) {
          el.scrollIntoView({ block: "center", behavior: "instant" });
          const box = el.offsetParent.getBoundingClientRect();
          const probes = [
            [box.left + 4, box.top + 4],
            [box.right - 4, box.bottom - 4],
            [box.left + box.width / 2, box.top + 4],
          ];
          const hitsLink = probes.every(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return hit !== null && (hit === el || el.contains(hit));
          });
          if (hitsLink) rect = box;
        }
        return { el, rect };
      })
      .filter(({ rect }) => rect.width < 24 || rect.height < 24)
      .map(
        ({ el, rect }) => `${describe(el)} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
      );

    let smallestFont = Infinity;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!node.textContent?.trim() || !parent || !visible(parent)) continue;
      if (parent.closest(".visually-hidden, script, noscript")) continue;
      smallestFont = Math.min(smallestFont, parseFloat(getComputedStyle(parent).fontSize));
    }

    // Every rotating hero phrase must fit on one line (home page only).
    const phraseEl = document.querySelector<HTMLElement>("[data-rotate]");
    const phrasesJson = document.getElementById("hero-phrases")?.textContent;
    const phrasesThatDoNotFit: string[] = [];
    if (phraseEl && phrasesJson) {
      const original = phraseEl.textContent;
      for (const phrase of JSON.parse(phrasesJson) as string[]) {
        phraseEl.textContent = phrase;
        const fits =
          phraseEl.scrollWidth <= (phraseEl.parentElement?.clientWidth ?? 0) + 1 &&
          phraseEl.getBoundingClientRect().right <= viewportWidth;
        if (!fits) phrasesThatDoNotFit.push(phrase);
      }
      phraseEl.textContent = original;
    }

    // Desktop nav links must stay on one line (each is one control-height pill).
    const wrappedNavLinks = [...document.querySelectorAll(".site-nav a")]
      .filter((a) => visible(a) && a.getBoundingClientRect().height > 44)
      .map(describe);

    // The footer reaches at least the bottom of the screen, even on short pages.
    const footer = document.querySelector(".site-footer");
    const footerGap = footer
      ? window.innerHeight - (footer.getBoundingClientRect().bottom + window.scrollY)
      : 0;

    return {
      wrappedNavLinks,
      footerGap,
      sidewaysScroll: document.documentElement.scrollWidth - viewportWidth,
      overflowing,
      smallTargets,
      smallestFont,
      phrasesThatDoNotFit,
    };
  });
}

for (const width of widths) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 860 }, isMobile: width < 800, hasTouch: width < 800 });

    for (const { name, path } of pages) {
      test(`${name}: no overflow, adequate tap targets and text`, async ({ page }) => {
        await page.goto(path);
        const layout = await measureLayout(page);

        expect(layout.sidewaysScroll, "page scrolls sideways").toBeLessThanOrEqual(0);
        expect(layout.overflowing, "elements overflow the viewport").toEqual([]);
        expect(layout.smallTargets, "tap targets under 24x24px").toEqual([]);
        expect(layout.smallestFont, "smallest text size (px)").toBeGreaterThanOrEqual(12);
        expect(layout.phrasesThatDoNotFit, "hero phrases that wrap or overflow").toEqual([]);
        expect(layout.wrappedNavLinks, "nav links wrapped onto two lines").toEqual([]);
        expect(layout.footerGap, "space below the footer (px)").toBeLessThanOrEqual(1);
      });
    }

    test("mobile menu opens, fits on screen and closes after choosing a link", async ({ page }) => {
      await page.goto("/");
      const toggle = page.locator("[data-nav-toggle]");
      test.skip(!(await toggle.isVisible()), "the full navigation is shown at this width");

      await toggle.click();
      const nav = page.locator("[data-nav]");
      await expect(nav).toBeVisible();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");

      const navBox = await nav.boundingBox();
      expect(navBox!.x + navBox!.width).toBeLessThanOrEqual(width + 1);
      for (const height of await nav
        .locator("a")
        .evaluateAll((links) => links.map((a) => a.getBoundingClientRect().height))) {
        expect(height, "menu link height (px)").toBeGreaterThanOrEqual(44);
      }

      // Choosing a link closes the menu (navigation itself is prevented to stay on this page).
      const firstLink = nav.locator("a").first();
      await firstLink.evaluate((a) =>
        a.addEventListener("click", (event) => event.preventDefault(), { once: true }),
      );
      await firstLink.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    });
  });
}
