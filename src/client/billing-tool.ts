type BillingLine = {
  description: string;
  /** The quantity as typed; empty means one when a price is given. */
  quantity: string;
  unitPriceCents: number | null;
  totalCents: number | null;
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

if (root && form && preview && viewport && paper && pad && padContext) {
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

  const money = (cents: number) =>
    new Intl.NumberFormat("en-BD", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);

  const escapeHtml = (value: string) =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");

  /** A line to write on by hand, printed in place of an empty field. */
  const blank = (block = false) =>
    `<span class="bill-print__blank${block ? " bill-print__blank--block" : ""}"></span>`;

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
    return kind && kind in numericShape ? (kind as NumericKind) : null;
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
    // Date parts are checked together, as a date, by dateError.
    if (!kind || value === "" || kind === "day" || kind === "month" || kind === "year") return "";
    if (!fitsKind(kind, value) || !/\d/.test(value)) {
      return kind === "percent"
        ? "Enter a percentage from 0 to 100."
        : kind === "count"
          ? "Enter a whole number."
          : "Enter an amount in numbers, such as 1250 or 1250.50.";
    }
    if (kind === "count" && Number(value) < 1) return "Enter a whole number of 1 or more.";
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
        message = "Enter the date as day, month and year.";
      } else if (!empty && !dateValue(group.dataset.date ?? "")) {
        message = "Enter a real date as day, month and year, such as 23 / 12 / 2026.";
      }
      boxes.forEach((box, index) => box.setCustomValidity(index === 0 ? message : ""));
    }
  }

  function wordsBelowHundred(number: number): string {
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
    const tens = [
      "",
      "",
      "twenty",
      "thirty",
      "forty",
      "fifty",
      "sixty",
      "seventy",
      "eighty",
      "ninety",
    ];
    if (number < 20) return ones[number] ?? "";
    return `${tens[Math.floor(number / 10)]}${number % 10 ? `-${ones[number % 10]}` : ""}`;
  }

  function amountInWords(cents: number): string {
    const value = Math.floor(cents / 100);
    const poisha = cents % 100;
    if (value === 0 && poisha === 0) return "zero taka only";
    const scales = ["", "thousand", "lakh", "crore"];
    const chunks: string[] = [];
    let remaining = value;
    let scale = 0;

    while (remaining > 0 && scale < scales.length) {
      const group = scale === 0 ? remaining % 1000 : remaining % 100;
      remaining = scale === 0 ? Math.floor(remaining / 1000) : Math.floor(remaining / 100);
      if (group) {
        const hundreds = scale === 0 ? Math.floor(group / 100) : 0;
        const rest = scale === 0 ? group % 100 : group;
        let chunk = hundreds ? `${wordsBelowHundred(hundreds)} hundred` : "";
        if (rest) chunk += `${chunk ? " " : ""}${wordsBelowHundred(rest)}`;
        chunks.unshift(`${chunk}${scales[scale] ? ` ${scales[scale]}` : ""}`);
      }
      scale += 1;
    }

    if (remaining > 0)
      return `${value.toLocaleString("en-BD")} taka${poisha ? ` and ${wordsBelowHundred(poisha)} poisha` : ""} only`;
    const taka = value ? `${chunks.join(" ")} taka` : "";
    const subunit = poisha ? `${taka ? " and " : ""}${wordsBelowHundred(poisha)} poisha` : "";
    return `${taka}${subunit} only`;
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

  /** The escaped field value, or a blank line to fill in by hand. */
  const orBlank = (name: string, block = false) => escapeHtml(fieldValue(name)) || blank(block);

  function updateDocumentType() {
    const type = documentType.value === "receipt" ? "receipt" : "bill";
    for (const element of form!.querySelectorAll<HTMLElement>("[data-only]")) {
      const hidden = element.dataset.only !== type;
      element.hidden = hidden;
      // Disabled controls are left out of validation, so a stale value in a field of the
      // other document type cannot block printing.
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
    status.textContent = ready
      ? "Ready to print. Empty fields print as blank lines to fill in by hand."
      : "Fix the highlighted field before printing.";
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
    checkDates();
    if (
      !discount.validationMessage &&
      subtotalCents !== null &&
      discountCents !== null &&
      discountCents > subtotalCents
    ) {
      discount.setCustomValidity("The discount cannot be more than the subtotal.");
    }
    const afterDiscount =
      subtotalCents === null ? null : Math.max(0, subtotalCents - (discountCents ?? 0));
    const taxCents =
      afterDiscount !== null && hasTax ? Math.round((afterDiscount * taxRate) / 100) : null;
    const totalCents = afterDiscount === null ? null : afterDiscount + (taxCents ?? 0);

    const receivedCents = isReceipt ? cents(amountReceived.value) : null;
    if (!amountReceived.validationMessage && isReceipt) {
      if (receivedCents === 0) {
        amountReceived.setCustomValidity("Enter an amount above zero.");
      } else if (receivedCents !== null && totalCents !== null && receivedCents > totalCents) {
        amountReceived.setCustomValidity("Amount received cannot be greater than the total.");
      }
    }
    const ready = form!.checkValidity();

    const site = {
      name: root!.dataset.orgName ?? "Dishari",
      address: root!.dataset.orgAddress ?? "",
      phone: root!.dataset.orgPhone ?? "",
      email: root!.dataset.orgEmail ?? "",
      website: root!.dataset.orgWebsite ?? "",
    };

    const filledRows = serviceLines.map(
      (line, index) => `
      <tr>
        <td class="bill-print__sl">${index + 1}</td>
        <td>${escapeHtml(line.description)}</td>
        <td class="bill-print__qty">${escapeHtml(line.quantity || (line.unitPriceCents !== null ? "1" : ""))}</td>
        <td class="bill-print__unit">${line.unitPriceCents !== null ? money(line.unitPriceCents) : ""}</td>
        <td class="bill-print__money">${line.totalCents !== null ? money(line.totalCents) : ""}</td>
      </tr>`,
    );
    const emptyRows = serviceLines.length
      ? []
      : Array.from(
          { length: blankRows },
          () => `<tr class="is-blank"><td></td><td></td><td></td><td></td><td></td></tr>`,
        );
    const summaryRow = (label: string, value: string, className = "bill-print__sub") =>
      `<tr class="${className}"><td colspan="4" class="bill-print__money">${label}</td><td class="bill-print__money">${value}</td></tr>`;
    const adjustments =
      discountCents || hasTax
        ? [
            summaryRow("Subtotal", subtotalCents !== null ? money(subtotalCents) : ""),
            discountCents ? summaryRow("Discount", `− ${money(discountCents)}`) : "",
            hasTax
              ? summaryRow(
                  `VAT or tax (${escapeHtml(String(taxRate))}%)`,
                  taxCents !== null ? money(taxCents) : "",
                )
              : "",
          ].join("")
        : "";
    const total = summaryRow(
      isReceipt ? "SERVICE TOTAL" : "TOTAL DUE",
      totalCents !== null ? `BDT ${money(totalCents)}` : "",
      "bill-print__total",
    );

    // A receipt states the amount received in words; a bill states the total due.
    const wordsCents = isReceipt ? receivedCents : totalCents;
    const words = wordsCents !== null ? amountInWords(wordsCents) : blank(true);

    const method = fieldValue("paymentMethod");
    const methods = method
      ? escapeHtml(method)
      : `<span class="bill-print__methods">${[
          "Cash",
          "Bank transfer",
          "Mobile financial service",
          "Cheque",
        ]
          .map((option) => `<span>☐ ${option}</span>`)
          .join("")}</span>`;
    const balance =
      totalCents !== null && receivedCents !== null
        ? `BDT ${money(totalCents - receivedCents)}`
        : blank();
    const optional = (label: string, name: string) =>
      fieldValue(name) ? `<p><b>${label}:</b> ${escapeHtml(fieldValue(name))}</p>` : "";

    const paymentBlock = isReceipt
      ? `
      <div class="bill-print__payment">
        <h3>Payment received</h3>
        <p><b>Amount received:</b> ${receivedCents !== null ? `BDT ${money(receivedCents)}` : blank()}</p>
        <p><b>Payment date:</b> ${escapeHtml(dateLabel(dateValue("paymentDate"))) || blank()}</p>
        <p><b>Payment method:</b> ${methods}</p>
        <p><b>Cheque or transaction no.:</b> ${orBlank("paymentReference")}</p>
        ${optional("Bank or mobile financial service", "paymentProvider")}
        <p><b>Balance due:</b> ${balance}</p>
      </div>`
      : fieldValue("paymentInstructions")
        ? `<div class="bill-print__extra"><h3>Payment instructions</h3>${escapeHtml(fieldValue("paymentInstructions"))}</div>`
        : "";
    const notes = fieldValue("notes")
      ? `<div class="bill-print__extra"><h3>Notes</h3>${escapeHtml(fieldValue("notes"))}</div>`
      : "";

    const metaLine = (label: string, value: string) => `<p><b>${label}</b> ${value}</p>`;
    const optionalMeta = (label: string, name: string, isDate = false) => {
      const value = isDate ? dateLabel(dateValue(name)) : fieldValue(name);
      return value ? metaLine(label, escapeHtml(value)) : "";
    };
    const recipientDetails = [
      escapeHtml(fieldValue("recipientAddress")),
      escapeHtml(fieldValue("recipientPhone")),
      escapeHtml(fieldValue("recipientEmail")),
    ].filter(Boolean);
    const signer = fieldValue("signerName");
    const designation = fieldValue("signerDesignation");
    // Nothing is printed for a signature or stamp that was not added: staff may sign and
    // stamp the paper by hand, or not at all.
    const signatureBlock =
      hasSignature || signer || designation
        ? `<div>
            ${hasSignature ? `<canvas class="bill-print__signature" width="${pad!.width}" height="${pad!.height}" data-signature-copy></canvas>` : ""}
            <div class="bill-print__sign-line">
              <p><b>${isReceipt ? "Received by" : "Authorised signature"}</b></p>
              ${signer ? `<p>${escapeHtml(signer)}</p>` : ""}
              ${designation ? `<p>${escapeHtml(designation)}</p>` : ""}
            </div>
          </div>`
        : "";
    const draft = ready
      ? ""
      : `<p class="bill-print__draft">Draft: a field has an invalid value</p>`;

    paper!.innerHTML = `
      <article class="bill-print">
        ${draft}
        <div class="bill-print__topline"></div>
        <header class="bill-print__brand">
          <img class="bill-print__logo" src="/img/logo.png" alt="Dishari logo">
          <div class="bill-print__org">
            <h2>${escapeHtml(site.name)}</h2>
            <div class="bill-print__name">Legal Aid and Social Development Organization</div>
            <div class="bill-print__address">${escapeHtml(site.address)}</div>
            <div class="bill-print__contact">Phone ${escapeHtml(site.phone)}; email ${escapeHtml(site.email)}</div>
          </div>
          <div class="bill-print__head">
            <div class="bill-print__title">${isReceipt ? "PAYMENT RECEIPT" : "SERVICE BILL"}</div>
            <div class="bill-print__tag">${isReceipt ? "PAYMENT RECEIVED" : "SERVICE CHARGES"}</div>
            <div class="bill-print__meta">
              ${metaLine(isReceipt ? "Receipt No." : "Bill No.", orBlank("reference"))}
              ${metaLine("Date", `<span class="bill-print__date">${escapeHtml(dateLabel(dateValue("issueDate"))) || blank()}</span>`)}
              ${isReceipt ? optionalMeta("Against bill No.", "againstBill") : optionalMeta("Due date", "dueDate", true)}
              ${optionalMeta("Customer ref.", "customerReference")}
            </div>
          </div>
        </header>
        <section class="bill-print__parties">
          <div class="bill-print__field"><div class="bill-print__label">${isReceipt ? "Received from" : "Bill to"}</div><div>${orBlank("recipient", true)}</div></div>
          <div class="bill-print__field"><div class="bill-print__label">Address / contact</div><div>${recipientDetails.length ? recipientDetails.join("<br>") : blank(true)}</div></div>
        </section>
        <div class="bill-print__section-title">Details of services</div>
        <table class="bill-print__table"><thead><tr><th class="bill-print__sl">SL</th><th>Description</th><th class="bill-print__qty">Qty</th><th class="bill-print__unit">Unit price</th><th class="bill-print__money">Amount (BDT)</th></tr></thead>
          <tbody>${filledRows.join("")}${emptyRows.join("")}${adjustments}${total}</tbody>
        </table>
        ${fieldValue("servicePeriod") ? `<p class="bill-print__period"><b>Service period:</b> ${escapeHtml(fieldValue("servicePeriod"))}</p>` : ""}
        <p class="bill-print__words"><b>${isReceipt ? "Amount received in words" : "Amount in words"}:</b> ${words}</p>
        ${paymentBlock}
        ${notes}
        <div class="bill-print__sign">
          ${signatureBlock}
          ${hasStamp ? `<canvas class="bill-print__stamp" width="${stamp.width}" height="${stamp.height}" data-stamp-copy></canvas>` : ""}
        </div>
        <footer class="bill-print__footer">
          <span>Valid only with an authorised signature and the official stamp of ${escapeHtml(site.name)}.</span>
          <span>${escapeHtml(site.website.replace(/^https?:\/\//, ""))} · ${escapeHtml(site.email)} · ${escapeHtml(site.phone)}</span>
        </footer>
      </article>`;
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
  padContext.strokeStyle = "#1b2a22";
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
    render();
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
    render();
  });
  /** Read an uploaded image file, reporting a file that is not a readable image. */
  async function readImage(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return null;
    try {
      return await createImageBitmap(file);
    } catch {
      input.value = "";
      if (status) status.textContent = "That image could not be read. Try a PNG or JPEG file.";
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
    render();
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
    render();
  });
  stampClear?.addEventListener("click", () => {
    hasStamp = false;
    if (stampUpload) stampUpload.value = "";
    stampClear.hidden = true;
    // The button just pressed is now hidden; keep keyboard focus nearby.
    form.querySelector<HTMLButtonElement>("[data-stamp-upload-button]")?.focus();
    render();
  });

  // ----- Form -----
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("input", (event) => {
    if (event.target === documentType) updateDocumentType();
    // A full day or month box moves on to the next box of its date.
    const target = event.target;
    const kind = numericKind(target);
    const deleting = event instanceof InputEvent && event.inputType.startsWith("delete");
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
    if (event.target !== upload && event.target !== stampUpload) render();
  });

  form.querySelector<HTMLButtonElement>("[data-add-line]")?.addEventListener("click", () => {
    const first = lines.querySelector<HTMLElement>("[data-line]");
    if (!first) return;
    const clone = first.cloneNode(true) as HTMLElement;
    for (const input of clone.querySelectorAll<HTMLInputElement>("input")) input.value = "";
    lines.append(clone);
    updateRemoveButtons();
    render();
    clone.querySelector<HTMLInputElement>('[name="description"]')?.focus();
  });

  lines.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest("[data-remove-line]")) return;
    const row = target.closest<HTMLElement>("[data-line]");
    if (row && lines.querySelectorAll("[data-line]").length > 1) {
      row.remove();
      updateRemoveButtons();
      render();
    }
  });

  root.querySelector<HTMLButtonElement>("[data-print]")?.addEventListener("click", () => {
    render();
    // Shows the browser's message on the first invalid field and moves focus to it.
    if (!form.reportValidity()) {
      if (status) status.textContent = "Fix the highlighted field before printing.";
      wasReady = undefined;
      return;
    }
    window.print();
  });

  updateDocumentType();
  updateRemoveButtons();
  render();
  preview.hidden = false;
  fitPaper();
  new ResizeObserver(fitPaper).observe(viewport);
}
