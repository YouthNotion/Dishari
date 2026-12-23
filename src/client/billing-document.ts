// The bill or receipt as data: what it says, with no layout. The on-screen preview
// (documentHtml, below) and the saved PDF (billing-pdf.ts) are both drawn from it, so they
// always show the same text. Kept free of DOM access so it can be tested directly.

/** A value printed on the document; null prints a blank line to fill in by hand. */
export type Field = string | null;

export type DocumentLine = {
  label: string;
  value: Field;
  /** Payment methods printed as tick boxes when no method was chosen. */
  methods?: string[];
};

export type BillDocument = {
  organisation: {
    name: string;
    description: string;
    address: string;
    /** "Phone …; email …" under the address. */
    contact: string;
    /** The website, email and phone in the footer. */
    footer: string;
  };
  logoAlt: string;
  title: string;
  tag: string;
  /** Number, date and references, beside the title. */
  meta: (DocumentLine & { date?: boolean })[];
  /** Who the document is for, and their contact details; no lines prints a blank. */
  parties: { label: string; lines: string[] }[];
  servicesTitle: string;
  columns: {
    serial: string;
    description: string;
    quantity: string;
    unitPrice: string;
    amount: string;
  };
  rows: {
    serial: string;
    description: string;
    quantity: string;
    unitPrice: string;
    amount: string;
  }[];
  /** Empty rows to write in, printed when no service line was filled in. */
  blankRows: number;
  /** Subtotal, discount, tax and the total, which is last. */
  summary: { label: string; value: string; total?: boolean }[];
  servicePeriod: DocumentLine | null;
  words: DocumentLine;
  payment: { title: string; lines: DocumentLine[] } | null;
  /** Payment instructions and notes, printed as entered. */
  extras: { title: string; text: string }[];
  /** Printed only when a signature, signer or designation was added. */
  signature: { label: string; lines: string[]; image: boolean } | null;
  stamp: boolean;
  validity: string;
  /** A warning printed at the top when a field holds an invalid value. */
  draft: string | null;
};

export const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** A line to write on by hand, printed in place of an empty field. */
const blank = (block = false) =>
  `<span class="bill-print__blank${block ? " bill-print__blank--block" : ""}"></span>`;

const fieldHtml = (value: Field, block = false) =>
  value === null ? blank(block) : escapeHtml(value);

function lineHtml(line: DocumentLine) {
  const value =
    line.value === null && line.methods
      ? `<span class="bill-print__methods">${line.methods
          .map((option) => `<span>☐ ${escapeHtml(option)}</span>`)
          .join("")}</span>`
      : fieldHtml(line.value);
  return `<p><b>${escapeHtml(line.label)}:</b> ${value}</p>`;
}

/**
 * The preview's HTML. The signature and stamp are empty canvases marked
 * data-signature-copy and data-stamp-copy, for the caller to draw into.
 */
export function documentHtml(
  doc: BillDocument,
  images: {
    signature: { width: number; height: number };
    stamp: { width: number; height: number };
  },
) {
  const { organisation: org } = doc;
  const meta = doc.meta
    .map((line) => {
      const value = fieldHtml(line.value);
      return `<p><b>${escapeHtml(line.label)}</b> ${line.date ? `<span class="bill-print__date">${value}</span>` : value}</p>`;
    })
    .join("");
  const parties = doc.parties
    .map(
      (party) =>
        `<div class="bill-print__field"><div class="bill-print__label">${escapeHtml(party.label)}</div><div>${party.lines.length ? party.lines.map(escapeHtml).join("<br>") : blank(true)}</div></div>`,
    )
    .join("");
  const c = doc.columns;
  const rows = doc.rows
    .map(
      (row) => `
      <tr>
        <td class="bill-print__sl">${escapeHtml(row.serial)}</td>
        <td>${escapeHtml(row.description)}</td>
        <td class="bill-print__qty">${escapeHtml(row.quantity)}</td>
        <td class="bill-print__unit">${escapeHtml(row.unitPrice)}</td>
        <td class="bill-print__money">${escapeHtml(row.amount)}</td>
      </tr>`,
    )
    .join("");
  const blankRows =
    `<tr class="is-blank"><td></td><td></td><td></td><td></td><td></td></tr>`.repeat(doc.blankRows);
  const summary = doc.summary
    .map(
      (row) =>
        `<tr class="${row.total ? "bill-print__total" : "bill-print__sub"}"><td colspan="4" class="bill-print__money">${escapeHtml(row.label)}</td><td class="bill-print__money">${escapeHtml(row.value)}</td></tr>`,
    )
    .join("");
  const period = doc.servicePeriod
    ? `<p class="bill-print__period"><b>${escapeHtml(doc.servicePeriod.label)}:</b> ${fieldHtml(doc.servicePeriod.value)}</p>`
    : "";
  const payment = doc.payment
    ? `<div class="bill-print__payment"><h3>${escapeHtml(doc.payment.title)}</h3>${doc.payment.lines.map(lineHtml).join("")}</div>`
    : "";
  const extras = doc.extras
    .map(
      (extra) =>
        `<div class="bill-print__extra"><h3>${escapeHtml(extra.title)}</h3>${escapeHtml(extra.text)}</div>`,
    )
    .join("");
  const signature = doc.signature
    ? `<div>
        ${doc.signature.image ? `<canvas class="bill-print__signature" width="${images.signature.width}" height="${images.signature.height}" data-signature-copy></canvas>` : ""}
        <div class="bill-print__sign-line">
          <p><b>${escapeHtml(doc.signature.label)}</b></p>
          ${doc.signature.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}
        </div>
      </div>`
    : "";
  const stamp = doc.stamp
    ? `<canvas class="bill-print__stamp" width="${images.stamp.width}" height="${images.stamp.height}" data-stamp-copy></canvas>`
    : "";

  return `
    <article class="bill-print">
      ${doc.draft ? `<p class="bill-print__draft">${escapeHtml(doc.draft)}</p>` : ""}
      <div class="bill-print__topline"></div>
      <header class="bill-print__brand">
        <img class="bill-print__logo" src="/img/logo.png" alt="${escapeHtml(doc.logoAlt)}">
        <div class="bill-print__org">
          <h2>${escapeHtml(org.name)}</h2>
          <div class="bill-print__name">${escapeHtml(org.description)}</div>
          <div class="bill-print__address">${escapeHtml(org.address)}</div>
          <div class="bill-print__contact">${escapeHtml(org.contact)}</div>
        </div>
        <div class="bill-print__head">
          <div class="bill-print__title">${escapeHtml(doc.title)}</div>
          <div class="bill-print__tag">${escapeHtml(doc.tag)}</div>
          <div class="bill-print__meta">${meta}</div>
        </div>
      </header>
      <section class="bill-print__parties">${parties}</section>
      <div class="bill-print__section-title">${escapeHtml(doc.servicesTitle)}</div>
      <table class="bill-print__table"><thead><tr><th class="bill-print__sl">${escapeHtml(c.serial)}</th><th>${escapeHtml(c.description)}</th><th class="bill-print__qty">${escapeHtml(c.quantity)}</th><th class="bill-print__unit">${escapeHtml(c.unitPrice)}</th><th class="bill-print__money">${escapeHtml(c.amount)}</th></tr></thead>
        <tbody>${rows}${blankRows}${summary}</tbody>
      </table>
      ${period}
      <p class="bill-print__words"><b>${escapeHtml(doc.words.label)}:</b> ${fieldHtml(doc.words.value, true)}</p>
      ${payment}
      ${extras}
      <div class="bill-print__sign">${signature}${stamp}</div>
      <footer class="bill-print__footer">
        <span>${escapeHtml(doc.validity)}</span>
        <span>${escapeHtml(org.footer)}</span>
      </footer>
    </article>`;
}
