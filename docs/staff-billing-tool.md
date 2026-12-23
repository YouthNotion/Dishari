# Staff service bill and receipt tool

The tool is available at `/staff/billing`. It supports a service bill and a payment
receipt. It does not save customer or payment information: the document is built in the
browser, and **Save as PDF** downloads it to the device; nothing is sent to the website. The page is marked `noindex` so
search engines do not index it. It is not password protected: a document is only valid
once it is signed and carries the organisation's official stamp, which is added by hand.

## Live preview

An A4 preview beside the form (below it on narrow screens) updates as details are typed.
It shows the whole page and scrolls with the page.
If a field holds an invalid value, the preview is marked as a draft and Save as PDF points
to that field instead of saving. The tool needs JavaScript; without it the page
says so.

## Fields

Only the issue date is required; it defaults to today's date in Bangladesh. Dates are
entered in three boxes, day, month and year, in that order; a date that doesn't exist (such
as 31 / 02) is rejected. Everything
else is optional, so staff can print what they know and complete the rest by hand.

- **Document:** issue date, due date (bills), the bill a receipt is against (receipts),
  customer reference or order number, and service period. The bill or receipt number is
  not a field: it is made automatically (see "Document numbers").
- **Bill to / received from:** name or organisation, address, phone and email.
- **Services:** any number of lines with description, quantity and unit price; a line's
  quantity defaults to one when a price is given. An optional discount and VAT or tax
  rate are applied to the subtotal.
- **Payment received (receipts):** amount, payment date, method, cheque or transaction
  number, and bank or mobile financial service. The amount received cannot exceed the
  total, and the receipt states it in words.
- **Payment instructions (bills)** and **notes**, printed as entered.
- **Signature and stamp:** the signer's name and designation, a signature drawn on the page
  or uploaded as an image, and an uploaded picture of the stamp. The signature is a picture,
  not a cryptographic digital signature.

Amounts are written with Bangladesh's lakh and crore grouping (1,25,00,000.00) and in English
words on the same scale ("one crore twenty-five lakh taka only"). Above 99 crore the crore
count is written out in full, as in "one hundred crore".

## Document numbers

There is no database, so numbers are made from the date and time in Bangladesh, to the
second, when the page opens: `DSH-B-YYYYMMDD-HHMMSS` for a bill and `DSH-R-YYYYMMDD-HHMMSS`
for a receipt, such as `DSH-B-20261223-142530`. Switching between bill and receipt changes
only the prefix. The number is printed on the document and cannot be edited, and the saved
PDF is named after it, such as `DSH-B-20261223-142530.pdf`.

Saving uses the number. Saving again without changing anything keeps it, so every copy of
the same document matches. The first change after that, such as typing the next
customer's name or switching between bill and receipt, starts a new document with a new
number; the status line under the form says so.

- A correction made after saving gets a new number, like any other change.
- Two documents started in the same second, for example in two browser tabs, get the same
  number, and nothing records which numbers were issued. Keep a register of issued numbers
  if the organisation needs one.

## Save as PDF and printing

Save as PDF makes the PDF in the browser with [pdf-lib](https://pdf-lib.js.org/), served
from the site itself (`/js/vendor/`, copied there by `scripts/build-client.mjs`) and loaded
only when the button is first used. The PDF holds real text, so it can be searched and its
details copied, and it uses the same sizes and `--doc-*` colours as the preview. To print a
document, save the PDF and print it; printing the page itself shows only a note saying so.

A bill too long for one page continues on further pages. Each later page has a short header
with the document number, the table's column headings are repeated, no service line is split
between pages, and every page is numbered ("Page 1 of 2"). The totals and the amount in words
stay together, and the signature, stamp and footer close the last page.

The PDF uses the built-in Helvetica font, which covers English and Western European text.
Fields reject other scripts, such as Bengali, with a message, because the PDF could not show
them. Bengali digits typed in number fields are still converted to 0–9.

## Blank fields

The core fields (date, recipient, contact details, amounts, payment date, method
and reference) print as blank lines when empty; an unchosen payment method prints tick
boxes. With no service lines filled in, the table prints five empty rows. Secondary fields
(due date, references, service period, discount, tax, instructions and notes) are left off
the document when empty. A signature, the signer's details and a stamp print at the bottom
of the page only when they are added; otherwise the space is left free to sign and stamp by
hand. Every document ends with a footer saying that it is valid only when signed and
stamped.

## Text and colours

All of the page's text, including the document's labels and the organisation's subtitle,
is in `src/content.json` under `pages.billing` and `site`. The page passes the text the
script needs in a JSON block (`#billing-text`). Registration numbers are deliberately not
printed.

The document's colours are the fixed `--doc-*` tokens in `public/css/global.css`. They are
the same in both themes, because the document is a sheet of white paper.

Confirm the organization's numbering, payment and approval process before issuing
documents. A receipt should only be generated after payment is actually received.
