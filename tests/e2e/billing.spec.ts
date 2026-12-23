import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// The staff bill and receipt tool: a live A4 preview beside the form. Every field except the
// issue date is optional; empty fields print as blank lines to complete by hand. A signature
// and a stamp print only when they are added, leaving the space free to sign and stamp.

/** The text and page sizes of a saved PDF, read with pdf.js as a PDF viewer would. */
async function readPdf(path: string) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(await readFile(path)) });
  const pdf = await task.promise;
  const pages: { text: string; width: number; height: number }[] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const content = await page.getTextContent();
    const [, , width, height] = page.view;
    pages.push({
      text: content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
      width: Math.round(width!),
      height: Math.round(height!),
    });
  }
  await task.destroy();
  return pages;
}

const saveButton = (page: Page) => page.getByRole("button", { name: "Save as PDF" });

/** Click Save as PDF and read the downloaded file. */
async function savePdf(page: Page) {
  const download = page.waitForEvent("download");
  await saveButton(page).click();
  const file = await download;
  const pages = await readPdf((await file.path())!);
  return { name: file.suggestedFilename(), pages, text: pages.map((p) => p.text).join(" ") };
}

/** Count downloads, to check that an invalid document is not saved. */
function countDownloads(page: Page) {
  const count = { downloads: 0 };
  page.on("download", () => (count.downloads += 1));
  return count;
}

/** The day, month and year boxes of a date group, by the group's label. */
const dateBoxes = (page: Page, label: string) => {
  const group = page.getByRole("group", { name: label });
  return [group.getByLabel("Day"), group.getByLabel("Month"), group.getByLabel("Year")] as const;
};

/** Fill a date group with a DD/MM/YYYY date, or clear it with "". */
async function fillDate(page: Page, label: string, date: string) {
  const parts = date ? date.split("/") : ["", "", ""];
  const boxes = dateBoxes(page, label);
  for (const [index, box] of boxes.entries()) await box.fill(parts[index] ?? "");
}

/** Any small PNG stands in for an uploaded picture of a signature. */
const signatureImage = "public/img/favicon-32.png";

test.describe("staff billing tool", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test.beforeEach(async ({ page }) => {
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

  test("prints a blank document with only the date and number filled in", async ({ page }) => {
    const sheet = page.locator("[data-document]");
    await expect(page.locator(".bill-print__draft")).toHaveCount(0);
    await expect(sheet.locator(".bill-print__date")).not.toBeEmpty();
    await expect(sheet.locator(".bill-print__meta")).toContainText(/Bill No\. DSH-B-\d{8}-\d{6}/);
    // Blank lines for the recipient, contact details and amount in words.
    expect(await sheet.locator(".bill-print__blank").count()).toBeGreaterThanOrEqual(3);
    await expect(sheet.locator("tr.is-blank")).toHaveCount(5);
    // No placeholder signature line or stamp box.
    await expect(sheet.locator(".bill-print__sign-line")).toHaveCount(0);
    await expect(sheet.locator(".bill-print__stamp")).toHaveCount(0);

    const pdf = await savePdf(page);
    expect(pdf.name).toMatch(/^DSH-B-\d{8}-\d{6}\.pdf$/);
    expect(pdf.pages).toHaveLength(1);
    expect(pdf.text).toContain("SERVICE BILL");
    expect(pdf.text).toContain(pdf.name.replace(".pdf", ""));
  });

  test("requires the issue date", async ({ page }) => {
    const count = countDownloads(page);
    await fillDate(page, "Issue date (required)", "");
    await expect(page.locator(".bill-print__draft")).toBeVisible();

    await saveButton(page).click();
    await expect(page.locator("[data-billing-status]")).toContainText("Fix the highlighted field");
    expect(count.downloads).toBe(0);
    await expect(dateBoxes(page, "Issue date (required)")[0]).toBeFocused();
  });

  test("numbers the document from the date and time in Bangladesh", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-23T18:25:30Z"));
    await page.reload();
    const meta = page.locator("[data-document] .bill-print__meta");
    // 18:25:30 UTC is 00:25:30 on the next day in Dhaka.
    await expect(meta).toContainText("Bill No. DSH-B-20261224-002530");

    // The number keeps its date and time and takes the document type's prefix.
    await page.getByLabel("Document type").selectOption("receipt");
    await expect(meta).toContainText("Receipt No. DSH-R-20261224-002530");
    await page.getByLabel("Document type").selectOption("bill");
    await expect(meta).toContainText("Bill No. DSH-B-20261224-002530");

    // Saving uses the number, which names the file. Saving again without changes keeps it,
    // so copies match; the first change after saving starts a new document.
    await page.getByLabel("Name or organisation").fill("First customer");
    expect((await savePdf(page)).name).toBe("DSH-B-20261224-002530.pdf");
    await expect(page.locator("[data-billing-status]")).toContainText(
      "Saved as DSH-B-20261224-002530.pdf",
    );
    await page.clock.setFixedTime(new Date("2026-12-23T18:40:05Z"));
    expect((await savePdf(page)).name).toBe("DSH-B-20261224-002530.pdf");
    await page.getByLabel("Name or organisation").fill("Second customer");
    await expect(meta).toContainText("Bill No. DSH-B-20261224-004005");
    await expect(page.locator("[data-billing-status]")).toContainText("Ready to save");

    // Changing the document type after saving is a change too.
    await savePdf(page);
    await page.clock.setFixedTime(new Date("2026-12-23T18:41:00Z"));
    await page.getByLabel("Document type").selectOption("receipt");
    await expect(meta).toContainText("Receipt No. DSH-R-20261224-004100");
    expect((await savePdf(page)).name).toBe("DSH-R-20261224-004100.pdf");

    // It is printed only; the form has no field for it.
    await expect(page.getByRole("textbox", { name: /^(Bill|Receipt) number$/ })).toHaveCount(0);
  });

  test("takes dates as day, month and year in three boxes", async ({ page }) => {
    const [day, month, year] = dateBoxes(page, "Issue date (required)");
    // Today's date in Bangladesh, split into the boxes.
    await expect(day).toHaveValue(/^\d{2}$/);
    await expect(month).toHaveValue(/^\d{2}$/);
    await expect(year).toHaveValue(/^\d{4}$/);

    // Typing two digits moves on to the next box; impossible values are blocked.
    await day.fill("");
    await month.fill("");
    await year.fill("");
    await day.pressSequentially("05");
    await expect(month).toBeFocused();
    await page.keyboard.type("13"); // no 13th month: only "1" is accepted
    await expect(month).toHaveValue("1");
    await page.keyboard.type("1");
    await expect(year).toBeFocused();
    await page.keyboard.type("2027");
    await expect(page.locator(".bill-print__date")).toHaveText("5 November 2027");

    // One digit is enough when no second digit could follow it: day 4–9, month 2–9.
    await day.fill("");
    await month.fill("");
    await day.pressSequentially("7");
    await expect(day).toHaveValue("07");
    await expect(month).toBeFocused();
    await page.keyboard.type("3");
    await expect(month).toHaveValue("03");
    await expect(year).toBeFocused();
    await expect(page.locator(".bill-print__date")).toHaveText("7 March 2027");

    // A day that the month doesn't have makes the date invalid.
    await day.fill("31");
    await month.fill("02");
    await expect(page.locator(".bill-print__draft")).toBeVisible();
    expect(await day.evaluate((input: HTMLInputElement) => input.validationMessage)).toMatch(
      /real date/,
    );
  });

  test("inputs in a row line up even when a label wraps", async ({ page }) => {
    await page.getByLabel("Document type").selectOption("receipt");
    for (const width of [1100, 1280, 1440, 1869]) {
      await page.setViewportSize({ width, height: 900 });
      const misaligned = await page.evaluate(() => {
        const problems: string[] = [];
        for (const grid of document.querySelectorAll(".billing-grid")) {
          const rows = new Map<number, number[]>();
          for (const cell of grid.children) {
            const control = cell.matches("button")
              ? cell
              : cell.querySelector("input:not([type=file]), select, textarea");
            if (!control || (cell as HTMLElement).offsetParent === null) continue;
            const row = Math.round(cell.getBoundingClientRect().top);
            rows.set(row, [...(rows.get(row) ?? []), control.getBoundingClientRect().bottom]);
          }
          for (const bottoms of rows.values()) {
            if (Math.max(...bottoms) - Math.min(...bottoms) > 1) {
              problems.push((grid.textContent ?? "").trim().slice(0, 40));
            }
          }
        }
        return problems;
      });
      expect(misaligned, `rows with misaligned inputs at ${width}px`).toEqual([]);
    }
  });

  test("shows the whole page in the preview, scrolling with the page", async ({ page }) => {
    const viewport = page.locator("[data-preview-viewport]");
    const fits = await viewport.evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
    expect(fits, "the preview has no scrollbar of its own").toBe(true);

    const before = (await viewport.boundingBox())!.y;
    await page.mouse.wheel(0, 400);
    await expect.poll(async () => (await viewport.boundingBox())!.y).toBeLessThan(before - 300);
  });

  test("the form is about as tall as the preview on a wide screen", async ({ page }) => {
    await page.setViewportSize({ width: 1869, height: 1000 });
    const form = (await page.locator("[data-billing-form]").boundingBox())!;
    const preview = (await page.locator("[data-preview]").boundingBox())!;
    expect(form.height / preview.height).toBeLessThan(1.2);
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

    await fillDate(page, "Due date", "31/01/2027");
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

    // Lakh and crore grouping, in figures and in words.
    await page.getByLabel("Discount (BDT)").fill("");
    await page.getByLabel("VAT or tax rate").fill("");
    await page.getByLabel("Unit price (BDT)").fill("12500000");
    await page.getByLabel("Qty").fill("1");
    await expect(sheet.locator(".bill-print__total")).toContainText("BDT 1,25,00,000.00");
    await expect(sheet).toContainText("one crore twenty-five lakh taka only");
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

  test("a value left in a hidden field does not block saving", async ({ page }) => {
    await page.getByLabel("Document type").selectOption("receipt");
    await page.getByLabel("Amount received (BDT)").fill("0");
    await page.getByLabel("Document type").selectOption("bill");

    expect((await savePdf(page)).pages).toHaveLength(1);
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

  test("saves the preview's text as a one-page A4 PDF", async ({ page }) => {
    await page.getByLabel("Document type").selectOption("receipt");
    await page.getByLabel("Name or organisation").fill("Noakhali Youth Club");
    await page.getByLabel("Address").fill("Maijdee Court, Noakhali");
    await page.getByLabel("Description").fill("Legal aid consultation");
    await page.getByLabel("Qty").fill("2");
    await page.getByLabel("Unit price (BDT)").fill("1250.50");
    await page.getByLabel("VAT or tax rate").fill("15");
    await page.getByLabel("Amount received (BDT)").fill("2000");
    await page.getByLabel("Terms or other notes to print").fill("Thank you.");
    await page.getByLabel("Signed by (name)").fill("Rahima Begum");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload stamp image" }).click();
    await (await chooser).setFiles(signatureImage);

    const pdf = await savePdf(page);
    expect(pdf.pages).toEqual([expect.objectContaining({ width: 595, height: 842 })]);
    // Every piece of text in the preview is in the PDF, as text that can be copied.
    const preview = await page.locator("[data-document] .bill-print").innerText();
    // The PDF draws the payment methods' tick boxes as squares, not as characters.
    const squash = (text: string) => text.replaceAll("−", "-").replace(/[\s☐]+/g, "");
    for (const line of preview
      .split("\n")
      .map((part) => part.trim())
      .filter(Boolean)) {
      for (const piece of line.split("\t").filter((part) => part.trim())) {
        expect(squash(pdf.text), `"${piece}" in the PDF`).toContain(squash(piece));
      }
    }
    expect(pdf.text).toContain("two thousand taka only");
    expect(pdf.text).toContain("Received by");
  });

  test("continues a long bill on further pages with headers and page numbers", async ({ page }) => {
    const items = 40;
    for (let index = 0; index < items; index += 1) {
      if (index) await page.getByRole("button", { name: "Add service line" }).click();
      await page
        .getByLabel("Description")
        .nth(index)
        .fill(`Service item ${index + 1}.`);
      await page.getByLabel("Unit price (BDT)").nth(index).fill("100");
    }

    const { pages } = await savePdf(page);
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((sheet, index) => {
      expect(sheet).toMatchObject({ width: 595, height: 842 });
      expect(sheet.text).toContain(`Page ${index + 1} of ${pages.length}`);
      // Every page after the first has the short header and the table's column headings.
      if (index) expect(sheet.text).toContain("SERVICE BILL (continued)");
      expect(sheet.text).toContain("Unit price");
    });
    // Each line once, none split or lost; the total and its amount in words together.
    const all = pages.map((sheet) => sheet.text).join(" ");
    for (let index = 1; index <= items; index += 1) {
      expect(all.split(`Service item ${index}.`)).toHaveLength(2);
    }
    const last = pages.at(-1)!.text;
    expect(last).toContain("BDT 4,000.00");
    expect(last).toContain("four thousand taka only");
  });

  test("accepts only text that the PDF can show", async ({ page }) => {
    const name = page.getByLabel("Name or organisation");
    await name.fill("José’s café – Noakhali");
    expect(await name.evaluate((input: HTMLInputElement) => input.validationMessage)).toBe("");
    await name.fill("নোয়াখালী যুব ক্লাব");
    expect(await name.evaluate((input: HTMLInputElement) => input.validationMessage)).toMatch(
      /English letters/,
    );
    await expect(page.locator(".bill-print__draft")).toBeVisible();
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

  test("printing the page shows only a note to save the PDF", async ({ page }) => {
    const note = page.locator(".billing-print-note");
    await expect(note).toBeHidden();
    await page.emulateMedia({ media: "print" });
    await expect(note).toBeVisible();
    await expect(note).toContainText("use Save as PDF");
    await expect(page.locator("[data-billing-form]")).toBeHidden();
    await expect(page.locator("[data-preview]")).toBeHidden();
    await expect(page.locator(".site-header")).toBeHidden();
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
