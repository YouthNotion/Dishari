import { expect, test, type Page } from "@playwright/test";

// The light/dark theme logic (src/client/theme-init.ts + site.ts).

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);

/** Load the home page with a given saved choice and OS colour scheme. */
async function load(page: Page, saved: string | null, os: "light" | "dark") {
  await page.emulateMedia({ colorScheme: os });
  await page.goto("/");
  await page.evaluate((value) => {
    if (value === null) localStorage.removeItem("theme");
    else localStorage.setItem("theme", value);
  }, saved);
  await page.reload();
}

test('an invalid saved value ("auto") is ignored and the OS is followed live', async ({ page }) => {
  await load(page, "auto", "light");
  expect(await theme(page)).toBe("light");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => theme(page)).toBe("dark");
});

test("a saved choice wins over OS changes", async ({ page }) => {
  await load(page, "dark", "dark");
  await page.emulateMedia({ colorScheme: "light" });

  // Give the media-query listener a chance to (wrongly) react before asserting.
  await page.waitForTimeout(200);
  expect(await theme(page)).toBe("dark");
});

test("with nothing saved, the OS is followed live", async ({ page }) => {
  await load(page, null, "light");
  await page.emulateMedia({ colorScheme: "dark" });

  await expect.poll(() => theme(page)).toBe("dark");
});

test("the switch applies, saves and persists a choice", async ({ page }) => {
  await load(page, null, "dark");
  const toggle = page.locator("[data-theme-toggle]");
  await expect(toggle).toBeVisible();

  await toggle.click();
  expect(await theme(page)).toBe("light");
  expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("light");
  await expect(toggle).toHaveAttribute("aria-checked", "false");

  await page.reload();
  expect(await theme(page)).toBe("light");

  // After an explicit choice, OS changes are ignored.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(200);
  expect(await theme(page)).toBe("light");
});
