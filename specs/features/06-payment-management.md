# Feature 06 — Payment Management

**Module:** R-06 · **Version:** 1.1 (approved) · **Status:** Implemented (M5)
**Depends on:** sales, settings · **Feeds:** receipts, history, reports
**Related:** `docs/02-decisions.md` ADR-004 · **Constitution:** Art. 2.3

---

## 1. Description

Records **how the customer paid**, nothing more. The cashier selects Cash, GCash, Maya, or
Credit/Debit Card and the application stores the choice with the sale. For cash it also stores the
amount tendered and computes the change; for the other methods it optionally stores a reference
number the cashier types in.

The application **never** contacts a payment provider, reads a card, scans a QR code, or verifies a
reference. It has no credentials, no network code, and no integration surface for payments. The
method and reference are informational records on a receipt.

## 2. Scope

**In:** method selection, cash tendered/change, optional reference capture, method display on
receipts/history/reports, payment status derivation, validation, audit.

**Out:** gateways, card authorization, e-wallet APIs, QR generation or scanning, split tender,
refunds, chargebacks, unpaid/credit sales, deposit/partial payment, tip handling, currency
conversion, terminal integration.

## 3. Actors and permissions

| Action | Cashier | Manager | Admin |
|---|:--:|:--:|:--:|
| Choose method and complete a sale | ✅ | ✅ | ✅ |
| Record cash tendered and see change | ✅ | ✅ | ✅ |
| Enter a reference number | ✅ | ✅ | ✅ |
| Change the method of a completed sale | ❌ | ❌ | ❌ (void and re-sell instead) |
| View payment breakdown report | ❌ | ✅ | ✅ |

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-PAY-01 | Exactly four methods are offered: `CASH`, `GCASH`, `MAYA`, `CARD`. No others may be configured. |
| FR-PAY-02 | Cash is selected by default. The selection is exclusive and required. |
| FR-PAY-03 | For `CASH`, the cashier must enter an amount tendered ≥ the grand total; the app displays the change (`tendered − total`) as soon as it is valid. |
| FR-PAY-04 | Quick amounts: **Exact** (= total), **+₱100**, **+₱500**, **+₱1,000**, each rounded up to the next ₱100/₱500/₱1,000 boundary. |
| FR-PAY-05 | For `GCASH`, `MAYA`, `CARD`, the reference field is optional, ≤ 40 printable ASCII characters, trimmed, displayed verbatim, and never validated against a provider. |
| FR-PAY-06 | The payment section shows a persistent notice for non-cash methods: "Recorded manually — not processed." |
| FR-PAY-07 | The recorded method appears on the digital receipt, in sales history and in the payment breakdown report. |
| FR-PAY-08 | Payment status is derived: a `COMPLETED` sale displays `PAID`; a `VOIDED` sale displays `VOIDED`. There is no `PENDING`, `PARTIAL` or `UNPAID` state in v1. |
| FR-PAY-09 | Method, tendered amount, change and reference are stored on the `sales` row at finalize and never edited afterward (DB trigger). |
| FR-PAY-10 | Changing the method after completion is not possible; the UI explains that a void and new sale is required. |
| FR-PAY-11 | The receipt and history show the method label in full ("Credit/Debit Card", not "CARD") for the operator. |
| FR-PAY-12 | Reports group revenue by method using only `COMPLETED` sales. |
| FR-PAY-13 | Payment data is audited as part of `SALE_CREATED`; no separate audit row is needed. |
| FR-PAY-14 | No network call, device access, QR, camera, NFC, or gateway SDK exists in the payment path. This is asserted by the compliance audit and a test that scans the bundle for network APIs. |

## 5. User interactions

### 5.1 Cash

1. Cart total is ₱364.00.
2. **Cash** is selected (default).
3. Cashier types `400` (or taps **+₱100** → 464).
4. UI shows "Tendered ₱400.00 · Change ₱36.00".
5. **Complete Sale** → receipt shows `CASH`, `PAID`, tendered, change.

### 5.2 GCash / Maya

1. Select **GCash**.
2. Cash tendered field is replaced by "Reference number (optional)".
3. Cashier types `1234 5678 9012` (or leaves it blank).
4. **Complete Sale** → receipt shows `GCash`, `PAID`, and the reference when present.

### 5.3 Card

1. Select **Credit/Debit Card**.
2. Optionally enter an approval/reference number printed by the external terminal.
3. Complete. The app records the label and reference; it does not contact the terminal.

### 5.4 Insufficient cash

1. Cart total ₱364; cashier types `300`.
2. Inline error "Amount is ₱64.00 short of the total." and Complete Sale stays disabled.
3. Change readout shows "—".

## 6. Inputs

| Field | Type | Required | Constraints |
|---|---|---|---|
| `method` | enum | yes | `CASH` / `GCASH` / `MAYA` / `CARD` |
| `amountTenderedCentavos` | integer | when CASH | `grandTotal ≤ x ≤ 100,000,000` (₱1,000,000) |
| `reference` | string | no | ≤ 40 chars, printable ASCII (0x20–0x7E), trimmed, empty → null |

## 7. Outputs

Stored on `sales`:
`payment_method`, `amount_tendered_centavos` (cash only), `change_centavos` (cash only),
`payment_reference` (optional), `status`.

Payment projection of a stored sale (used by history/detail and the receipt; a live draft receipt
adds a `DRAFT` status before the sale exists):

```ts
{
  method: 'CASH' | 'GCASH' | 'MAYA' | 'CARD',
  methodLabel: 'Cash' | 'GCash' | 'Maya' | 'Credit/Debit Card',
  status: 'PAID' | 'VOIDED',
  amountTenderedCentavos: number | null,
  changeCentavos: number | null,
  reference: string | null
}
```

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-PAY-01 | The method must be one of the four enum values; anything else is a validation error. |
| VR-PAY-02 | Cash tendered is parsed with the money parser (accepts `₱`, commas, up to 2 decimals) and stored in centavos. |
| VR-PAY-03 | Cash tendered below the total is rejected in renderer and main. |
| VR-PAY-04 | For non-cash methods, `amount_tendered_centavos` and `change_centavos` must be null (DB CHECK). |
| VR-PAY-05 | For cash, `change = tendered − total` exactly (DB CHECK). |
| VR-PAY-06 | Reference is trimmed; control characters and emoji are rejected; longer than 40 is rejected, not truncated. |
| VR-PAY-07 | The reference is stored as text, never interpreted, parsed, or used as a lookup key. |
| VR-PAY-08 | Payment status is never accepted from the client; it is derived from the sale status. |

## 9. Error handling

| Condition | Code | Message |
|---|---|---|
| Tendered below total | `VALIDATION_ERROR` | "Amount is ₱64.00 short of the total." |
| Tendered missing with Cash | `VALIDATION_ERROR` | "Enter the amount the customer gave." |
| Tendered above ₱1,000,000 | `VALIDATION_ERROR` | "That amount looks too large. Check the entry." |
| Reference too long | `VALIDATION_ERROR` | "Reference must be 40 characters or fewer." |
| Reference invalid characters | `VALIDATION_ERROR` | "Use letters, numbers and standard symbols only." |
| Unknown method (tampered call) | `VALIDATION_ERROR` | Generic invalid request; logged |
| Attempt to change method after sale | `FORBIDDEN` | "A completed sale cannot be edited. Void it and create a new sale." |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-PAY-01 | All four methods are selectable and each completes a sale when the cart is valid. |
| AC-PAY-02 | Cash below the total is blocked with the exact shortfall; Complete Sale is disabled. |
| AC-PAY-03 | Cash above the total stores the tendered amount and change exactly, and both appear on the receipt. |
| AC-PAY-04 | GCash, Maya and Card sales store a null tendered and null change. |
| AC-PAY-05 | A reference of 40 printable characters is accepted; 41 is rejected. |
| AC-PAY-06 | A blank reference is stored as null, not an empty string, and the receipt omits it. |
| AC-PAY-07 | The receipt, history row and detail show the correct method label and `PAID`/`VOIDED`. Receipt and detail parts are covered in M5; the history-row part is deferred to M6. |
| AC-PAY-08 | The payment breakdown report totals per method and matches the seeded fixture exactly. **Deferred to M7** (Reports). |
| AC-PAY-09 | Voiding a cash sale preserves the original tendered/change values on the record and marks it `VOIDED`. **Deferred to M6** (void flow); the stored snapshot and receipt projection already preserve values. |
| AC-PAY-10 | No code path opens a socket, launches an external terminal, scans a code, or calls a payment API. |
| AC-PAY-11 | A tampered method value is rejected in main even if the renderer sends it. |

## 11. Out of scope

All gateway and terminal integration, QR codes, split/partial payments, tips, refunds, unpaid
("utang") sales, deposits, installments, checks, bank transfers, currency conversion, loyalty
redemption.

## 12. Open questions

- **OQ-03** Split payments — proposed out of scope for v1.
- **OQ-04** Unpaid/credit sales — proposed out of scope for v1. If required later, `PENDING` becomes
  a real payment status and stock/revenue rules must be specified.
- **OQ-23** *(Resolved 2026-12-14)* Should the card method capture "last 4 digits" separately from a
  general reference? **No.** One free-text reference is stored for every non-cash method; there is
  no separate last-4 field.
- **OQ-24** *(Resolved 2026-12-14)* Should references be mandatory for GCash/Maya? **No.** The
  reference is optional for GCash, Maya and Card and is stored only when the cashier enters one.

## 13. Test notes

- Unit: money parse for tendered, change math, reference validation, quick-amount rounding, exact
  shortfall/missing/too-large copy (`tests/unit/sales.test.ts`).
- Integration: each method; cash boundaries (exact total, one centavo below, maximum amount); nulls
  for non-cash; store/receipt round-trip (`tests/integration/sales.test.ts`).
- E2E: one sale per method with method-specific fields and a receipt (`tests/e2e/receipt.spec.ts`).
- Compliance test: static scan of `dist/` for `fetch(`, `XMLHttpRequest`, `net.`, `https://` →
  must be empty except bundled documentation strings that are explicitly allow-listed.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification |
| 1.1 | 2026-12-14 | Approved and implemented in M5. OQ-23 resolved (one free-text reference, no last-4 field); OQ-24 resolved (references optional for GCash/Maya/Card). Recorded the exact validation copy from §9 in the shared schema and service. AC-PAY-08/09 and the history-row part of AC-PAY-07 explicitly deferred to M6/M7. |
