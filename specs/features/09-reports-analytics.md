# Feature 09 — Reports and Analytics

**Module:** R-09 · **Version:** 1.1 · **Status:** Implemented (M7)
**Depends on:** sales, payments, products, inventory, users · **Related:** `ui-design.md §7.7`

---

## 1. Description

Read-only business reporting over completed sales. The module answers: how much did we sell, how did
customers pay, what sold best, which categories carry revenue, when do sales happen, and how is each
cashier performing. Every report accepts a date range and can be exported to CSV.

All figures derive from `sales` and `sale_items`; voided sales are excluded from revenue metrics and
counted separately. Numbers match the Dashboard and Sales History for the same period.

## 2. Scope

**In:** date-range presets and custom range, sales summary KPIs, payment method breakdown, top
products, category breakdown, sales over time, cashier performance, inventory snapshot, CSV export
per block.

**Out:** profit/margin reporting (cost data is incomplete by design), forecasting, tax filing forms,
BIR reports, supplier reports, customer analytics, custom report builder, scheduled/emailed reports,
cross-store comparison.

## 3. Actors and permissions

| Actor | Capability |
|---|---|
| Cashier | ❌ No access to Reports |
| Manager | All reports and exports |
| Admin | All reports and exports |

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-REP-01 | A range selector offers **Today**, **Yesterday**, **Last 7 days**, **This month**, **Custom**; the chosen range is displayed in a human-readable form. |
| FR-REP-02 | All blocks use the same `[from, to)` local-day range and update together when the range changes. |
| FR-REP-03 | **Summary** block: Gross Sales, Net Sales, Transactions, Average Sale, Items Sold, Discounts Given, Tax Collected, Voids (count and value). |
| FR-REP-04 | Metric definitions are fixed: Gross Sales = Σ `total_centavos` of completed sales; Net Sales = Gross − Tax (tax-exclusive presentation) when tax is exclusive, otherwise Gross; Discounts = Σ `discount_centavos`; Tax = Σ `tax_centavos`; Average = Gross ÷ Transactions (0 when none, half-up integer centavos); Items Sold = Σ `item_count`; Voids = count and Σ totals of voided sales in range. |
| FR-REP-05 | **Payment methods** block: donut chart plus a table of count, total and share of gross for each method; methods with zero activity appear with zero values. |
| FR-REP-06 | **Top products** block: up to 10 products ranked by quantity sold, with revenue and share; ties broken by revenue then name. |
| FR-REP-07 | **Sales by category** block: horizontal bars with revenue and share, grouped by the product's current category. |
| FR-REP-08 | **Sales over time** block: for a single local day, 24 hourly buckets; for multi-day ranges, one bucket per local day; empty buckets are rendered as zero, not gaps. |
| FR-REP-09 | **Cashier performance**: per cashier — sales count, gross, average, items sold, void count. |
| FR-REP-10 | **Inventory snapshot**: stock value at cost, total units on hand, low-stock count, out-of-stock count (not date-ranged; current state). |
| FR-REP-11 | Every block has an **Export CSV** action writing only that block's rows for the selected range. |
| FR-REP-12 | Empty ranges show an `EmptyState` inside the affected card ("No sales in this period.") with the KPI row showing zeros; charts do not render empty axes. |
| FR-REP-13 | The screen remembers the last selected range during the session and resets to Today on logout. |
| FR-REP-14 | A report refresh control reloads all blocks; data older than 60 s while visible triggers an automatic refresh at most once per minute. |
| FR-REP-15 | Amounts are formatted `₱#,##0.00`; percentages show one decimal (e.g. `23.4%`) and are computed from integers. |
| FR-REP-16 | All aggregates are computed in SQL where possible, with date-bounded, indexed queries (NFR-04). |
| FR-REP-17 | Reports never include cart drafts or voided sales in revenue totals. |

## 5. User interactions

1. Manager opens **Reports**; default range **Today**.
2. Summary KPIs and all blocks load in parallel (skeletons per card).
3. Selects **Last 7 days**; blocks refresh, the range label reads "Dec 3 – Dec 9, 2026".
4. Hovers the payment donut → tooltip "GCash · ₱4,320.00 · 31.2%".
5. Clicks **Export CSV** on Top products → save dialog → file → toast with path.
6. Chooses **Custom** → two date inputs; an invalid range shows inline errors and does not query.

## 6. Inputs

| Field | Type | Required | Constraints |
|---|---|---|---|
| `range.preset` | enum | one of | `TODAY` / `YESTERDAY` / `LAST_7` / `THIS_MONTH` / `CUSTOM` |
| `range.from` | local date | for CUSTOM | ≤ `to` |
| `range.to` | local date | for CUSTOM | ≥ `from`; max span 366 days |
| `topLimit` | integer | no | 1–50, default 10 |
| `exportBlock` | enum | for export | `summary` / `payments` / `products` / `categories` / `timeseries` / `cashiers` |
| `filePath` | string | for export | from the native save dialog |

Presets resolve to local-day boundaries; `to` is exclusive at the next local midnight.

## 7. Outputs

```ts
type Range = { fromIso: string; toIso: string; label: string; bucket: 'hour' | 'day' }

SummaryReport {
  grossCentavos, netCentavos, transactions, averageCentavos, itemsSold,
  discountCentavos, taxCentavos, voidCount, voidValueCentavos
}
PaymentRow   { method, label, count, totalCentavos, shareBp }
ProductRow   { productId, name, quantity, revenueCentavos, shareBp }
CategoryRow  { categoryId, name, revenueCentavos, shareBp }
TimePoint    { bucketStartIso, label, totalCentavos, transactions }
CashierRow   { userId, name, count, grossCentavos, averageCentavos, itemsSold, voidCount }
InventorySnapshot { stockValueCentavos, unitsOnHand, lowStock, outOfStock }
```

Shares are integer basis points; the UI divides for display. CSV exports are UTF-8 with a BOM.

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-REP-01 | A custom range with `from > to` is rejected before any query. |
| VR-REP-02 | The maximum span is 366 days; longer ranges return `VALIDATION_ERROR`. |
| VR-REP-03 | All ranges convert to UTC using `[from 00:00 local, to+1 00:00 local)` semantics. |
| VR-REP-04 | Averages divide by zero safely (return 0). |
| VR-REP-05 | Shares sum to ≤ 10000 bp; rounding differences are absorbed by computing shares from totals, not by adjusting rows. |
| VR-REP-06 | Only `status='COMPLETED'` rows enter revenue aggregates; voided rows enter only void metrics. |
| VR-REP-07 | Export re-runs the same query as the displayed block; it never exports a cached, stale result from a different range. |
| VR-REP-08 | Cashier performance includes users with zero sales in the range only if they were active during it (proposed: include all active users, zeros allowed). |

## 9. Error handling

| Condition | Code | Behavior |
|---|---|---|
| Invalid range | `VALIDATION_ERROR` | Inline under the date inputs; no query |
| Range too large | `VALIDATION_ERROR` | "Choose a range of 366 days or less." |
| Query timeout/failure | `DB_ERROR` | Card-level error with Retry; other cards unaffected |
| Export failure | `IO_ERROR` | Toast "Could not save the CSV. Choose another location." |
| No permission | `FORBIDDEN` | Route guard sends the user back; IPC also rejects |
| Missing category on a product | — | Grouped as "Uncategorized" |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-REP-01 | Each preset resolves to the correct local-day boundaries, including month ends and DST-safe days. |
| AC-REP-02 | Summary metrics match a seeded fixture exactly, including discounts, tax and average. |
| AC-REP-03 | Voided sales are excluded from revenue and included in void count/value. |
| AC-REP-04 | Payment breakdown totals equal the gross for the range, per method and in aggregate. |
| AC-REP-05 | Top products ranks by quantity and shows correct revenue and share. |
| AC-REP-06 | Category revenue sums to the gross (modulo uncategorized) for the range. |
| AC-REP-07 | A single-day range returns 24 hourly points including zeros; a multi-day range returns one point per day. |
| AC-REP-08 | Cashier performance figures reconcile with Sales History filtered to that cashier and range. |
| AC-REP-09 | Inventory snapshot matches Inventory stock-value and low/out-of-stock counts. |
| AC-REP-10 | Each CSV export contains exactly the rows shown for the current range with a header row. |
| AC-REP-11 | Cashiers cannot open Reports (nav hidden and IPC returns `FORBIDDEN`). |
| AC-REP-12 | A 30-day report over 20,000 sales completes in ≤ 500 ms on the reference workstation. |
| AC-REP-13 | Empty ranges show zeros and empty states, never `NaN`, `null`, or a broken chart. |

## 11. Out of scope

Profit and margin reports (cost is optional and not historical), forecasting, tax filing/BIR forms,
custom report builder, saved report definitions, scheduling or emailing, multi-store comparison,
inventory movement reports beyond the snapshot (available in Inventory), export to PDF.

## 12. Resolved questions

- **OQ-31 (resolved, v1.1):** No period-over-period comparison in v1. Default proposal adopted for M7.
- **OQ-32 (resolved, v1.1):** The net revenue KPI is labeled **Sales excl. tax** (field `netCentavos = gross - tax`) to avoid implying returns/refunds. Default proposal adopted for M7.
- **OQ-33 (resolved, v1.1):** Cashier performance includes active users with zero sales in range and users who made sales in range (attributable history). Inactive users with no sales in range are excluded. Default proposal adopted for M7.

## 13. Test notes

- Integration with a deterministic fixture: 12 sales across 3 days, 4 methods, 2 cashiers, 3
  categories, 2 voids, one empty day → assert every metric.
- Day-boundary and DST tests via a fixed timezone in the test environment.
- Performance benchmark with 20k sales seeded; assert under 500 ms for a 30-day report.
- CSV snapshot tests for escaping and BOM.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification |
| 1.1 | 2026-03-15 | Resolved OQ-31/32/33. Marked implemented for M7 (report services, exports, dashboard/report IPC, UI). |
