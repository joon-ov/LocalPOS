# Feature 08 — Sales History

**Module:** R-08 · **Version:** 1.1 (approved) · **Status:** Implemented (M6)
**Depends on:** sales, receipt, inventory, auth · **Related:** `ui-design.md §7.6`

---

## 1. Description

The complete record of what was sold. Every completed sale is listed newest-first with its receipt
number, time, cashier, item count, total, payment method and status. A sale can be opened to view its
digital receipt and metadata, and a Manager or Admin can **void** it — an attributed correction that
restores stock and keeps the original record visible.

History is append-only. Sales are never edited or deleted. A void is the only mutation, and it is
itself recorded.

## 2. Scope

**In:** list with filters and pagination, receipt search, detail view, CSV export of the filtered
list, void with reason, role-based scoping, voided-sale presentation.

**Out:** editing a sale, deleting a sale, refunds with money returned, partial voids, re-opening a
voided sale, exporting receipts in bulk archives, customer data, returns/exchanges.

## 3. Actors and permissions

| Action | Cashier | Manager | Admin |
|---|:--:|:--:|:--:|
| View sales — own, current day | ✅ | ✅ | ✅ |
| View sales — all users, any date | ❌ | ✅ | ✅ |
| Search/filter by cashier or date | ❌ | ✅ | ✅ |
| Export the filtered list (CSV) | ❌ | ✅ | ✅ |
| View a receipt | own, current day | any | any |
| Void a sale | ❌ | ✅ | ✅ |

Scoping is enforced in the main process: a Cashier's `sales.list` ignores any date/cashier input and
returns only their sales within the current local day.

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-HIST-01 | List sales newest-first with receipt no, local date/time, cashier, item count, total, method, status. |
| FR-HIST-02 | Filters: date range (default **Today**), cashier, payment method, status (All / Completed / Voided), receipt-number search. |
| FR-HIST-03 | Pagination of 25 rows with total count; changing filters resets to page 1. |
| FR-HIST-04 | Receipt search matches the exact or partial receipt number, case-insensitive. |
| FR-HIST-05 | Clicking a row opens a detail drawer: the digital receipt plus metadata (created, cashier, items, method, reference, tendered/change, void info). |
| FR-HIST-06 | Within the drawer, permitted users can **Save receipt as PDF/PNG** via the receipt module. |
| FR-HIST-07 | A **Void sale** action is shown only to Manager/Admin and only for `COMPLETED` sales. |
| FR-HIST-08 | Voiding requires a reason (5–200 chars) and a typed confirmation of the word `VOID`; cancelling changes nothing. |
| FR-HIST-09 | A void, in one transaction: sets `status='VOIDED'`, `voided_by`, `void_reason`, `voided_at`; restores each tracked line's quantity with a `VOID_RETURN` movement; writes an audit row. |
| FR-HIST-10 | A voided sale keeps its amounts, tendered/change and items; it is excluded from revenue, KPIs and top-product totals, and counted separately as a void. |
| FR-HIST-11 | Voiding an already-voided sale returns `SALE_ALREADY_VOIDED` and changes nothing (idempotent). |
| FR-HIST-12 | Voiding a sale containing untracked products restores nothing for those lines. |
| FR-HIST-13 | A voided sale's receipt is marked `VOIDED` with reason, actor and timestamp. |
| FR-HIST-14 | The list and CSV use the same filters and ordering. |
| FR-HIST-15 | CSV export writes a file via a save dialog with the columns: receipt no, date/time (local ISO), cashier, item count, subtotal, discount, tax, total, payment method, status, void reason, voided by, voided at. |
| FR-HIST-16 | Empty results show "No sales found for these filters." with a Reset filters action. |
| FR-HIST-17 | Every row and detail shows times in local time; exports include local ISO timestamps. |
| FR-HIST-18 | Filters persist while navigating within History but reset on logout. |

## 5. User interactions

### 5.1 Find a sale

1. History opens on **Today**, newest first.
2. Manager selects **Last 7 days**, cashier "Ana", method **GCash**.
3. Table updates; total count shown.
4. Types `0007` in the receipt search → only matching receipt(s).

### 5.2 Void

1. Manager opens `INV-20261209-0007`.
2. Clicks **Void sale** (danger).
3. Dialog explains: "This restores 3 items to stock and marks the sale VOIDED. It cannot be undone."
4. Enters reason "Customer changed order after payment — wrong size." and types `VOID`.
5. Confirms → spinner → drawer refreshes: status `VOIDED`, reason and actor shown; toast
   "Sale voided. Stock restored."
6. Inventory now shows the restored quantities; the sale remains in history.

### 5.3 Export

1. Applies filters → **Export CSV** → chooses a location.
2. File contains exactly the filtered rows (all pages, not just the visible page) and a UTF-8 BOM for
   spreadsheet compatibility.

## 6. Inputs

| Field | Type | Required | Constraints |
|---|---|---|---|
| `from` | date | no | default today; `to` exclusive |
| `to` | date | no | ≥ from; range ≤ 366 days |
| `cashierId` | uuid | no | Manager/Admin only |
| `method` | enum | no | `CASH`/`GCASH`/`MAYA`/`CARD` |
| `status` | enum | no | `ALL` / `COMPLETED` / `VOIDED` |
| `receiptQuery` | text | no | 1–30 chars |
| `page` | integer | no | ≥ 1, page size 25 |
| `saleId` | uuid | for detail | must exist and be visible |
| `voidReason` | text | for void | 5–200 chars, trimmed |
| `confirmWord` | text | for void | must equal `VOID` exactly |

## 7. Outputs

- `SaleSummary`: `{ id, receiptNo, createdAt, cashierName, itemCount, totalCentavos,
  paymentMethod, status }`.
- `SaleDetail`: summary + `items[]` (snapshots) + payment fields + totals + `void{reason, byName, at}`.
- `PagedResult<SaleSummary>`: `{ rows, page, pageSize, total, totalPages }`.
- Void side effects: updated sale, N `VOID_RETURN` movements, N stock increments, audit `SALE_VOIDED`.
- CSV file path.

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-HIST-01 | Date ranges are validated; `to` is exclusive at local midnight; max 366 days. |
| VR-HIST-02 | A Cashier's request is server-clamped to `cashier_id = self` and the current local day regardless of input. |
| VR-HIST-03 | Void reason must be ≥ 5 and ≤ 200 characters after trimming. |
| VR-HIST-04 | The confirmation word must match `VOID` case-insensitively after trimming. |
| VR-HIST-05 | Only `COMPLETED` sales can be voided. |
| VR-HIST-06 | Void restores exactly `SUM(quantity)` per tracked product from the sale's lines, once. |
| VR-HIST-07 | A void cannot make any stock negative (it only adds), but it must respect archived products (movement still recorded). |
| VR-HIST-08 | Page size is fixed at 25; larger requests are clamped. |
| VR-HIST-09 | Receipt search is escaped and treated literally (no SQL wildcards from user input). |

## 9. Error handling

| Condition | Code | Message |
|---|---|---|
| No permission for range | `FORBIDDEN` | "Only managers can view other cashiers' sales." |
| Sale not found | `NOT_FOUND` | "Sale not found." |
| Already voided | `SALE_ALREADY_VOIDED` | "This sale is already voided." |
| Reason too short | `VALIDATION_ERROR` | "Enter a reason (at least 5 characters)." |
| Missing confirmation | `VALIDATION_ERROR` | "Type VOID to confirm." |
| Concurrent void by another user | `SALE_ALREADY_VOIDED` | Toast + refresh detail |
| Export write failure | `IO_ERROR` | "Could not save the CSV. Choose another location." |
| Large range exceeds limit | `VALIDATION_ERROR` | "Choose a range of 366 days or less." |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-HIST-01 | History lists completed and voided sales newest-first with correct columns. |
| AC-HIST-02 | Filters (date, cashier, method, status, receipt) narrow results and the total count matches. |
| AC-HIST-03 | Pagination shows 25 rows per page and navigates correctly. |
| AC-HIST-04 | A Cashier sees only their own sales from today, even with tampered filter input. |
| AC-HIST-05 | A Manager sees all cashiers and any range within the limit. |
| AC-HIST-06 | Opening a row shows its receipt and metadata matching the stored values. |
| AC-HIST-07 | Voiding requires role, reason and typed confirmation; cancelling leaves everything unchanged. |
| AC-HIST-08 | A void restores stock exactly once, writes `VOID_RETURN` movements, and marks the sale VOIDED with actor, time and reason. |
| AC-HIST-09 | A second void attempt changes nothing and reports `SALE_ALREADY_VOIDED`. |
| AC-HIST-10 | Voided sales remain listed, are excluded from revenue KPIs/reports, and appear in the void count. |
| AC-HIST-11 | Voided receipts display the VOIDED treatment and preserve all original amounts. |
| AC-HIST-12 | CSV export contains all filtered rows (not only the page) with the specified columns. |
| AC-HIST-13 | Untracked lines are not restocked on void. |
| AC-HIST-14 | Every void is attributed in the audit log. |

## 11. Out of scope

Editing sales, deleting sales, refunds/money return, partial line voids, exchanges, re-opening a void,
bulk PDF archives, customer/sale notes, printing.

## 12. Open questions

- **OQ-28** *(Resolved 2026-12-15)* Should a void be reversible ("un-void") by an Admin? **No.**
  Voids are permanent and attributed; corrections are made by creating a new sale.
- **OQ-29** *(Resolved 2026-12-15)* Should the void reason be chosen from presets plus free text?
  **No.** Free text only (5–200 characters, trimmed).
- **OQ-30** *(Resolved 2026-12-15)* Should Cashiers be able to see their own sales from previous
  days (read-only)? **No.** Cashiers see only their own sales from the current local day (consistent
  with receipt access).

## 13. Test notes

- Integration: scoping matrix; filter combinations; void atomicity and idempotency; stock restoration
  for mixed tracked/untracked sales; archived product restock; report exclusion after void.
- Unit: date-range validation, receipt-query escaping, CSV escaping (commas, quotes, newlines).
- E2E: manager void flow with typed confirmation; cashier cannot see the Void action.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification |
| 1.1 | 2026-12-15 | Approved for M6. OQ-28/29/30 resolved (no un-void; free-text reason only; Cashier current local day only). |
