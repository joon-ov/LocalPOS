# Feature 03 — Sales / POS Interface

**Module:** R-03 · **Version:** 1.2 (approved) · **Status:** Approved 2026-12-11; logo slot synced 2026-12-23
**Depends on:** products, inventory, settings, auth · **Related:** `ui-design.md §6` (layout is **locked**), `architecture.md §5–§7`
**This is the primary interface. Its three-column layout may not be changed without a major spec revision.**

---

## 1. Description

The cashier's working screen. Products are chosen from a searchable, category-filtered grid on the
left; the order is assembled in the cart in the middle; a live receipt preview sits on the right.
Payment options appear **below the cart**. Completing the sale writes an immutable transaction,
allocates a receipt number, decrements tracked stock and produces a digital receipt — all in one
database transaction.

The screen is designed for speed: one click adds a product, quantity controls are large, totals are
the most prominent numbers, and the sale can be completed with the keyboard.

## 2. Scope

**In:** product grid with search/category filters, cart management, discount, live totals, payment
section, finalize, live receipt preview, stock enforcement, stale-cart protection, success/failure
handling, cart persistence guard within the session.

**Out:** hold/park orders, split payments, refunds, customer records, per-line discounts, manual price
override, barcode scanning, printing, offline sync.

## 3. Actors and permissions

| Actor | Capability |
|---|---|
| Cashier | Full selling flow; discount limited by `pos.maxCashierDiscountPercent` |
| Manager / Admin | Full selling flow; discount unlimited (still 0–100%) |

Viewed products respect `is_active = 1`. Archived or missing products cannot be added or finalized.

## 4. Functional requirements

### 4.1 Layout

| ID | Requirement |
|---|---|
| FR-SALES-01 | The screen renders exactly three columns in this order: **Product Grid**, **Shopping Cart**, **Receipt Preview**, at every supported window size (≥ 1180 px).|
| FR-SALES-02 | The **Payment** section is positioned below the cart contents, inside the center column, and is always visible without leaving the screen. |
| FR-SALES-03 | The right column shows the receipt preview at all times, including when the cart is empty. |
| FR-SALES-04 | No tabs, drawers, accordions or reflow may replace or hide any of the three columns at ≥ 1180 px. |

### 4.2 Product grid

| ID | Requirement |
|---|---|
| FR-SALES-05 | Load active products (with category name, price, stock state, image/thumbnail) and active categories. |
| FR-SALES-06 | Search matches product name or SKU, case-insensitive, substring; results update after 150 ms of typing without a full app reload. |
| FR-SALES-07 | Category chips filter the grid; `All` is selected by default; chips show only active categories that are referenced by at least one active product (plus `All`). |
| FR-SALES-08 | Each card shows image (or placeholder), name, price and category; low stock shows `LOW STOCK · N`; zero stock shows `OUT OF STOCK` and disables adding. |
| FR-SALES-09 | Clicking a product card adds **1 unit** to the cart; clicking again increments. The card briefly shows a selected state (150 ms). |
| FR-SALES-10 | Untracked products (`track_inventory = 0`) never show stock badges and can be sold up to 999 units. |

### 4.3 Cart

| ID | Requirement |
|---|---|
| FR-SALES-11 | The cart holds unique product lines: `{ productId, name, unitPriceCentavos, quantity, stockAvailable, tracked }`, plus derived totals. |
| FR-SALES-12 | `+` increments by 1 up to the available stock (or 999 untracked). At the limit it is disabled and a toast explains the limit. |
| FR-SALES-13 | `−` decrements by 1; at quantity 1 it is disabled (removal is explicit). |
| FR-SALES-14 | Quantity can be typed directly; invalid input is rejected on blur and restored to the previous value with a field message. |
| FR-SALES-15 | The trash icon removes the line and shows an undo toast for 5 s that restores the line at its previous quantity (if stock still allows). |
| FR-SALES-16 | **Clear** empties the cart after a confirmation; it is disabled when empty. |
| FR-SALES-17 | The cart shows Subtotal, Discount, Tax and Grand Total, recomputed on every change using the shared pricing module. |
| FR-SALES-18 | Leaving the Sales screen (nav, logout, lock) while items exist requires confirmation: "You have an unfinished order. Leaving will clear it." |
| FR-SALES-19 | The cart survives navigation within the app during the session but is never persisted to disk. |

### 4.4 Discount

| ID | Requirement |
|---|---|
| FR-SALES-20 | Discount modal offers **Percent** (0–100, up to 2 decimals) or **Fixed** (₱0.00 up to subtotal) and shows a live preview of the new total. |
| FR-SALES-21 | A Cashier whose discount would exceed `pos.maxCashierDiscountPercent` (computed on the subtotal for both types) is blocked with "Discounts above X% need a manager." — the value is not silently clamped. |
| FR-SALES-22 | Discount is applied before tax; the taxable base is `subtotal − discount`. |
| FR-SALES-23 | Removing the discount restores the original totals; the receipt preview labels it (e.g. "Discount (5%)" or "Discount"). |

### 4.5 Payment section

| ID | Requirement |
|---|---|
| FR-SALES-24 | Four method tiles: **Cash**, **GCash**, **Maya**, **Credit/Debit Card**. Cash is preselected. Selection is exclusive. |
| FR-SALES-25 | Cash requires `amountTendered >= grandTotal`; quick chips are Exact, +₱100, +₱500, +₱1,000 (rounded up) and the computed change is displayed live. |
| FR-SALES-26 | GCash/Maya/Card show an optional reference field (≤ 40 chars) with the note "Recorded manually — not processed." |
| FR-SALES-27 | **Complete Sale** is disabled when the cart is empty, the cash amount is invalid, or a request is in flight; it shows the grand total in its label. |
| FR-SALES-28 | Finalization is idempotent per click: while in flight the button is disabled and a second submission cannot create a second sale. |

### 4.6 Finalize

| ID | Requirement |
|---|---|
| FR-SALES-29 | Finalize sends only `productId` + `quantity` per line, the discount, the expected totals, and payment data. The main process reloads product prices and recomputes everything. |
| FR-SALES-30 | If the recomputed totals differ from the expected totals, the sale is rejected with `CART_STALE` and the names of affected products; the UI offers "Refresh cart". |
| FR-SALES-31 | If any tracked product has insufficient stock, the sale is rejected with `INSUFFICIENT_STOCK` naming product and available quantity; nothing is written. |
| FR-SALES-32 | On success the response contains `{ saleId, receiptNo, subtotalCentavos, discountCentavos, taxCentavos, totalCentavos, itemCount, changeCentavos }`; the cart is cleared, the receipt becomes final (PAID), and a success dialog offers **New Sale** (Enter) and **Close**. **View Receipt** is deferred to M6, when sale history exists. |
| FR-SALES-33 | After finalize the price/stock data in the grid refreshes so the next sale sees current stock. |
| FR-SALES-34 | A failed finalize preserves the cart exactly as it was, with the error visible. |

### 4.7 Receipt preview

| ID | Requirement |
|---|---|
| FR-SALES-35 | The preview updates on every cart/discount/method change and shows: store header, `DRAFT` status, receipt number placeholder ("Pending"), local date/time, cashier name, lines (qty × name, amount), subtotal, discount, tax, total, payment method, tendered/change or reference, and the configured footer. |
| FR-SALES-36 | The preview lists every cart line (scrolls internally) and never truncates the total. |
| FR-SALES-37 | After finalize it shows the real receipt number and `PAID`, matching the stored sale exactly. |

**Logo slot (synced with Settings 1.2):** `sales.context().store.logoPath` supplies the managed
logo path. The receipt preview renders the uploaded `images/branding/logo.webp`, or the default `₱`
POS mark when no logo is set. Store name, address, contact, TIN and footer come from settings.

### 4.8 Keyboard

| ID | Requirement |
|---|---|
| FR-SALES-38 | `F2` focuses search; `F4` focuses the payment amount; `Ctrl/Cmd+Backspace` clears the cart (confirm); `Enter` in search adds the first result; `Esc` closes the top dialog. |
| FR-SALES-39 | All controls are reachable by `Tab` with visible focus; the tab order follows grid → cart → totals → payment. |

## 5. User interactions — the standard sale

1. Cashier opens **Sales** (default landing after login).
2. Types in search (`F2`) or clicks a category chip.
3. Clicks a product card → it appears in the cart with quantity 1; the receipt preview updates.
4. Repeats for more products; adjusts quantities with `+`/`−` or by typing.
5. Optionally opens **Add discount**, chooses Percent 5 (₱16.25 off) and sees the total update to
   ₱345.80 before applying.
6. Selects **Cash**, types `400`, sees "Change ₱54.20".
7. Presses **Complete Sale · ₱345.80**.
8. Success dialog: receipt `INV-20261209-0007`, change ₱54.20, **New Sale** focused.
9. Presses `Enter` → empty cart, receipt preview shows the last final receipt until a new item is
   added (or resets to draft on first add). Grid stock reflects the decrement.

Alternative: select **GCash**, type reference `1234 5678 9012`, complete; receipt shows the reference
and `PAID`.

## 6. Inputs

| Input | Type | Required | Constraints |
|---|---|---|---|
| `items[].productId` | uuid | yes | must exist, be active, have stock if tracked |
| `items[].quantity` | integer | yes | 1–999 per line; ≤ available stock if tracked |
| `discount.type` | enum | yes | `NONE` / `PERCENT` / `FIXED` |
| `discount.value` | integer | when not NONE | PERCENT: basis points 0–10000 (2-decimal UI); FIXED: 0–subtotal centavos |
| `expected.subtotalCentavos` … `totalCentavos` | integer | yes | used for staleness detection only |
| `payment.method` | enum | yes | `CASH` / `GCASH` / `MAYA` / `CARD` |
| `payment.amountTenderedCentavos` | integer | for CASH | ≥ grand total |
| `payment.reference` | string | no | ≤ 40 chars, trimmed, printable ASCII |

## 7. Outputs

`SalesContext` — returned by `sales.context` before an order can be priced (architecture §4.2):

```ts
{
  store: { name: string, address: string, contact: string, tin: string, receiptFooter: string },
  tax: { enabled: boolean, rateBp: number, inclusive: boolean },
  discountCapPercent: number | null   // Cashier cap; null for Manager/Admin
}
```

`FinalizeSaleResult`:

```ts
{
  saleId: string,
  receiptNo: string,          // INV-YYYYMMDD-NNNN
  subtotalCentavos: number,
  discountCentavos: number,
  taxCentavos: number,
  totalCentavos: number,
  itemCount: number,
  changeCentavos: number | null
}
```

Persisted: one `sales` row, N `sale_items` rows with snapshots, one `receipt_sequences` increment,
N `inventory_movements` (`SALE`), N `products.stock_qty` updates, one audit row.

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-SALES-01 | Quantity must be a positive integer; decimals, negatives, `e`, `+` and blanks are rejected. |
| VR-SALES-02 | A tracked product cannot be sold beyond its current stock; the cap is re-checked in main inside the transaction. |
| VR-SALES-03 | An archived or missing product in the cart blocks finalize with `CART_STALE`. |
| VR-SALES-04 | A fixed discount cannot exceed the subtotal; a percent discount cannot exceed 100%. |
| VR-SALES-05 | Cash tendered must be ≥ total and is capped at ₱1,000,000 per sale (typo guard). |
| VR-SALES-06 | Reference is trimmed; characters outside printable ASCII are rejected with a field error; empty is treated as absent. |
| VR-SALES-07 | Grand total must be ≥ 0 and is recomputed server-side; client totals are never trusted. |
| VR-SALES-08 | The cart must contain at least one line and total quantity ≥ 1. |
| VR-SALES-09 | A cashier's effective discount percentage (discount ÷ subtotal) must not exceed the configured cap. |

## 9. Error handling

| Condition | Code | UI behavior |
|---|---|---|
| Not signed in | `AUTH_REQUIRED` | Redirect to login; cart cleared after confirmation |
| Product archived/price changed/stock changed since add | `CART_STALE` | Banner listing affected products; buttons **Refresh cart** / **Cancel** |
| Not enough stock | `INSUFFICIENT_STOCK` | Red highlight on affected cart lines + toast with available quantity; sale untouched |
| Cashier discount above cap | `DISCOUNT_LIMIT` | Modal shows the cap; Apply disabled |
| Invalid cash amount | `VALIDATION_ERROR` (field) | Inline under the amount; complete disabled |
| Duplicate submit | — | Button disabled while in flight; server would also reject a stale cart |
| Database write failure | `DB_ERROR` | "The sale was not saved. Nothing was charged or deducted." + Retry; cart preserved |
| Receipt sequence failure | `DB_ERROR` | Entire transaction rolls back; no partial sale |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-SALES-01 | The Sales screen shows three columns in the approved order with the payment section below the cart. |
| AC-SALES-02 | The receipt preview is visible at all times, including with an empty cart. |
| AC-SALES-03 | Clicking a product adds 1; clicking again increments the same line (no duplicate lines). |
| AC-SALES-04 | `+` stops at available stock; `−` stops at 1; trash removes with a working 5 s undo. |
| AC-SALES-05 | Typing a quantity updates the line total, subtotal, tax, total and receipt preview immediately. |
| AC-SALES-06 | Removing all lines shows the empty-cart state and disables Complete Sale. |
| AC-SALES-07 | Totals equal the shared pricing module for percent, fixed, zero and maximum discounts. |
| AC-SALES-08 | A Cashier cannot apply a discount above the cap; a Manager can. |
| AC-SALES-09 | Cash below the total cannot be submitted; a valid amount displays exact change. |
| AC-SALES-10 | Each of the four methods completes a sale and appears on the receipt with `PAID`. |
| AC-SALES-11 | A completed sale decrements tracked stock by exactly the sold quantity and writes one `SALE` movement per line. |
| AC-SALES-12 | Untracked products do not change stock and produce no movements. |
| AC-SALES-13 | Attempting to sell more than available stock is blocked with a named message and writes nothing. |
| AC-SALES-14 | Changing a product's price or archiving it after it is added blocks finalize with `CART_STALE`. |
| AC-SALES-15 | Double-clicking Complete Sale creates exactly one sale and one receipt number. |
| AC-SALES-16 | A successful sale clears the cart and shows the receipt number and change (cash). |
| AC-SALES-17 | A failed sale leaves the cart unchanged and shows an actionable error. |
| AC-SALES-18 | Keyboard shortcuts (`F2`, `F4`, `Enter`, `Esc`) behave as specified. |
| AC-SALES-19 | Navigating away or logging out with items prompts for confirmation. |
| AC-SALES-20 | No sale can be completed without at least one line. |
| AC-SALES-21 | The layout at 1180×720 and 1920×1080 remains three columns with no horizontal scrolling of the page. |
| AC-SALES-22 | No hardware, printer, scanner or payment gateway call occurs anywhere in the flow. |

## 11. Out of scope

Hold/park orders, split tender, refunds, per-line discounts, manual price override, customer lookup,
sale notes UI, discounts requiring a PIN prompt (cap-only in v1), preset discount buttons.

## 12. Open questions

- **OQ-03** Split payments — proposed out of scope. Confirm.
- **OQ-05** Should an over-cap discount offer a manager-override PIN dialog instead of a hard block?
  Proposed: hard block in v1.
- **OQ-15** **Resolved (v1.1):** "New Sale" keeps the last receipt visible until the next item is
  added, so the cashier can still read the change; the first add switches the preview back to DRAFT.
  Implemented in `ReceiptPreview` / `cart.store`.
- **OQ-16** Should the product grid support a grid/list density toggle? Proposed: no.

## 13. Test notes

- Unit: cart reducer (add/increment/decrement/remove/undo/clear), pricing integration, quantity
  parsing, stock caps, discount cap math, finalize schema (empty cart, duplicate lines, references).
- Integration: 1-line and 50-line sale; all four methods; discount types; stale price; archived
  product; insufficient stock; sequence uniqueness; every rejection leaves no sale, stock or
  movement behind.
- E2E: the standard sale end to end (typed quantity, stepper, remove/undo, navigation guard),
  the cashier cap, keyboard shortcuts, no horizontal overflow at 1180×720 and a 1920-wide window,
  and an assertion that the three panels exist side by side with payment under the cart.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification; three-column layout approved |
| 1.1 | 2026-12-11 | Approved at M4. Added the `sales.context` bootstrap contract; success dialog is New Sale + Close (View Receipt deferred to M6); finalize result listed in full; OQ-15 resolved (last receipt stays until the next item); logo slot uses initials until Settings (M8) |
| 1.2 | 2026-12-23 | Logo slot synced: `sales.context().store.logoPath` renders uploaded logo or default `₱` mark. Locked three-column layout unchanged. |
