# Feature 05 — Inventory Management

**Module:** R-05 · **Version:** 1.1 (approved) · **Status:** Implemented (M3)
**Depends on:** products · **Used by:** Sales, Dashboard, Reports
**Related:** `database-design.md §3, §7`, `docs/02-decisions.md` ADR-006

---

## 1. Description

Explains and controls stock. Every quantity change on the system — initial stock, a sale, a void
return, or a manual adjustment — is an immutable ledger entry. The product's current quantity is a
running balance that can always be proven by summing the ledger.

Managers and Admins view stock levels, filter for low/out-of-stock, and record adjustments with a
mandatory reason. Cashiers cannot access this module; they only see stock availability on the Sales
grid.

## 2. Scope

**In:** stock levels table with filters and stock value, adjustment modal (in/out/correction),
movement history with filters and pagination, reconciliation check, low-stock definitions.

**Out:** purchase orders, suppliers, receiving documents, transfers between locations, batch/expiry
tracking, serial numbers, automated reordering, stocktake sessions with variance approval.

## 3. Actors and permissions

| Action | Cashier | Manager | Admin |
|---|:--:|:--:|:--:|
| View stock levels / movements | ❌ | ✅ | ✅ |
| Adjust stock | ❌ | ✅ | ✅ |
| Reconcile ledger vs balance | ❌ | ❌ | ✅ |

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-INV-01 | **Stock levels** lists tracked products with name, SKU, category, on hand, threshold, stock state (`IN_STOCK` / `LOW` / `OUT`), stock value at cost (`stock_qty × cost_centavos`), and last movement time. |
| FR-INV-02 | Untracked products are excluded from stock levels and show a hint that they are not inventory-tracked (visible via the product list instead). |
| FR-INV-03 | Filters: search (name/SKU), category, `Low stock only`, `Out of stock only`; default sort by name. |
| FR-INV-04 | Summary strip: total stock value at cost, low-stock count, out-of-stock count. |
| FR-INV-05 | **Adjust stock** modal offers `ADJUSTMENT_IN` (Add), `ADJUSTMENT_OUT` (Remove), `CORRECTION` (Set counted quantity). |
| FR-INV-06 | Every adjustment requires a reason of 3–200 characters and shows a live preview: current → new quantity, with the delta. |
| FR-INV-07 | `ADJUSTMENT_IN` increases stock by a positive integer; `ADJUSTMENT_OUT` decreases by a positive integer and is refused if it would go below zero; `CORRECTION` sets an absolute count ≥ 0 and records the difference (which may be zero). |
| FR-INV-08 | Each adjustment writes exactly one `inventory_movements` row with before/after balances, type, reason, actor and timestamp, and updates `products.stock_qty` in the same transaction. |
| FR-INV-09 | Adjustments are refused for untracked products. |
| FR-INV-10 | **Movement history** shows date/time, product, type badge, signed delta, before → after, reason, actor; filterable by product, type and date range; paginated at 50. |
| FR-INV-11 | `SALE` and `VOID_RETURN` movements are system-generated and cannot be created, edited or deleted from this module. |
| FR-INV-12 | **Reconcile** (Admin) compares every product's `stock_qty` with `SUM(quantity_delta)` and reports mismatches with the product, stored balance and ledger sum; if all match, it reports "All stock balances match the ledger." |
| FR-INV-13 | Reconcile is read-only. A repair action is not offered in v1; a mismatch is an incident to investigate, not a button to press. |
| FR-INV-14 | Low stock is defined as `0 < stock_qty <= low_stock_threshold`; out of stock is `stock_qty = 0`, for tracked active products. |
| FR-INV-15 | Inventory changes are audited (`STOCK_ADJUSTED`) with before/after and reason. |
| FR-INV-16 | Stock levels and dashboard low-stock counts use the same definition and are consistent after each adjustment/sale. |

## 5. User interactions

### 5.1 Receive stock

1. Inventory → find "Iced Latte" (search) → **Adjust**.
2. Type **Add**, quantity `24`, reason "Delivery from supplier, DR 1042".
3. Preview: 6 → 30.
4. Save → toast "Stock updated: Iced Latte 6 → 30" and the movement appears at the top of history.

### 5.2 Remove damaged stock

1. Adjust → **Remove**, quantity `2`, reason "Damaged cups, spilled".
2. Attempting to remove more than on hand is blocked: "Only 6 on hand."
3. Save → stock 4, badge becomes `LOW STOCK · 4` if the threshold is 5.

### 5.3 Correct after a count

1. Adjust → **Set counted quantity**, enter `18`, reason "Month-end physical count".
2. Preview shows 22 → 18 (delta −4) with the explanation "The difference is recorded as a movement."
3. Save → one `CORRECTION` movement with delta −4.

### 5.4 Audit a product

1. History tab → filter product "Iced Latte".
2. Every sale, void and adjustment is listed oldest/newest with actor and reason; totals reconcile to
   the current quantity.

## 6. Inputs

| Field | Type | Required | Constraints |
|---|---|---|---|
| `productId` | uuid | yes | tracked, exists, active or archived (archived allowed for cleanup with reason) |
| `type` | enum | yes | `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` / `CORRECTION` |
| `quantity` | integer | yes | IN/OUT: 1–1,000,000; CORRECTION: 0–1,000,000 |
| `reason` | text | yes | 3–200 chars, trimmed |
| `expectedStock` | integer | no | optimistic token: the balance the form displayed; a mismatch returns `CONFLICT` and writes nothing |
| `from` / `to` | date | no | movement filter, `to` exclusive next day |
| `productId` filter | uuid | no | movement filter |

## 7. Outputs

- `StockRow` DTO: product identity, `stockQty`, `threshold`, `stockState`, `stockValueCentavos`,
  `lastMovementAt`.
- `Movement` DTO: `{ id, productId, productName, type, quantityDelta, stockBefore, stockAfter,
  reason, userName, createdAt, referenceType, referenceId }`.
- Side effects: movement row, product balance, audit row.
- Reconcile result: `{ checked: number, mismatches: [{ productId, name, stockQty, ledgerSum }] }`.

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-INV-01 | Quantity is a positive integer for IN/OUT and a non-negative integer for CORRECTION. |
| VR-INV-02 | OUT quantity > current stock is rejected with the available amount. |
| VR-INV-03 | Reason is mandatory for every manual adjustment and stored verbatim (trimmed). |
| VR-INV-04 | The ledger row's `stock_after` must equal `stock_before + quantity_delta` (DB CHECK). |
| VR-INV-05 | Adjusting a tracked product can never leave `stock_qty < 0`. |
| VR-INV-06 | `SALE` movements must have a negative delta and `VOID_RETURN` a positive one (DB CHECK). |
| VR-INV-07 | Untracked products cannot be adjusted. |
| VR-INV-08 | Reconcile uses a single query per check and reports all mismatches, not just the first. |
| VR-INV-09 | When `expectedStock` is supplied it must equal the balance at save time; otherwise the adjustment is refused with `CONFLICT`. |

## 9. Error handling

| Condition | Code | Message |
|---|---|---|
| Remove more than on hand | `VALIDATION_ERROR` | "Only 6 on hand. Enter 6 or fewer." |
| Missing/short reason | `VALIDATION_ERROR` | "Enter a reason (at least 3 characters)." |
| Untracked product | `CONFLICT` | "This product does not track inventory." |
| Concurrent change made the stock different | `CONFLICT` | "Stock changed while you were editing. Review the new quantity." (re-read and show) |
| Ledger mismatch found | — | Neutral report listing mismatches; instructs to contact support; no auto-repair |
| Permission denied | `FORBIDDEN` | "Only managers and administrators can adjust stock." |
| DB failure | `DB_ERROR` | "Stock was not changed." + retry |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-INV-01 | Stock levels show every active tracked product with on hand, threshold, state and value at cost. |
| AC-INV-02 | Low-stock and out-of-stock filters return exactly the products matching the definitions in FR-INV-14. |
| AC-INV-03 | Adding stock creates one movement with correct before/after and raises the balance by the delta. |
| AC-INV-04 | Removing more than on hand is blocked and writes nothing. |
| AC-INV-05 | A correction sets the counted quantity and records the exact difference (including a zero-delta correction). |
| AC-INV-06 | A manual adjustment without a reason is rejected in both renderer and main. |
| AC-INV-07 | After any sequence of sales, voids and adjustments, `stock_qty = Σ quantity_delta` for every product. |
| AC-INV-08 | Sale movements are visible in history but cannot be created or altered manually. |
| AC-INV-09 | Reconcile reports zero mismatches on a healthy database and detects a deliberately corrupted balance. |
| AC-INV-10 | Stock values are computed as `stock_qty × cost_centavos` and displayed as currency. |
| AC-INV-11 | Cashiers cannot access Inventory; the IPC calls return `FORBIDDEN`. |
| AC-INV-12 | Adjustments appear in the audit log with the reason and actor. |
| AC-INV-13 | Stock level and dashboard low-stock counts agree after every adjustment. |

## 11. Out of scope

Purchase orders/suppliers, receiving documents, multi-location transfers, batch/expiry, serials,
automated reordering, stocktake sessions, negative stock policies, cost-method accounting (FIFO/
weighted average). Stock value at cost is a simple quantity × current cost.

## 12. Open questions

- **OQ-20** Should archived products be adjustable? **Resolved (M3): yes.** A Manager can zero out
  or correct leftover stock before an Admin deletes an unreferenced product; the reason is still
  mandatory and archived products stay out of the stock-levels table and summary.
- **OQ-21** Should a reconciliation repair be offered later? **Resolved (M3): no in v1.** The report
  is read-only; a mismatch is investigated, never hidden with an adjustment.
- **OQ-22** Should adjustments support a decimal quantity (e.g. weighed goods)? **Resolved (M3):
  no** (A-02). Quantities are whole units.

## 13. Test notes

- Unit: state derivation, delta computation for corrections, reason validation, stock-value math.
- Integration: all three adjustment types; negative guard; concurrent adjustment; ledger equality
  after 100 mixed operations; reconcile mismatch detection via test-only SQL corruption.
- E2E: adjust up/down/correct; verify history rows, badges and dashboard counts.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification |
| 1.1 | 2026-12-11 | M3 implemented. Added the optional `expectedStock` optimistic token (§6, VR-INV-09) to satisfy the concurrent-change `CONFLICT` rule. Resolved OQ-20 (archived products adjustable), OQ-21 (no repair action) and OQ-22 (whole quantities only). |
