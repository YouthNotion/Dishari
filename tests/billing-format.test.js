import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amountInWords,
  documentNumber,
  fill,
  isPrintable,
  money,
  numberInWords,
  pdfText,
  retypeDocumentNumber,
} from "../src/client/billing-format.ts";

test("amounts use lakh and crore grouping", () => {
  assert.equal(money(0), "0.00");
  assert.equal(money(250_050), "2,500.50");
  assert.equal(money(12_345_600), "1,23,456.00");
  assert.equal(money(1_250_000_000), "1,25,00,000.00");
  assert.equal(money(123_456_789_000), "1,23,45,67,890.00");
});

test("numbers are written with the Bangladeshi scale", () => {
  assert.equal(numberInWords(0), "zero");
  assert.equal(numberInWords(19), "nineteen");
  assert.equal(numberInWords(45), "forty-five");
  assert.equal(numberInWords(100), "one hundred");
  assert.equal(numberInWords(2_501), "two thousand five hundred one");
  assert.equal(numberInWords(100_000), "one lakh");
  assert.equal(
    numberInWords(12_345_678),
    "one crore twenty-three lakh forty-five thousand six hundred seventy-eight",
  );
  assert.equal(numberInWords(1_000_000_000), "one hundred crore");
  assert.equal(numberInWords(123_400_000_000), "twelve thousand three hundred forty crore");
});

test("amounts in words name taka and poisha", () => {
  assert.equal(amountInWords(0), "zero taka only");
  assert.equal(amountInWords(50), "fifty poisha only");
  assert.equal(amountInWords(250_100), "two thousand five hundred one taka only");
  assert.equal(amountInWords(100_075), "one thousand taka and seventy-five poisha only");
  assert.equal(amountInWords(100_000_000_000), "one hundred crore taka only");
});

test("document numbers use the date and time in Bangladesh", () => {
  // 18:25:30 UTC is 00:25:30 the next day in Dhaka (UTC+6).
  const now = new Date("2026-12-23T18:25:30Z");
  assert.equal(documentNumber("bill", now), "DSH-B-20261224-002530");
  assert.equal(documentNumber("receipt", now), "DSH-R-20261224-002530");
});

test("only an automatic document number changes with the document type", () => {
  assert.equal(retypeDocumentNumber("DSH-B-20261224-002530", "receipt"), "DSH-R-20261224-002530");
  assert.equal(retypeDocumentNumber("DSH-R-20261224-002530", "bill"), "DSH-B-20261224-002530");
  assert.equal(retypeDocumentNumber("DSH-B-20261224-002530", "bill"), "DSH-B-20261224-002530");
  assert.equal(retypeDocumentNumber("INV-2026-014", "receipt"), "INV-2026-014");
  assert.equal(
    retypeDocumentNumber("DSH-B-20261224-002530 (copy)", "receipt"),
    "DSH-B-20261224-002530 (copy)",
  );
  assert.equal(retypeDocumentNumber("", "receipt"), "");
});

test("templates are filled from named values", () => {
  assert.equal(fill("VAT or tax ({rate}%)", { rate: "15" }), "VAT or tax (15%)");
  assert.equal(fill("Hello {missing}", {}), "Hello {missing}");
  assert.equal(fill("{toString}", {}), "{toString}");
});

test("only text that the PDF's built-in fonts can show is printable", () => {
  assert.equal(isPrintable("Noakhali Youth Club, Road 8 #12 (2nd floor)"), true);
  assert.equal(isPrintable("José’s café – €100 • naïve\nline two\ttab"), true);
  assert.equal(isPrintable("নোয়াখালী"), false);
  assert.equal(isPrintable("Rahim ২"), false);
  assert.equal(isPrintable("emoji 🙂"), false);
  assert.equal(isPrintable("−"), false);
});

test("text is made printable for the PDF", () => {
  assert.equal(pdfText("− 100.00"), "- 100.00");
  assert.equal(pdfText("a\tb\r\n"), "a b\n");
  assert.equal(pdfText("Club নো"), "Club ??");
});
