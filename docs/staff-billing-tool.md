# Staff service bill and receipt tool

The tool is available at `/staff/billing`. It supports a service bill and a payment
receipt. It does not save customer or payment information: the document is built in the
browser, and the browser print dialog can save it as PDF. The page is marked `noindex` so
search engines do not index it. It is not password protected: a document is only valid
once it is signed and carries the organisation's official stamp, which is added by hand.

## Live preview

An A4 preview beside the form (below it on narrow screens) updates as details are typed.
It shows the whole page and scrolls with the page.
If a field holds an invalid value, the preview is marked as a draft and the print button
points to that field instead of printing. The tool needs JavaScript; without it the page
says so.

## Fields

Only the issue date is required; it defaults to today's date in Bangladesh. Dates are
entered in three boxes, day, month and year, in that order; a date that doesn't exist (such
as 31 / 02) is rejected. Everything
else is optional, so staff can print what they know and complete the rest by hand.

- **Document:** bill or receipt number, issue date, due date (bills), the bill a receipt is
  against (receipts), customer reference or order number, and service period.
- **Bill to / received from:** name or organisation, address, phone and email.
- **Services:** any number of lines with description, quantity and unit price; a line's
  quantity defaults to one when a price is given. An optional discount and VAT or tax
  rate are applied to the subtotal.
- **Payment received (receipts):** amount, payment date, method, cheque or transaction
  number, and bank or mobile financial service. The amount received cannot exceed the
  total, and the receipt states it in words.
- **Payment instructions (bills)** and **notes**, printed as entered.
- **Signature:** the signer's name and designation, and a signature drawn on the page or
  uploaded as an image. This is a picture of a signature, not a cryptographic digital
  signature.

## Blank fields

The core fields (number, date, recipient, contact details, amounts, payment date, method
and reference) print as blank lines when empty; an unchosen payment method prints tick
boxes. With no service lines filled in, the table prints five empty rows. Secondary fields
(due date, references, service period, discount, tax, instructions and notes) are left off
the document when empty. Every document ends with a signature line and a box for the
official stamp at the bottom of the page, above a footer saying that the document is valid
only when signed and stamped.

Confirm the organization's numbering, payment and approval process before issuing
documents. A receipt should only be generated after payment is actually received.
