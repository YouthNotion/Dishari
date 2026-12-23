import { expect, test, type Page } from "@playwright/test";

// The staff bill and receipt tool: a live A4 preview beside the form. Every field except the
// issue date is optional; empty fields print as blank lines to complete by hand. A signature
// and a stamp print only when they are added, leaving the space free to sign and stamp.

declare global {
  interface Window {
    __printCalls?: number;
  }
}

/** Replace window.print with a counter, so tests can see whether printing started. */
async function stubPrint(page: Page) {
  await page.addInitScript(() => {
    window.__printCalls = 0;
    window.print = () => {
      window.__printCalls = (window.__printCalls ?? 0) + 1;
    };
  });
}

const printCalls = (page: Page) => page.evaluate(() => window.__printCalls ?? 0);
const printButton = (page: Page) => page.getByRole("button", { name: "Print or save as PDF" });

/** Any small PNG stands in for an uploaded picture of a signature. */
const signatureImage = "public/img/favicon-32.png";

test.describe("staff billing tool", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await stubPrint(page);
    await page.goto("/staff/billing");
  });

  test("shows the live preview beside the form", async ({ page }) => {
    const form = await page.locator("[data-billing-form]").boundingBox();
    const preview = await page.locator("[data-preview]").boundingBox();
    expect(preview!.x).toBeGreaterThan(form!.x + form!.width);
    expect(Math.abs(preview!.y - form!.y)).toBeLessThan(80);

    // The A4 sheet is scaled to fit its column.
    const paper = await page.locator("[data-document]").boundingBox();
    const viewport = await page.locator("[data-preview-viewport]").boundingBox();
    expect(paper!.width).toBeLessThanOrEqual(viewport!.width);
  });

  test("prints a blank document with only the date filled in", async ({ page }) => {
    const sheet = page.locator("[data-document]");
    await expect(page.locator(".bill-print__draft")).toHaveCount(0);
    await expect(sheet.locator(".bill-print__date")).not.toBeEmpty();
    // Blank lines for the number, recipient, contact details and amount in words.
    expect(await sheet.locator(".bill-print__blank").count()).toBeGreaterThanOrEqual(4);
    await expect(sheet.locator("tr.is-blank")).toHaveCount(5);
    // No placeholder signature line or stamp box.
    await expect(sheet.locator(".bill-print__sign-line")).toHaveCount(0);
    await expect(sheet.locator(".bill-print__stamp")).toHaveCount(0);

    await printButton(page).click();
    expect(await printCalls(page)).toBe(1);
  });

  test("requires the issue date", async ({ page }) => {
    await page.getByLabel("Issue date (required)").fill("");
    await expect(page.locator(".bill-print__draft")).toBeVisible();

    await printButton(page).click();
    expect(await printCalls(page)).toBe(0);
    await expect(page.getByLabel("Issue date (required)")).toBeFocused();
  });

  test("updates the preview as the details are typed", async ({ page }) => {
    const sheet = page.locator("[data-document]");
    await page.getByLabel("Name or organisation").fill("Noakhali Youth Club");
    await expect(sheet).toContainText("Noakhali Youth Club");

    await page.getByLabel("Description").fill("Document digitization");
    await page.getByLabel("Unit price (BDT)").fill("1250.5");
    await expect(sheet.locator("tbody tr").first()).toContainText("1,250.50");
    await page.getByLabel("Qty").fill("2");
    await expect(sheet).toContainText("2,501.00");
    await expect(sheet).toContainText("two thousand five hundred one taka only");
    await expect(sheet.locator("tr.is-blank")).toHaveCount(0);

    await page.getByLabel("Due date").fill("2027-01-31");
    await expect(sheet).toContainText("31 January 2027");

    await page.getByLabel("Document type").selectOption("receipt");
    await expect(sheet).toContainText("PAYMENT RECEIPT");
    await expect(sheet).toContainText("Received from");
    await expect(sheet).not.toContainText("31 January 2027");
  });

  test("applies a discount and VAT to the total", async ({ page }) => {
    const sheet = page.locator("[data-document]");
    await page.getByLabel("Unit price (BDT)").fill("1000");
    await page.getByLabel("Qty").fill("2");
    await page.getByLabel("Discount (BDT)").fill("200");
    await page.getByLabel("VAT or tax rate").fill("15");

    await expect(sheet.locator(".bill-print__sub", { hasText: "Subtotal" })).toContainText(
      "2,000.00",
    );
    await expect(sheet.locator(".bill-print__sub", { hasText: "VAT" })).toContainText("270.00");
    await expect(sheet.locator(".bill-print__total")).toContainText("BDT 2,070.00");

    await page.getByLabel("Discount (BDT)").fill("5000");
    await expect(page.locator(".bill-print__draft")).toBeVisible();
  });

  test("checks the amount received on a receipt and states it in words", async ({ page }) => {
    const sheet = page.locator("[data-document]");
    await page.getByLabel("Document type").selectOption("receipt");
    await page.getByLabel("Unit price (BDT)").fill("3500");

    // No method chosen: the receipt offers boxes to tick by hand.
    await expect(sheet.locator(".bill-print__methods")).toContainText("☐ Cash");

    const amount = page.getByLabel("Amount received (BDT)");
    const draft = page.locator(".bill-print__draft");
    await amount.fill("0");
    await expect(draft).toBeVisible();
    await amount.fill("4000"); // more than the 3,500 total
    await expect(draft).toBeVisible();
    expect(await amount.evaluate((input: HTMLInputElement) => input.validationMessage)).toMatch(
      /cannot be greater/,
    );

    await amount.fill("2000");
    await page.getByLabel("Payment method").selectOption("Cash");
    await expect(draft).toHaveCount(0);
    await expect(sheet).toContainText("Balance due: BDT 1,500.00");
    await expect(sheet).toContainText("Amount received in words: two thousand taka only");
    await expect(sheet.locator(".bill-print__methods")).toHaveCount(0);
    await expect(sheet.locator(".bill-print__sign-line")).toHaveCount(0);
    await page.getByLabel("Signed by (name)").fill("Rahima Begum");
    await expect(sheet.locator(".bill-print__sign-line")).toContainText("Received by");
  });

  test("a value left in a hidden field does not block printing", async ({ page }) => {
    await page.getByLabel("Document type").selectOption("receipt");
    await page.getByLabel("Amount received (BDT)").fill("0");
    await page.getByLabel("Document type").selectOption("bill");

    await printButton(page).click();
    expect(await printCalls(page)).toBe(1);
  });

  test("adds and removes service lines, keeping at least one", async ({ page }) => {
    const remove = page.getByRole("button", { name: "Remove service line" });
    await expect(remove).toBeDisabled();

    await page.getByLabel("Description").fill("Paperwork");
    await page.getByRole("button", { name: "Add service line" }).click();
    await expect(page.getByLabel("Description").nth(1)).toBeFocused();
    await page.getByLabel("Description").nth(1).fill("Photocopying");
    await page.getByLabel("Unit price (BDT)").nth(1).fill("100");
    await expect(page.locator("[data-document]")).toContainText("Photocopying");

    await remove.nth(1).click();
    await expect(remove).toHaveCount(1);
    await expect(remove).toBeDisabled();
    await expect(page.locator("[data-document]")).not.toContainText("Photocopying");
  });

  test("adds a drawn or uploaded signature with the signer's name", async ({ page }) => {
    const sheet = page.locator("[data-document]");
    await expect(sheet.locator("[data-signature-copy]")).toHaveCount(0);

    await page.getByLabel("Signed by (name)").fill("Rahima Begum");
    await page.getByLabel("Designation").fill("Programme Officer");
    await expect(sheet.locator(".bill-print__sign-line")).toContainText("Rahima Begum");
    await expect(sheet.locator(".bill-print__sign-line")).toContainText("Programme Officer");

    await page.locator("[data-signature-pad]").scrollIntoViewIfNeeded();
    const pad = await page.locator("[data-signature-pad]").boundingBox();
    await page.mouse.move(pad!.x + 20, pad!.y + 30);
    await page.mouse.down();
    await page.mouse.move(pad!.x + 120, pad!.y + 60, { steps: 5 });
    await page.mouse.up();
    await expect(sheet.locator("[data-signature-copy]")).toHaveCount(1);

    await page.getByRole("button", { name: "Clear signature" }).click();
    await expect(sheet.locator("[data-signature-copy]")).toHaveCount(0);

    // The button opens the hidden file input's picker.
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload signature image" }).click();
    await (await chooser).setFiles(signatureImage);
    await expect(sheet.locator("[data-signature-copy]")).toHaveCount(1);
  });

  test("keeps a short document on one A4 page, signed at the bottom", async ({ page }) => {
    await page.getByLabel("Signed by (name)").fill("Rahima Begum");
    await page.emulateMedia({ media: "print" });
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(1);

    const article = (await page.locator(".bill-print").boundingBox())!;
    const footer = (await page.locator(".bill-print__footer").boundingBox())!;
    const signature = (await page.locator(".bill-print__sign-line").boundingBox())!;
    expect(article.y + article.height - (footer.y + footer.height)).toBeLessThan(2);
    expect(signature.y).toBeGreaterThan(article.y + article.height * 0.75);
    await expect(page.locator(".bill-print__footer")).toContainText("official stamp of Dishari");
  });

  test("adds an uploaded stamp and removes it", async ({ page }) => {
    const sheet = page.locator("[data-document]");
    const remove = page.getByRole("button", { name: "Remove stamp" });
    await expect(remove).toBeHidden();

    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload stamp image" }).click();
    await (await chooser).setFiles(signatureImage);
    await expect(sheet.locator("[data-stamp-copy]")).toHaveCount(1);
    // A stamp alone adds no signature line.
    await expect(sheet.locator(".bill-print__sign-line")).toHaveCount(0);

    await remove.click();
    await expect(sheet.locator("[data-stamp-copy]")).toHaveCount(0);
    await expect(remove).toBeHidden();
  });

  test("number fields accept only numbers of their kind", async ({ page }) => {
    const price = page.getByLabel("Unit price (BDT)");
    await price.pressSequentially("12ab.3e45");
    await expect(price).toHaveValue("12.34");

    await price.fill("");
    await price.focus();
    await page.keyboard.insertText("3,500"); // pasted with a thousands separator
    await expect(price).toHaveValue("3500");

    await price.fill("");
    await price.focus();
    await page.keyboard.insertText("৩৫০০"); // Bengali digits
    await expect(price).toHaveValue("3500");

    const quantity = page.getByLabel("Qty");
    await quantity.pressSequentially("2.5x");
    await expect(quantity).toHaveValue("25");

    const tax = page.getByLabel("VAT or tax rate");
    await tax.pressSequentially("150");
    await expect(tax).toHaveValue("15");
    await tax.fill("");
    await tax.pressSequentially("7.555%");
    await expect(tax).toHaveValue("7.55");

    const discount = page.getByLabel("Discount (BDT)");
    await discount.pressSequentially("-200");
    await expect(discount).toHaveValue("200");
  });

  test("prints only the document", async ({ page }) => {
    await page.emulateMedia({ media: "print" });
    await expect(page.locator("[data-billing-form]")).toBeHidden();
    await expect(page.locator(".site-header")).toBeHidden();
    await expect(printButton(page)).toBeHidden();
    await expect(page.locator("[data-document]")).toBeVisible();
    expect(await page.locator("[data-document]").evaluate((el) => getComputedStyle(el).zoom)).toBe(
      "1",
    );
  });
});

test.describe("staff billing tool without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("explains that JavaScript is needed and shows no empty preview", async ({ page }) => {
    await page.goto("/staff/billing");
    // getByText ignores <noscript> content, so locate the message by its class.
    const message = page.locator(".billing-noscript");
    await expect(message).toBeVisible();
    await expect(message).toContainText("This tool needs JavaScript");
    await expect(page.locator("[data-preview]")).toBeHidden();
  });
});
