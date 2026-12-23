import {
  amountInWords,
  documentNumber,
  fill,
  isPrintable,
  money,
  retypeDocumentNumber,
  type DocumentKind,
} from "./billing-format.js";
import { documentHtml, type BillDocument } from "./billing-document.js";
import { buildPdf, type DocumentColours } from "./billing-pdf.js";

type BillingLine = {
  description: string;
  /** The quantity as typed; empty means one when a price is given. */
  quantity: string;
  unitPriceCents: number | null;
  totalCents: number | null;
};

/** Text and organisation details from src/content.json, in the page's #billing-text block. */
type BillingText = {
  organisation: Record<"name" | "description" | "address" | "phone" | "email" | "website", string>;
  document: Record<string, string> & { paymentMethods: string[] };
  messages: Record<string, string>;
};

/** Width of an A4 sheet in CSS pixels (210mm at 96 pixels per inch). */
const paperWidth = (210 / 25.4) * 96;
/** Rows printed for handwriting when no service line has been filled in. */
const blankRows = 5;

const root = document.querySelector<HTMLElement>("[data-billing-tool]");
const form = root?.querySelector<HTMLFormElement>("[data-billing-form]");
const preview = root?.querySelector<HTMLElement>("[data-preview]");
const viewport = root?.querySelector<HTMLElement>("[data-preview-viewport]");
const paper = root?.querySelector<HTMLElement>("[data-document]");
const pad = root?.querySelector<HTMLCanvasElement>("[data-signature-pad]");
const padContext = pad?.getContext("2d");
const text = readText();

function readText(): BillingText | null {
  try {
    return JSON.parse(document.getElementById("billing-text")?.textContent ?? "null");
  } catch {
    return null;
  }
}

if (root && form && preview && viewport && paper && pad && padContext && text) {
  const { organisation: site, document: t, messages } = text;
  const documentType = form.querySelector<HTMLSelectElement>("[name='documentType']")!;
  const amountReceived = form.querySelector<HTMLInputElement>("[name='amountReceived']")!;
  const discount = form.querySelector<HTMLInputElement>("[name='discount']")!;
  const lines = form.querySelector<HTMLElement>("[data-lines]")!;
  const upload = form.querySelector<HTMLInputElement>("[data-signature-upload]");
  const status = root.querySelector<HTMLElement>("[data-billing-status]");
  const stampUpload = form.querySelector<HTMLInputElement>("[data-stamp-upload]");
  const stampClear = form.querySelector<HTMLButtonElement>("[data-stamp-clear]");
  /** The uploaded stamp, kept at a size that prints sharply at 40mm. */
  const stamp = document.createElement("canvas");
  let hasSignature = false;
  let hasStamp = false;

  /** The document as last drawn in the preview; Save as PDF draws the same document. */
  let lastDocument: BillDocument | null = null;

  /** Format a date input's YYYY-MM-DD value, or "" when it is empty or partial. */
  const dateLabel = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  };

  /** Parse an amount in taka into poisha; null when empty or not a valid amount. */
  const cents = (value: string) => {
    if (value.trim() === "") return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) : null;
  };

  // ----- Numeric fields -----
  // Money, counts and percentages accept only what they can hold. Typing or pasting
  // anything else is blocked; pasted commas and spaces are dropped and Bengali digits
  // become ASCII digits.
  type NumericKind = "money" | "count" | "percent" | "day" | "month" | "year";
  const numericShape: Record<NumericKind, RegExp> = {
    money: /^\d{0,8}(\.\d{0,2})?$/,
    count: /^\d{0,4}$/,
    percent: /^\d{0,3}(\.\d{0,2})?$/,
    day: /^\d{0,2}$/,
    month: /^\d{0,2}$/,
    year: /^\d{0,4}$/,
  };
  /** Largest value each kind accepts while typing. */
  const numericLimit: Partial<Record<NumericKind, number>> = { percent: 100, day: 31, month: 12 };
  const numericKind = (target: EventTarget | null): NumericKind | null => {
    if (!(target instanceof HTMLInputElement)) return null;
    const kind = target.dataset.numeric;
    return kind && Object.hasOwn(numericShape, kind) ? (kind as NumericKind) : null;
  };
  const normalizeDigits = (text: string) =>
    text.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6)).replace(/[,\s]/g, "");
  const fitsKind = (kind: NumericKind, value: string) =>
    numericShape[kind].test(value) && Number(value || 0) <= (numericLimit[kind] ?? Infinity);

  form.addEventListener("beforeinput", (event) => {
    const input = event.target as HTMLInputElement;
    const kind = numericKind(input);
    // Deleting, undoing and redoing are always allowed.
    if (!kind || !event.inputType.startsWith("insert")) return;
    const raw = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
    if (raw === "") return;
    const text = normalizeDigits(raw);
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const next = input.value.slice(0, start) + text + input.value.slice(end);
    if (!fitsKind(kind, next)) {
      event.preventDefault();
    } else if (text !== raw) {
      // Insert the cleaned text instead of what was typed or pasted.
      event.preventDefault();
      input.setRangeText(text, start, end, "end");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });

  /** The validation message for a numeric field's value, or "" when it is acceptable. */
  function numericError(input: HTMLInputElement) {
    const kind = numericKind(input);
    const value = input.value;
    // Date parts are checked together, as a date, by checkDates.
    if (!kind || value === "" || kind === "day" || kind === "month" || kind === "year") return "";
    if (!fitsKind(kind, value) || !/\d/.test(value)) {
      return kind === "percent"
        ? messages.percent
        : kind === "count"
          ? messages.count
          : messages.money;
    }
    if (kind === "count" && Number(value) < 1) return messages.countMinimum;
    return "";
  }
  // ----- Dates (day, month, year boxes from src/tags/date-fields.marko) -----
  const dateParts = (group: Element) =>
    [...group.querySelectorAll<HTMLInputElement>("input")].map((input) => input.value.trim());

  /** A date group's value as YYYY-MM-DD, or "" when it is empty or not a real date. */
  function dateValue(name: string) {
    const group = form!.querySelector(`[data-date="${name}"]`);
    if (!group) return "";
    const [day = "", month = "", year = ""] = dateParts(group);
    const d = Number(day);
    const m = Number(month);
    const y = Number(year);
    if (!day || !month || year.length !== 4 || y < 1900 || y > 2100) return "";
    if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return "";
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  /** Validate every date group; the message goes on its day box, which gets the focus. */
  function checkDates() {
    for (const group of form!.querySelectorAll<HTMLElement>("[data-date]")) {
      const boxes = [...group.querySelectorAll<HTMLInputElement>("input")];
      const empty = dateParts(group).every((part) => part === "");
      let message = "";
      if (empty && group.dataset.required !== undefined) {
        message = messages.dateRequired;
      } else if (!empty && !dateValue(group.dataset.date ?? "")) {
        message = messages.dateInvalid;
      }
      boxes.forEach((box, index) => box.setCustomValidity(index === 0 ? message : ""));
    }
  }

  function fieldValue(name: string) {
    return (
      form!
        .querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
          `[name="${name}"]`,
        )
        ?.value.trim() ?? ""
    );
  }

  const kindOf = (): DocumentKind => (documentType.value === "receipt" ? "receipt" : "bill");
  /** The document number, made when the page opens. It is printed but not edited. */
  let number = documentNumber(kindOf());
  /** Set once the document has been saved as a PDF: its number belongs to that copy. */
  let numberUsed = false;

  function updateDocumentType() {
    const type = kindOf();
    // The number keeps its date and time and takes the document type's prefix.
    number = retypeDocumentNumber(number, type);
    for (const element of form!.querySelectorAll<HTMLElement>("[data-only]")) {
      const hidden = element.dataset.only !== type;
      element.hidden = hidden;
      // Disabled controls are left out of validation, so a stale value in a field of the
      // other document type cannot block saving.
      for (const control of element.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        "input, textarea, select",
      )) {
        control.disabled = hidden;
      }
    }
  }

  function updateRemoveButtons() {
    const rows = lines.querySelectorAll<HTMLElement>("[data-line]");
    for (const button of lines.querySelectorAll<HTMLButtonElement>("[data-remove-line]")) {
      button.disabled = rows.length <= 1;
    }
  }

  /** Service lines with anything filled in. Invalid numbers are flagged by the inputs. */
  function readLines(): BillingLine[] {
    return [...lines.querySelectorAll<HTMLElement>("[data-line]")]
      .map((row) => {
        const value = (name: string) =>
          row.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value.trim() ?? "";
        const description = value("description");
        const quantity = value("quantity");
        const unitPriceCents = cents(value("unitPrice"));
        const count = quantity === "" ? 1 : Number(quantity);
        const totalCents =
          unitPriceCents !== null && Number.isSafeInteger(count) && count >= 1
            ? unitPriceCents * count
            : null;
        const filled = Boolean(description || quantity || value("unitPrice"));
        return { line: { description, quantity, unitPriceCents, totalCents }, filled };
      })
      .filter(({ filled }) => filled)
      .map(({ line }) => line);
  }

  let wasReady: boolean | undefined;
  function announce(ready: boolean) {
    if (!status || ready === wasReady) return;
    wasReady = ready;
    status.textContent = ready ? messages.ready : messages.fixField;
  }

  /** What the document says, from the form's current values. */
  function buildDocument(values: {
    isReceipt: boolean;
    ready: boolean;
    serviceLines: BillingLine[];
    subtotalCents: number | null;
    discountCents: number | null;
    taxRate: number | null;
    taxCents: number | null;
    totalCents: number | null;
    receivedCents: number | null;
  }): BillDocument {
    const { isReceipt, serviceLines, totalCents, receivedCents } = values;
    const taka = (amount: number | null) =>
      amount !== null ? `${t.currency} ${money(amount)}` : null;
    const optional = (label: string, value: string) => (value ? [{ label, value }] : []);

    const summary: BillDocument["summary"] = [];
    if (values.discountCents || values.taxRate !== null) {
      summary.push({
        label: t.subtotal,
        value: values.subtotalCents !== null ? money(values.subtotalCents) : "",
      });
      if (values.discountCents) {
        summary.push({ label: t.discount, value: `− ${money(values.discountCents)}` });
      }
      if (values.taxRate !== null) {
        summary.push({
          label: fill(t.tax, { rate: String(values.taxRate) }),
          value: values.taxCents !== null ? money(values.taxCents) : "",
        });
      }
    }
    summary.push({
      label: isReceipt ? t.receiptTotal : t.billTotal,
      value: taka(totalCents) ?? "",
      total: true,
    });

    // A receipt states the amount received in words; a bill states the total due.
    const wordsCents = isReceipt ? receivedCents : totalCents;
    const method = fieldValue("paymentMethod");
    const signer = fieldValue("signerName");
    const designation = fieldValue("signerDesignation");
    const extras = [
      ...(!isReceipt && fieldValue("paymentInstructions")
        ? [{ title: t.paymentInstructions, text: fieldValue("paymentInstructions") }]
        : []),
      ...(fieldValue("notes") ? [{ title: t.notes, text: fieldValue("notes") }] : []),
    ];

    return {
      organisation: {
        name: site.name,
        description: site.description,
        address: site.address,
        contact: fill(t.contact, { phone: site.phone, email: site.email }),
        footer: [site.website.replace(/^https?:\/\//, ""), site.email, site.phone].join(" · "),
      },
      logoAlt: t.logoAlt,
      title: isReceipt ? t.receiptTitle : t.billTitle,
      tag: isReceipt ? t.receiptTag : t.billTag,
      meta: [
        { label: isReceipt ? t.receiptNumber : t.billNumber, value: number },
        { label: t.date, value: dateLabel(dateValue("issueDate")) || null, date: true },
        ...(isReceipt
          ? optional(t.againstBill, fieldValue("againstBill"))
          : optional(t.dueDate, dateLabel(dateValue("dueDate")))),
        ...optional(t.customerReference, fieldValue("customerReference")),
      ],
      parties: [
        {
          label: isReceipt ? t.receivedFrom : t.billTo,
          lines: fieldValue("recipient") ? [fieldValue("recipient")] : [],
        },
        {
          label: t.addressContact,
          lines: ["recipientAddress", "recipientPhone", "recipientEmail"]
            .map(fieldValue)
            .filter(Boolean),
        },
      ],
      servicesTitle: t.servicesTitle,
      columns: {
        serial: t.serialColumn,
        description: t.descriptionColumn,
        quantity: t.quantityColumn,
        unitPrice: t.unitPriceColumn,
        amount: t.amountColumn,
      },
      rows: serviceLines.map((line, index) => ({
        serial: String(index + 1),
        description: line.description,
        quantity: line.quantity || (line.unitPriceCents !== null ? "1" : ""),
        unitPrice: line.unitPriceCents !== null ? money(line.unitPriceCents) : "",
        amount: line.totalCents !== null ? money(line.totalCents) : "",
      })),
      blankRows: serviceLines.length ? 0 : blankRows,
      summary,
      servicePeriod: fieldValue("servicePeriod")
        ? { label: t.servicePeriod, value: fieldValue("servicePeriod") }
        : null,
      words: {
        label: isReceipt ? t.receiptWords : t.billWords,
        value: wordsCents !== null ? amountInWords(wordsCents) : null,
      },
      payment: isReceipt
        ? {
            title: t.paymentTitle,
            lines: [
              { label: t.amountReceived, value: taka(receivedCents) },
              { label: t.paymentDate, value: dateLabel(dateValue("paymentDate")) || null },
              { label: t.paymentMethod, value: method || null, methods: t.paymentMethods },
              { label: t.paymentReference, value: fieldValue("paymentReference") || null },
              ...optional(t.paymentProvider, fieldValue("paymentProvider")),
              {
                label: t.balanceDue,
                value:
                  totalCents !== null && receivedCents !== null
                    ? taka(totalCents - receivedCents)
                    : null,
              },
            ],
          }
        : null,
      extras,
      // Nothing is printed for a signature or stamp that was not added: staff may sign and
      // stamp the paper by hand, or not at all.
      signature:
        hasSignature || signer || designation
          ? {
              label: isReceipt ? t.receiptSignature : t.billSignature,
              lines: [signer, designation].filter(Boolean),
              image: hasSignature,
            }
          : null,
      stamp: hasStamp,
      validity: fill(t.validity, { name: site.name }),
      draft: values.ready ? null : t.draft,
    };
  }

  function render() {
    const isReceipt = documentType.value === "receipt";
    const serviceLines = readLines();
    const priced = serviceLines.filter((line) => line.totalCents !== null);
    const subtotalCents = priced.length
      ? priced.reduce((total, line) => total + (line.totalCents ?? 0), 0)
      : null;
    const discountCents = cents(discount.value);
    const taxRate = Number(fieldValue("taxRate"));
    const hasTax = fieldValue("taxRate") !== "" && Number.isFinite(taxRate) && taxRate > 0;

    for (const input of form!.querySelectorAll<HTMLInputElement>("[data-numeric]")) {
      input.setCustomValidity(numericError(input));
    }
    // The PDF's fonts print English and Western European text only.
    for (const control of form!.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      "input:not([type=file]):not([data-numeric]), textarea",
    )) {
      control.setCustomValidity(isPrintable(control.value) ? "" : messages.englishOnly);
    }
    checkDates();
    if (
      !discount.validationMessage &&
      subtotalCents !== null &&
      discountCents !== null &&
      discountCents > subtotalCents
    ) {
      discount.setCustomValidity(messages.discountTooHigh);
    }
    const afterDiscount =
      subtotalCents === null ? null : Math.max(0, subtotalCents - (discountCents ?? 0));
    const taxCents =
      afterDiscount !== null && hasTax ? Math.round((afterDiscount * taxRate) / 100) : null;
    const totalCents = afterDiscount === null ? null : afterDiscount + (taxCents ?? 0);

    const receivedCents = isReceipt ? cents(amountReceived.value) : null;
    if (!amountReceived.validationMessage && isReceipt) {
      if (receivedCents === 0) {
        amountReceived.setCustomValidity(messages.receivedZero);
      } else if (receivedCents !== null && totalCents !== null && receivedCents > totalCents) {
        amountReceived.setCustomValidity(messages.receivedTooHigh);
      }
    }
    const ready = form!.checkValidity();

    const doc = buildDocument({
      isReceipt,
      ready,
      serviceLines,
      subtotalCents,
      discountCents,
      taxRate: hasTax ? taxRate : null,
      taxCents,
      totalCents,
      receivedCents,
    });
    lastDocument = doc;
    paper!.innerHTML = documentHtml(doc, { signature: pad!, stamp });
    paper!
      .querySelector<HTMLCanvasElement>("[data-signature-copy]")
      ?.getContext("2d")
      ?.drawImage(pad!, 0, 0);
    paper!
      .querySelector<HTMLCanvasElement>("[data-stamp-copy]")
      ?.getContext("2d")
      ?.drawImage(stamp, 0, 0);
    announce(ready);
  }

  /**
   * Redraw after a change made by staff. The first change after saving starts the next
   * document, so it gets a new number; saving again without changes keeps the number.
   */
  function update() {
    if (numberUsed) {
      number = documentNumber(kindOf());
      numberUsed = false;
      // Replace the "number used" message with the usual status.
      wasReady = undefined;
    }
    render();
  }

  /** Scale the A4 sheet down to the preview's width, keeping its printed layout. */
  function fitPaper() {
    const style = getComputedStyle(viewport!);
    const available =
      viewport!.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    paper!.style.zoom = String(Math.min(1, available / paperWidth));
  }

  // ----- Signature pad -----
  padContext.lineWidth = 3;
  padContext.lineCap = "round";
  padContext.lineJoin = "round";
  // The ink colour is the --doc-signature-ink token in public/css/global.css.
  padContext.strokeStyle =
    getComputedStyle(document.documentElement).getPropertyValue("--doc-signature-ink").trim() ||
    "black";
  let drawing = false;

  const padPoint = (event: PointerEvent) => {
    const box = pad.getBoundingClientRect();
    return [
      ((event.clientX - box.left) * pad.width) / box.width,
      ((event.clientY - box.top) * pad.height) / box.height,
    ] as const;
  };
  pad.addEventListener("pointerdown", (event) => {
    drawing = true;
    pad.setPointerCapture(event.pointerId);
    const [x, y] = padPoint(event);
    padContext.beginPath();
    padContext.moveTo(x, y);
    // A tap leaves a dot.
    padContext.lineTo(x + 0.1, y + 0.1);
    padContext.stroke();
    hasSignature = true;
  });
  pad.addEventListener("pointermove", (event) => {
    if (!drawing) return;
    const [x, y] = padPoint(event);
    padContext.lineTo(x, y);
    padContext.stroke();
  });
  const endStroke = () => {
    if (!drawing) return;
    drawing = false;
    update();
  };
  pad.addEventListener("pointerup", endStroke);
  pad.addEventListener("pointercancel", endStroke);

  function clearSignature() {
    padContext!.clearRect(0, 0, pad!.width, pad!.height);
    hasSignature = false;
    if (upload) upload.value = "";
  }
  form.querySelector("[data-signature-clear]")?.addEventListener("click", () => {
    clearSignature();
    update();
  });
  /** Read an uploaded image file, reporting a file that is not a readable image. */
  async function readImage(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return null;
    try {
      return await createImageBitmap(file);
    } catch {
      input.value = "";
      if (status) status.textContent = messages.imageUnreadable;
      wasReady = undefined;
      return null;
    }
  }

  form
    .querySelector("[data-signature-upload-button]")
    ?.addEventListener("click", () => upload?.click());
  upload?.addEventListener("change", async () => {
    const image = await readImage(upload);
    if (!image) return;
    clearSignature();
    const scale = Math.min(pad.width / image.width, pad.height / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    padContext.drawImage(image, (pad.width - width) / 2, (pad.height - height) / 2, width, height);
    image.close();
    hasSignature = true;
    update();
  });

  // ----- Stamp -----
  form
    .querySelector("[data-stamp-upload-button]")
    ?.addEventListener("click", () => stampUpload?.click());
  stampUpload?.addEventListener("change", async () => {
    const image = await readImage(stampUpload);
    if (!image) return;
    const scale = Math.min(1, 600 / Math.max(image.width, image.height));
    stamp.width = Math.max(1, Math.round(image.width * scale));
    stamp.height = Math.max(1, Math.round(image.height * scale));
    stamp.getContext("2d")?.drawImage(image, 0, 0, stamp.width, stamp.height);
    image.close();
    hasStamp = true;
    if (stampClear) stampClear.hidden = false;
    update();
  });
  stampClear?.addEventListener("click", () => {
    hasStamp = false;
    if (stampUpload) stampUpload.value = "";
    stampClear.hidden = true;
    // The button just pressed is now hidden; keep keyboard focus nearby.
    form.querySelector<HTMLButtonElement>("[data-stamp-upload-button]")?.focus();
    update();
  });

  // ----- Form -----
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("input", (event) => {
    if (event.target === documentType) updateDocumentType();
    // A complete day or month moves on to the next box of its date. One digit is complete
    // when no second digit could follow it: a day from 4 or a month from 2 is padded to 04.
    const target = event.target;
    const kind = numericKind(target);
    const deleting = event instanceof InputEvent && event.inputType.startsWith("delete");
    if (
      (kind === "day" || kind === "month") &&
      !deleting &&
      target instanceof HTMLInputElement &&
      /^\d$/.test(target.value) &&
      Number(target.value) > (kind === "day" ? 3 : 1)
    ) {
      target.value = target.value.padStart(2, "0");
    }
    if (
      (kind === "day" || kind === "month") &&
      !deleting &&
      target instanceof HTMLInputElement &&
      target.value.length === 2
    ) {
      const boxes = [
        ...(target.closest("[data-date]")?.querySelectorAll<HTMLInputElement>("input") ?? []),
      ];
      boxes[boxes.indexOf(target) + 1]?.focus();
    }
    if (event.target !== upload && event.target !== stampUpload) update();
  });

  form.querySelector<HTMLButtonElement>("[data-add-line]")?.addEventListener("click", () => {
    const first = lines.querySelector<HTMLElement>("[data-line]");
    if (!first) return;
    const clone = first.cloneNode(true) as HTMLElement;
    for (const input of clone.querySelectorAll<HTMLInputElement>("input")) input.value = "";
    lines.append(clone);
    updateRemoveButtons();
    update();
    clone.querySelector<HTMLInputElement>('[name="description"]')?.focus();
  });

  lines.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest("[data-remove-line]")) return;
    const row = target.closest<HTMLElement>("[data-line]");
    if (row && lines.querySelectorAll("[data-line]").length > 1) {
      row.remove();
      updateRemoveButtons();
      update();
    }
  });

  // ----- Save as PDF -----
  const saveButton = root.querySelector<HTMLButtonElement>("[data-save-pdf]");
  /** The --doc-* colour tokens from public/css/global.css, which the preview also uses. */
  function documentColours(): DocumentColours {
    const style = getComputedStyle(document.documentElement);
    const token = (name: string) => style.getPropertyValue(`--doc-${name}`).trim();
    return {
      ink: token("ink"),
      accent: token("accent"),
      onAccent: token("on-accent"),
      heading: token("heading"),
      organisation: token("organisation"),
      totalInk: token("total-ink"),
      totalBg: token("total-bg"),
      bodySoft: token("body-soft"),
      meta: token("meta"),
      muted: token("muted"),
      tag: token("tag"),
      period: token("period"),
      blankLine: token("blank-line"),
      tableBorder: token("table-border"),
      fieldBorder: token("field-border"),
      divider: token("divider"),
    };
  }
  /**
   * A picture as JPEG on white, for the PDF: much smaller than PNG there, and the logo,
   * signature and stamp are all printed on white paper.
   */
  function jpegBytes(source: HTMLCanvasElement) {
    const canvas = document.createElement("canvas");
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0);
    return new Promise<Uint8Array>((resolve, reject) =>
      canvas.toBlob(
        async (blob) => {
          if (blob) resolve(new Uint8Array(await blob.arrayBuffer()));
          else reject(new Error("The picture could not be read."));
        },
        "image/jpeg",
        0.92,
      ),
    );
  }

  /** The logo at 400px wide: sharp at its 17mm print width, and a small file. */
  async function logoCanvas() {
    const picture = await createImageBitmap(await (await fetch("/img/logo.png")).blob());
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(400, picture.width);
    canvas.height = Math.round((picture.height / picture.width) * canvas.width);
    canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    return canvas;
  }

  saveButton?.addEventListener("click", async () => {
    render();
    // Shows the browser's message on the first invalid field and moves focus to it.
    if (!form.reportValidity() || !lastDocument) {
      if (status) status.textContent = messages.fixField;
      wasReady = undefined;
      return;
    }
    const doc = lastDocument;
    const fileNumber = number;
    saveButton.disabled = true;
    if (status) status.textContent = messages.saving;
    wasReady = undefined;
    try {
      // Same-origin copy of pdf-lib, made by scripts/build-client.mjs; loaded on first use.
      const libraryUrl = "/js/vendor/pdf-lib.esm.min.js";
      const lib = (await import(libraryUrl)) as typeof import("pdf-lib");
      const logo = await jpegBytes(await logoCanvas());
      const bytes = await buildPdf(lib, doc, {
        colours: documentColours(),
        images: {
          logo,
          signature: doc.signature?.image ? await jpegBytes(pad) : null,
          stamp: doc.stamp ? await jpegBytes(stamp) : null,
        },
        number: fileNumber,
        pageLabel: t.page,
        continued: t.continued,
      });
      const url = URL.createObjectURL(
        new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `${fileNumber}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      // The number now belongs to this copy; the next change starts a new document.
      numberUsed = true;
      if (status) status.textContent = fill(messages.numberUsed, { number: fileNumber });
    } catch (error) {
      console.error(error);
      if (status) status.textContent = messages.saveFailed;
    } finally {
      saveButton.disabled = false;
    }
  });

  updateDocumentType();
  updateRemoveButtons();
  render();
  preview.hidden = false;
  fitPaper();
  new ResizeObserver(fitPaper).observe(viewport);
}
