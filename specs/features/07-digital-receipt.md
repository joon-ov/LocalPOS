# Feature 07 — Digital Receipt

**Module:** R-07 · **Version:** 1.0 (proposed) · **Status:** Awaiting approval
**Depends on:** sales, payment, settings, products · **Related:** `ui-design.md §6.5`, `architecture.md §12`
**Constitution:** Art. 2.4 — receipts are digital only; no printer may be invoked.

---

## 1. Description

A receipt rendered inside the application from stored sale data. It exists in three situations:

1. **Draft preview** — the right column of the Sales screen, updating as the cart changes.
2. **Final receipt** — shown immediately after a sale and retrievable later from Sales History.
3. **Exported document** — an optional PDF or PNG file written to disk on request.

The receipt is always built from **immutable snapshots** (product name, SKU, unit price) taken when
the sale was written. Renaming, repricing, archiving or deleting a product never changes a past
receipt.

There is no print action anywhere in the application.

## 2. Scope

**In:** draft preview, final receipt view, receipt retrieval by sale, voided receipt presentation,
PDF/PNG export via a save dialog, required fields, formatting rules for long content.

**Out:** printing of any kind (including OS print dialogs and PDF "print to file"), thermal/printer
formats, ESC/POS, email/SMS delivery, QR codes on receipts, BIR-accredited layout, stationery
templates.

## 3. Actors and permissions

| Actor | Capability |
|---|---|
| Cashier | Preview the draft receipt; view receipts of their own sales (current day) |
| Manager / Admin | View any receipt; export any receipt |
| Cashier | Export receipts of their own sales (proposed; see OQ-25) |

Export permission follows view permission. A receipt that cannot be viewed cannot be exported.

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-RCPT-01 | The draft preview renders in the right column of the Sales screen at all times and updates on every cart, discount, method or tender change. |
| FR-RCPT-02 | The draft is labelled `DRAFT` and shows the receipt number as "Pending" until the sale is saved. |
| FR-RCPT-03 | After a sale, the receipt shows the allocated number (`INV-YYYYMMDD-NNNN`) and `PAID`, and is identical to what is stored. |
| FR-RCPT-04 | The receipt always contains: store name, address, contact, TIN (when configured), receipt number, local date and time, cashier name, payment method, payment status, each line's quantity/name/unit price/line total, subtotal, discount (with its label), tax (with rate and inclusivity), grand total, and the configured footer. |
| FR-RCPT-05 | For cash it additionally shows amount tendered and change. For GCash/Maya/Card it shows the reference when present. |
| FR-RCPT-06 | A voided receipt is clearly marked `VOIDED`, shows the void reason, the voiding user and the void timestamp, and keeps all original amounts visible. |
| FR-RCPT-07 | Long product names wrap to a maximum of two lines with the amount aligned to the top of the line; the item list scrolls inside the panel rather than growing the page. |
| FR-RCPT-08 | With more than 8 items the list becomes scrollable and totals remain fixed at the bottom of the receipt body. |
| FR-RCPT-09 | The receipt is retrieved by `saleId`, permission-checked in main (own/current-day for Cashiers, any for Manager/Admin). |
| FR-RCPT-10 | Export to **PDF** renders the receipt DOM at a fixed 380 px width through Chromium's `printToPDF` into a file chosen by the user. The OS print dialog is never shown, and `print`, `webContents.print`, and printer enumeration are not called. |
| FR-RCPT-11 | Export to **PNG** captures the same receipt element at 2× scale and writes the file chosen by the user. |
| FR-RCPT-12 | Export filenames default to `<receiptNo>.pdf` / `<receiptNo>.png`; after export a toast shows the full path with a "Show in folder" action. |
| FR-RCPT-13 | Exported documents contain the current store header/footer settings, but item data always comes from the sale snapshots. |
| FR-RCPT-14 | Receipt rendering uses tabular numerals and right-aligned amounts; currency is `₱#,##0.00`; quantities use `×` (e.g. `2 × Iced Latte`). |
| FR-RCPT-15 | If the store logo is missing or unreadable, the receipt renders a typographic store name only, with no broken-image marker. |
| FR-RCPT-16 | Settings that are blank (address, contact, TIN, footer) are omitted with no empty rows or separators. |
| FR-RCPT-17 | The same React component renders draft, final and export, so the three cannot diverge. |

## 5. User interactions

### 5.1 During a sale

1. Cashier adds items; the preview shows a DRAFT receipt with the store header, cashier, items and
   live totals.
2. Changing quantity or discount updates the amounts instantly.
3. Selecting GCash replaces the cash block with the reference field in the preview.

### 5.2 After a sale

1. Success dialog → **View Receipt** (or the preview is already final).
2. The receipt shows the number and `PAID`.
3. **Save as PDF** / **Save as PNG** open a save dialog; the file is written; a toast confirms.

### 5.3 From history

1. Sales History → row → detail drawer with the receipt rendered on the left.
2. Manager/Admin can open any receipt; a Cashier sees only their own sales from the current day
   (receipt link absent otherwise).
3. A voided sale shows the VOIDED treatment with the reason and actor.

## 6. Inputs

| Input | Type | Required | Constraints |
|---|---|---|---|
| `saleId` | uuid | for retrieval/export | must exist and be visible to the caller |
| `format` | enum | for export | `pdf` / `png` |
| `filePath` | string | for export | chosen through the native save dialog; main writes only there |
| draft data | in-memory cart | — | never persisted |

## 7. Outputs

`ReceiptDTO`:

```ts
{
  store: { name, address, contact, tin, logoDataUrl | null },
  receiptNo: string,
  status: 'DRAFT' | 'PAID' | 'VOIDED',
  createdAt: string,           // UTC in DB, formatted local for display
  cashierName: string,
  payment: { method, methodLabel, reference, amountTenderedCentavos, changeCentavos },
  items: Array<{ name, sku, quantity, unitPriceCentavos, lineTotalCentavos }>,
  totals: { subtotalCentavos, discountCentavos, discountLabel, taxCentavos, taxRateBp,
            taxInclusive, totalCentavos },
  void: { reason, byName, at } | null,
  footer: string
}
```

Export writes a file and returns `{ path }`.

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-RCPT-01 | Only the sale's own snapshots are rendered; no live product lookup is used for lines. |
| VR-RCPT-02 | Receipt numbers are displayed exactly as stored, never regenerated for display. |
| VR-RCPT-03 | Dates use the workstation's local timezone at render time; the stored value remains UTC. |
| VR-RCPT-04 | Amounts are formatted from centavos, never from strings, and never re-rounded. |
| VR-RCPT-05 | Export is refused with `FORBIDDEN` when the caller may not view the sale. |
| VR-RCPT-06 | Export paths must come from the save dialog; arbitrary paths from the renderer are rejected. |
| VR-RCPT-07 | A receipt with zero lines cannot exist for a completed sale (sale invariant), and a draft with zero lines shows an empty state instead of totals. |
| VR-RCPT-08 | Footer text is limited (≤ 200 chars, max 3 lines) and rendered as text, never HTML. |

## 9. Error handling

| Condition | Code | Behavior |
|---|---|---|
| Sale not found | `NOT_FOUND` | Toast "Receipt not found."; close the drawer |
| Not permitted to view | `FORBIDDEN` | Toast; no receipt data leaves main |
| Export cancelled | — | No error, no toast |
| Disk write failure | `IO_ERROR` | "Could not save the file. Choose another location." |
| PDF generation failure | `IO_ERROR` | Fallback offer to save PNG |
| Logo file unreadable | — | Render without logo; log a warning |
| Extremely long product name | — | Wrap + ellipsis at 2 lines; full name available in the sale detail metadata |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-RCPT-01 | The draft receipt is visible in the right column during a sale and updates with each cart change. |
| AC-RCPT-02 | A completed sale's receipt shows every field required by FR-RCPT-04 and matches the database values exactly. |
| AC-RCPT-03 | Cash receipts show tendered and change; e-wallet/card receipts show the reference when provided and omit it when null. |
| AC-RCPT-04 | Editing a product's name or price after a sale does not change that sale's receipt. |
| AC-RCPT-05 | A voided receipt displays `VOIDED`, the reason, the actor and the timestamp while preserving original amounts. |
| AC-RCPT-06 | A cart with 20 items renders a scrollable list without pushing the totals off-screen. |
| AC-RCPT-07 | PNG and PDF exports produce files with the default names and contain the same content as the preview. |
| AC-RCPT-08 | Exporting never opens a print dialog and never calls a printer API (verified by test/spy). |
| AC-RCPT-09 | A Cashier cannot retrieve or export another cashier's receipt or one from a previous day (permission matrix). |
| AC-RCPT-10 | Blank store fields produce no empty rows; a missing logo produces a clean typographic header. |
| AC-RCPT-11 | The receipt is legible at the 360 px column width with no horizontal scrolling. |
| AC-RCPT-12 | No network request is made to render, retrieve or export a receipt. |

## 11. Out of scope

Printing (all forms), thermal paper sizing, barcode/QR on receipts, email/SMS/WhatsApp delivery,
BIR serial/permits, invoice numbering schemes other than `INV-YYYYMMDD-NNNN`, credit memos,
statements of account.

## 12. Open questions

- **OQ-25** Should Cashiers be allowed to export receipts, or only view them? Proposed: yes, export
  their own.
- **OQ-26** Should the receipt include the customer's name or a sale note? Proposed: no (no customer
  records in v1).
- **OQ-27** Should the receipt show the cashier's username in addition to the full name? Proposed:
  full name only.

## 13. Test notes

- Unit: receipt projection from a sale fixture; label building (`Discount (5%)`, `VAT included
  (12%)`); omission of blank store fields; overflow formatting.
- Integration: snapshot immutability after a product edit; permission checks; export path
  restriction; PDF/PNG file exists and is non-empty.
- E2E: complete a sale, open the receipt, export both formats, assert no dialog and a toast with the
  path.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification; digital-only receipt |
