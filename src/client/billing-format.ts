// Pure formatting for the staff billing tool: amounts, amounts in words and document
// numbers. No DOM access, so tests/billing-format.test.js can check it directly.

/** Format poisha as taka with Bangladesh's lakh and crore grouping: 1,25,00,000.00. */
export function money(poisha: number) {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(poisha / 100);
}

const ones = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function belowHundred(number: number) {
  if (number < 20) return ones[number] ?? "";
  return `${tens[Math.floor(number / 10)]}${number % 10 ? `-${ones[number % 10]}` : ""}`;
}

/**
 * A whole number in words with the Bangladeshi scale: hundred, thousand, lakh, crore.
 * Above 99 crore the crore count is itself written out, as in "one hundred crore".
 */
export function numberInWords(number: number): string {
  if (number === 0) return "zero";
  const parts: string[] = [];
  const crore = Math.floor(number / 10_000_000);
  if (crore) parts.push(`${numberInWords(crore)} crore`);
  const lakh = Math.floor(number / 100_000) % 100;
  if (lakh) parts.push(`${belowHundred(lakh)} lakh`);
  const thousand = Math.floor(number / 1000) % 100;
  if (thousand) parts.push(`${belowHundred(thousand)} thousand`);
  const hundred = Math.floor(number / 100) % 10;
  if (hundred) parts.push(`${belowHundred(hundred)} hundred`);
  const rest = number % 100;
  if (rest) parts.push(belowHundred(rest));
  return parts.join(" ");
}

/** An amount in poisha in words, as printed on a bill: "one thousand taka and fifty poisha only". */
export function amountInWords(poisha: number) {
  const taka = Math.floor(poisha / 100);
  const rest = poisha % 100;
  if (taka === 0 && rest === 0) return "zero taka only";
  const takaWords = taka ? `${numberInWords(taka)} taka` : "";
  const poishaWords = rest ? `${takaWords ? " and " : ""}${belowHundred(rest)} poisha` : "";
  return `${takaWords}${poishaWords} only`;
}

export type DocumentKind = "bill" | "receipt";

const prefixes: Record<DocumentKind, string> = { bill: "DSH-B", receipt: "DSH-R" };
const automaticNumber = /^DSH-[BR](-\d{8}-\d{6})$/;

/**
 * A document number from the date and time in Bangladesh, such as DSH-B-20261223-142530.
 * Without a database, the time to the second keeps numbers from one office distinct.
 */
export function documentNumber(kind: DocumentKind, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map(({ type, value }) => [type, value]),
  );
  return `${prefixes[kind]}-${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}${parts.second}`;
}

/**
 * The number for the other document type: an automatic number gets that type's prefix,
 * keeping its date and time. A number typed by hand, or an empty field, is left as it is.
 */
export function retypeDocumentNumber(value: string, kind: DocumentKind) {
  const match = automaticNumber.exec(value);
  return match ? `${prefixes[kind]}${match[1]}` : value;
}

/** Replace each {name} in a template from content.json with its value. */
export function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? (values[name] ?? "") : whole,
  );
}

/** Characters outside ASCII and Latin-1 that the PDF's built-in fonts can still print. */
const windows1252Extras = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";

/**
 * Whether text can go in the PDF, whose built-in Helvetica covers English and Western European
 * letters, digits and common symbols (the Windows-1252 set) but not Bengali or other scripts.
 */
export function isPrintable(text: string) {
  for (const character of text) {
    const code = character.codePointAt(0)!;
    if (character === "\n" || character === "\r" || character === "\t") continue;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) continue;
    if (windows1252Extras.includes(character)) continue;
    return false;
  }
  return true;
}

/** Text as the PDF's fonts can print it: a minus sign becomes a hyphen, tabs become spaces. */
export function pdfText(text: string) {
  return [...text.replaceAll("\u2212", "-").replaceAll("\t", " ").replaceAll("\r", "")]
    .map((character) => (isPrintable(character) ? character : "?"))
    .join("");
}
