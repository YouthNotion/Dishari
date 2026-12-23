// Draws a BillDocument as an A4 PDF with pdf-lib: real text that can be selected, copied and
// searched. The layout follows the preview's styles in src/routes/staff/billing/+page.marko
// (sizes there in pt and mm are used as they are; px are converted at 0.75pt). A long bill
// continues on further pages under a short header, with the table header repeated, no row
// split between pages, and page numbers; the signature, stamp and footer close the last page.
//
// pdf-lib is loaded only when a PDF is made, from the same-origin copy in /js/vendor/.

import type { PDFFont, PDFImage, PDFPage } from "pdf-lib";
import type { BillDocument, DocumentLine, Field } from "./billing-document.js";
import { fill, pdfText } from "./billing-format.js";

type PdfLib = typeof import("pdf-lib");

/** The document's colours as #rrggbb, from the --doc-* tokens in global.css. */
export type DocumentColours = Record<
  | "ink"
  | "accent"
  | "onAccent"
  | "heading"
  | "organisation"
  | "totalInk"
  | "totalBg"
  | "bodySoft"
  | "meta"
  | "muted"
  | "tag"
  | "period"
  | "blankLine"
  | "tableBorder"
  | "fieldBorder"
  | "divider",
  string
>;

/** JPEG pictures; see jpegBytes in billing-tool.ts. */
export type DocumentImages = {
  logo: Uint8Array;
  signature: Uint8Array | null;
  stamp: Uint8Array | null;
};

const mm = (value: number) => (value * 72) / 25.4;
const px = (value: number) => value * 0.75;

const pageWidth = mm(210);
const pageHeight = mm(297);
const margin = mm(12);
const contentWidth = pageWidth - 2 * margin;
/** Line height as a multiple of the font size, as in the preview. */
const leading = 1.35;
/** Where the baseline sits in a line box, for Helvetica's (and Arial's) ascent and descent. */
const baselineIn = (size: number) => (size * leading - size * 1.117) / 2 + size * 0.905;

type Run = { text: string; bold?: boolean } | { blank: number } | { box: string };
type Token = { width: number; space: boolean; draw: (x: number, baseline: number) => void };

export async function buildPdf(
  lib: PdfLib,
  doc: BillDocument,
  options: {
    colours: DocumentColours;
    images: DocumentImages;
    number: string;
    pageLabel: string;
    continued: string;
  },
) {
  const pdf = await lib.PDFDocument.create();
  pdf.setTitle(options.number);
  pdf.setAuthor(doc.organisation.name);
  pdf.setSubject(`${doc.title} ${options.number}`);
  pdf.setCreator(doc.organisation.name);
  pdf.setProducer(doc.organisation.name);

  const regular = await pdf.embedFont(lib.StandardFonts.Helvetica);
  const bold = await pdf.embedFont(lib.StandardFonts.HelveticaBold);
  const colour = (name: keyof DocumentColours) => {
    const hex = options.colours[name].replace("#", "");
    const channel = (index: number) => parseInt(hex.slice(index, index + 2), 16) / 255;
    return lib.rgb(channel(0), channel(2), channel(4));
  };
  const logo = await pdf.embedJpg(options.images.logo);
  const signature = options.images.signature ? await pdf.embedJpg(options.images.signature) : null;
  const stamp = options.images.stamp ? await pdf.embedJpg(options.images.stamp) : null;

  // Measured a character at a time: pdf-lib's whole-string width subtracts kerning, which
  // drawText does not apply, so words drawn one after another would run together.
  const widthOf = (value: string, size: number, font: PDFFont) =>
    [...pdfText(value)].reduce(
      (sum, character) => sum + font.widthOfTextAtSize(character, size),
      0,
    );

  // ----- Pages: y is measured down from the top of the page -----
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  // The footer's two parts share a line when they fit, as in the preview, and the website and
  // contact part moves to a second line when they don't. Room for two lines is kept whenever
  // a page number could make them too long.
  const footerSize = 7.5;
  const footerLine = footerSize * leading;
  const footerRight = (number: number, count: number) =>
    count > 1
      ? `${doc.organisation.footer} · ${fill(options.pageLabel, { page: String(number), pages: String(count) })}`
      : doc.organisation.footer;
  const footerFits = (right: string) =>
    widthOf(doc.validity, footerSize, regular) + px(16) + widthOf(right, footerSize, regular) <=
    contentWidth;
  const footerHeight =
    px(12) + px(2) + px(6) + (footerFits(footerRight(99, 99)) ? 1 : 2) * footerLine;
  const bottom = pageHeight - margin - footerHeight;
  /** Redraws the table header when a page break falls inside the table. */
  let onNewPage: (() => void) | null = null;

  const text = (
    value: string,
    x: number,
    baseline: number,
    size: number,
    font: PDFFont,
    name: keyof DocumentColours,
  ) =>
    page.drawText(pdfText(value), {
      x,
      y: pageHeight - baseline,
      size,
      font,
      color: colour(name),
    });
  const rule = (
    x1: number,
    x2: number,
    at: number,
    thickness: number,
    name: keyof DocumentColours,
  ) =>
    page.drawLine({
      start: { x: x1, y: pageHeight - at },
      end: { x: x2, y: pageHeight - at },
      thickness,
      color: colour(name),
    });
  const box = (
    x: number,
    top: number,
    width: number,
    height: number,
    style: { fill?: keyof DocumentColours; border?: keyof DocumentColours; borderWidth?: number },
  ) =>
    page.drawRectangle({
      x,
      y: pageHeight - top - height,
      width,
      height,
      ...(style.fill ? { color: colour(style.fill) } : {}),
      ...(style.border
        ? { borderColor: colour(style.border), borderWidth: style.borderWidth ?? px(1) }
        : {}),
    });
  const image = (picture: PDFImage, x: number, top: number, width: number, height: number) =>
    page.drawImage(picture, { x, y: pageHeight - top - height, width, height });

  // ----- Text that wraps, with bold labels, blank lines and tick boxes -----
  function tokens(runs: Run[], size: number, name: keyof DocumentColours): Token[] {
    const result: Token[] = [];
    for (const run of runs) {
      if ("blank" in run) {
        const width = run.blank;
        result.push({
          width,
          space: false,
          draw: (x, baseline) => rule(x, x + width, baseline + size * 0.22, px(1), "blankLine"),
        });
      } else if ("box" in run) {
        const square = size * 0.72;
        const label = run.box;
        const width = square + size * 0.3 + widthOf(label, size, regular);
        result.push({
          width,
          space: false,
          draw: (x, baseline) => {
            box(x, baseline - square, square, square, { border: "ink", borderWidth: 0.6 });
            text(label, x + square + size * 0.3, baseline, size, regular, name);
          },
        });
        result.push({ width: px(14), space: true, draw: () => {} });
      } else {
        const font = run.bold ? bold : regular;
        for (const part of pdfText(run.text).split(/(\s+)/)) {
          if (part === "") continue;
          if (/^\s+$/.test(part)) {
            result.push({ width: widthOf(" ", size, font), space: true, draw: () => {} });
            continue;
          }
          result.push({
            width: widthOf(part, size, font),
            space: false,
            draw: (x, baseline) => text(part, x, baseline, size, font, name),
          });
        }
      }
    }
    return result;
  }

  /** Split tokens into lines no wider than width; a word longer than a line is broken. */
  function wrap(list: Token[], width: number): Token[][] {
    const lines: Token[][] = [[]];
    let used = 0;
    for (const token of list) {
      let line = lines[lines.length - 1]!;
      if (token.space) {
        if (line.length) {
          line.push(token);
          used += token.width;
        }
        continue;
      }
      if (used + token.width > width && line.length) {
        while (line.length && line[line.length - 1]!.space) used -= line.pop()!.width;
        line = [];
        lines.push(line);
        used = 0;
      }
      line.push(token);
      used += token.width;
    }
    for (const line of lines) {
      while (line.length && line[line.length - 1]!.space) line.pop();
    }
    return lines.filter((line, index) => line.length || index === 0);
  }

  function measureRuns(runs: Run[], width: number, size: number) {
    return wrap(tokens(runs, size, "ink"), width).length * size * leading;
  }

  /** Draw wrapped runs from the given top; returns the height used. */
  function drawRuns(
    runs: Run[],
    x: number,
    top: number,
    width: number,
    size: number,
    name: keyof DocumentColours,
    align: "left" | "right" | "center" = "left",
  ) {
    const lines = wrap(tokens(runs, size, name), width);
    lines.forEach((line, index) => {
      const lineWidth = line.reduce((sum, token) => sum + token.width, 0);
      let cursor =
        align === "right"
          ? x + width - lineWidth
          : align === "center"
            ? x + (width - lineWidth) / 2
            : x;
      const baseline = top + index * size * leading + baselineIn(size);
      for (const token of line) {
        token.draw(cursor, baseline);
        cursor += token.width;
      }
    });
    return lines.length * size * leading;
  }

  /** "Label: value", or a label and a blank line. */
  const lineRuns = (line: DocumentLine, colon = true): Run[] => [
    { text: `${line.label}${colon ? ":" : ""} `, bold: true },
    ...valueRuns(line.value, line.methods),
  ];
  const valueRuns = (value: Field, methods?: string[]): Run[] =>
    value !== null
      ? [{ text: value }]
      : methods
        ? methods.map((method) => ({ box: method }))
        : [{ blank: mm(42) }];

  // ----- Headers -----
  function newPage() {
    page = pdf.addPage([pageWidth, pageHeight]);
    pages.push(page);
    y = margin;
    box(margin, y, contentWidth, px(5), { fill: "accent" });
    y += px(5) + px(14);
    if (pages.length === 1) {
      firstHeader();
    } else {
      // A short header on later pages: who, what and which number.
      const size = 10;
      const left = `${doc.organisation.name} · ${doc.title} (${options.continued})`;
      text(left, margin, y + baselineIn(size), size, bold, "heading");
      const right = `${doc.meta[0]?.label ?? ""} ${options.number}`;
      text(
        right,
        margin + contentWidth - widthOf(right, 8.2, regular),
        y + baselineIn(size),
        8.2,
        regular,
        "meta",
      );
      y += size * leading + px(10);
      rule(margin, margin + contentWidth, y + px(1), px(2), "accent");
      y += px(2) + px(14);
    }
    onNewPage?.();
  }

  function firstHeader() {
    const org = doc.organisation;
    const logoWidth = px(66);
    const logoHeight = (logo.height / logo.width) * logoWidth;
    const gap = px(13);

    const headLines: { runs: Run[]; size: number; name: keyof DocumentColours; before: number }[] =
      [
        { runs: [{ text: doc.title, bold: true }], size: 19, name: "heading", before: 0 },
        { runs: [{ text: doc.tag }], size: 8, name: "tag", before: px(2) },
        ...doc.meta.map((line, index) => ({
          runs: lineRuns(line, false),
          size: 8.2,
          name: "meta" as const,
          before: index === 0 ? px(7) + px(3) : px(3),
        })),
      ];
    const natural = (runs: Run[], size: number) =>
      tokens(runs, size, "ink").reduce((sum, token) => sum + token.width, 0);
    const headWidth = Math.min(
      contentWidth * 0.45,
      Math.max(px(140), ...headLines.map((line) => natural(line.runs, line.size))),
    );
    const orgWidth = contentWidth - logoWidth - headWidth - 2 * gap;
    const orgLines: { runs: Run[]; size: number; name: keyof DocumentColours; before: number }[] = [
      { runs: [{ text: org.name, bold: true }], size: 21, name: "accent", before: 0 },
      {
        runs: [{ text: org.description, bold: true }],
        size: 9.5,
        name: "organisation",
        before: px(2),
      },
      { runs: [{ text: org.address }], size: 7.7, name: "muted", before: px(3) },
      { runs: [{ text: org.contact }], size: 7.7, name: "muted", before: px(3) },
    ];
    const heightOf = (list: typeof orgLines, width: number) =>
      list.reduce((sum, line) => sum + line.before + measureRuns(line.runs, width, line.size), 0);
    const orgHeight = heightOf(orgLines, orgWidth);
    const headHeight = heightOf(headLines, headWidth);
    const height = Math.max(logoHeight, orgHeight, headHeight);

    image(logo, margin, y + (height - logoHeight) / 2, logoWidth, logoHeight);
    let top = y + (height - orgHeight) / 2;
    for (const line of orgLines) {
      top += line.before;
      top += drawRuns(line.runs, margin + logoWidth + gap, top, orgWidth, line.size, line.name);
    }
    top = y + (height - headHeight) / 2;
    const headX = margin + contentWidth - headWidth;
    for (const line of headLines) {
      top += line.before;
      top += drawRuns(line.runs, headX, top, headWidth, line.size, line.name, "right");
    }
    y += height + px(10);
    rule(margin, margin + contentWidth, y + px(1), px(2), "accent");
    y += px(2);

    // Who the document is for.
    y += px(14);
    const partyGap = px(10);
    const partyWidth = (contentWidth - partyGap) / 2;
    const padX = px(9);
    const padY = px(7);
    const innerWidth = partyWidth - 2 * padX;
    const labelHeight = 7.5 * leading + px(6);
    const blankHeight = px(8) + 10 * leading;
    const partyHeights = doc.parties.map(
      (party) =>
        labelHeight +
        (party.lines.length
          ? party.lines.reduce(
              (sum, line) => sum + measureRuns([{ text: line }], innerWidth, 10),
              0,
            )
          : blankHeight),
    );
    const partyHeight = Math.max(px(54), ...partyHeights.map((height) => height + 2 * padY));
    doc.parties.forEach((party, index) => {
      const x = margin + index * (partyWidth + partyGap);
      box(x, y, partyWidth, partyHeight, { border: "fieldBorder" });
      let top = y + padY;
      top += drawRuns(
        [{ text: party.label.toUpperCase(), bold: true }],
        x + padX,
        top,
        innerWidth,
        7.5,
        "accent",
      );
      top += px(6);
      if (party.lines.length) {
        for (const line of party.lines)
          top += drawRuns([{ text: line }], x + padX, top, innerWidth, 10, "ink");
      } else {
        rule(x + padX, x + padX + innerWidth, top + blankHeight - px(2), px(1), "blankLine");
      }
    });
    y += partyHeight + px(14);
  }

  /** Start a new page when the next block of this height doesn't fit above the footer. */
  const ensure = (height: number) => {
    if (y + height > bottom) newPage();
  };

  newPage();

  // ----- Services table -----
  const sizes = [0.07, 0.49, 0.08, 0.17, 0.19].map((share) => share * contentWidth);
  const columnX = sizes.map(
    (_, index) => margin + sizes.slice(0, index).reduce((a, b) => a + b, 0),
  );
  const cellPad = px(9);
  const descriptionWidth = sizes[1]! - 2 * cellPad;

  function tableHeader() {
    const c = doc.columns;
    const height = 2 * px(8) + 9 * leading;
    box(margin, y, contentWidth, height, { fill: "accent" });
    [c.serial, c.description, c.quantity, c.unitPrice, c.amount].forEach((label, index) => {
      drawRuns(
        [{ text: label, bold: true }],
        columnX[index]! + cellPad,
        y + px(8),
        sizes[index]! - 2 * cellPad,
        9,
        "onAccent",
      );
    });
    y += height;
  }

  const sectionSize = 10.5;
  ensure(sectionSize * leading + px(7) + 2 * px(8) + 9 * leading + 40);
  drawRuns(
    [{ text: doc.servicesTitle, bold: true }],
    margin,
    y,
    contentWidth,
    sectionSize,
    "accent",
  );
  y += sectionSize * leading + px(7);
  tableHeader();
  onNewPage = tableHeader;

  const cellBorders = (top: number, height: number, spans: number[]) => {
    let x = margin;
    for (const width of spans) {
      box(x, top, width, height, { border: "tableBorder" });
      x += width;
    }
  };

  for (const row of doc.rows) {
    const height = measureRuns([{ text: row.description }], descriptionWidth, 10) + 2 * cellPad;
    ensure(height);
    cellBorders(y, height, sizes);
    const cells: [string, "left" | "right" | "center"][] = [
      [row.serial, "center"],
      [row.description, "left"],
      [row.quantity, "center"],
      [row.unitPrice, "right"],
      [row.amount, "right"],
    ];
    cells.forEach(([value, align], index) => {
      if (value)
        drawRuns(
          [{ text: value }],
          columnX[index]! + cellPad,
          y + cellPad,
          sizes[index]! - 2 * cellPad,
          10,
          "ink",
          align,
        );
    });
    y += height;
  }
  for (let index = 0; index < doc.blankRows; index += 1) {
    const height = px(24);
    ensure(height);
    cellBorders(y, height, sizes);
    y += height;
  }
  // ----- Signature and stamp, measured now and drawn at the bottom of the last page -----
  // The space is kept even when both are empty, to sign and stamp by hand.
  const signWidth = mm(64);
  const signatureWidth = mm(54);
  const signatureHeight = signature ? (signature.height / signature.width) * signatureWidth : 0;
  const signLines = doc.signature
    ? [
        { text: doc.signature.label, bold: true },
        ...doc.signature.lines.map((line) => ({ text: line })),
      ]
    : [];
  const signTextHeight = signLines.reduce(
    (sum, line) => sum + px(2) + measureRuns([line], signWidth, 8.5),
    0,
  );
  const leftHeight = doc.signature
    ? (signature ? signatureHeight + px(2) : 0) + px(1) + px(4) + signTextHeight
    : 0;
  let stampWidth = 0;
  let stampHeight = 0;
  if (stamp) {
    // Its pixels at their CSS size, scaled down to fit 40 x 34mm, as in the preview.
    const scale = Math.min(1, mm(40) / px(stamp.width), mm(34) / px(stamp.height));
    stampWidth = px(stamp.width) * scale;
    stampHeight = px(stamp.height) * scale;
  }
  const signHeight = Math.max(mm(34), px(20) + Math.max(leftHeight, stampHeight));
  // The last block of content keeps the signing space with it, so a page never holds only
  // that space: when they don't fit together, both move to the next page.
  const lastBlock = doc.extras.length ? "extras" : doc.payment ? "payment" : "summary";
  const withSign = (block: string) => (block === lastBlock ? signHeight : 0);

  // The totals, the service period and the amount in words stay together: if they don't fit
  // under the last service line, they move to the next page as one block.
  const summaryHeights = doc.summary.map((row) => 10 * leading + 2 * (row.total ? px(10) : px(6)));
  const periodRuns = doc.servicePeriod ? lineRuns(doc.servicePeriod) : null;
  const periodHeight = periodRuns ? px(6) + measureRuns(periodRuns, contentWidth, 8) : 0;
  // Amount in words; when it is empty, a full-width line below the label.
  const wordsLabel: Run[] = [{ text: `${doc.words.label}: `, bold: true }];
  const wordsRuns: Run[] =
    doc.words.value !== null ? [...wordsLabel, { text: doc.words.value }] : wordsLabel;
  const wordsExtra = doc.words.value === null ? px(8) + 9 * leading : 0;
  const wordsHeight = px(8) + measureRuns(wordsRuns, contentWidth, 9) + wordsExtra;
  ensure(
    summaryHeights.reduce((a, b) => a + b, 0) + periodHeight + wordsHeight + withSign("summary"),
  );

  const labelSpan = sizes.slice(0, 4).reduce((a, b) => a + b, 0);
  for (const row of doc.summary) {
    const padY = row.total ? px(10) : px(6);
    const height = 10 * leading + 2 * padY;
    ensure(height);
    if (row.total) box(margin, y, contentWidth, height, { fill: "totalBg" });
    cellBorders(y, height, [labelSpan, sizes[4]!]);
    const font = { text: "", bold: Boolean(row.total) };
    const name = row.total ? "totalInk" : "bodySoft";
    drawRuns(
      [{ ...font, text: row.label }],
      margin + cellPad,
      y + padY,
      labelSpan - 2 * cellPad,
      10,
      name,
      "right",
    );
    drawRuns(
      [{ ...font, text: row.value }],
      columnX[4]! + cellPad,
      y + padY,
      sizes[4]! - 2 * cellPad,
      10,
      name,
      "right",
    );
    y += height;
  }
  onNewPage = null;

  // ----- After the table -----
  if (periodRuns) {
    y += px(6);
    y += drawRuns(periodRuns, margin, y, contentWidth, 8, "period");
  }
  y += px(8);
  y += drawRuns(wordsRuns, margin, y, contentWidth, 9, "bodySoft");
  if (wordsExtra) {
    y += wordsExtra;
    rule(margin, margin + contentWidth, y - px(2), px(1), "blankLine");
  }

  if (doc.payment) {
    const { title, lines } = doc.payment;
    const linesHeight = lines.reduce(
      (sum, line) => sum + px(4) + measureRuns(lineRuns(line), contentWidth, 10),
      0,
    );
    const height = px(14) + px(9) + 9 * leading + px(5) + linesHeight;
    ensure(height + withSign("payment"));
    y += px(14);
    rule(margin, margin + contentWidth, y, px(1), "divider");
    y += px(9);
    y += drawRuns([{ text: title, bold: true }], margin, y, contentWidth, 9, "accent");
    y += px(5) - px(4);
    for (const line of lines) {
      y += px(4);
      y += drawRuns(lineRuns(line), margin, y, contentWidth, 10, "ink");
    }
  }

  for (const [index, extra] of doc.extras.entries()) {
    const paragraphs = extra.text.split("\n");
    const bodyHeight = paragraphs.reduce(
      (sum, part) => sum + measureRuns([{ text: part || " " }], contentWidth, 8.5),
      0,
    );
    const height = px(12) + 9 * leading + px(3) + bodyHeight;
    const last = index === doc.extras.length - 1;
    ensure(Math.min(height + (last ? withSign("extras") : 0), bottom - margin));
    y += px(12);
    y += drawRuns([{ text: extra.title, bold: true }], margin, y, contentWidth, 9, "accent");
    y += px(3);
    for (const part of paragraphs) {
      const partHeight = measureRuns([{ text: part || " " }], contentWidth, 8.5);
      ensure(partHeight);
      y += drawRuns([{ text: part || " " }], margin, y, contentWidth, 8.5, "ink");
    }
  }

  ensure(signHeight);
  const signBottom = bottom;
  if (doc.signature) {
    let top = signBottom - leftHeight;
    if (signature) {
      image(signature, margin, top, signatureWidth, signatureHeight);
      top += signatureHeight + px(2);
    }
    rule(margin, margin + signWidth, top + px(0.5), px(1), "ink");
    top += px(1) + px(4);
    for (const line of signLines) {
      top += px(1);
      top += drawRuns([line], margin, top, signWidth, 8.5, "ink");
      top += px(1);
    }
  }
  if (stamp) {
    image(
      stamp,
      margin + contentWidth - stampWidth,
      signBottom - stampHeight,
      stampWidth,
      stampHeight,
    );
  }

  // ----- Footer on every page, with page numbers when there is more than one -----
  pages.forEach((footerPage, index) => {
    page = footerPage;
    const right = footerRight(index + 1, pages.length);
    const oneLine = footerFits(right);
    // Anchored to the bottom margin.
    const textTop = pageHeight - margin - (oneLine ? 1 : 2) * footerLine;
    rule(margin, margin + contentWidth, textTop - px(6) - px(1), px(2), "accent");
    drawRuns([{ text: doc.validity }], margin, textTop, contentWidth, footerSize, "muted");
    if (oneLine) {
      drawRuns([{ text: right }], margin, textTop, contentWidth, footerSize, "muted", "right");
    } else {
      drawRuns([{ text: right }], margin, textTop + footerLine, contentWidth, footerSize, "muted");
    }
  });

  return pdf.save();
}
