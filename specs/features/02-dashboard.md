# Feature 02 — Dashboard

**Module:** R-02 · **Version:** 1.1 · **Status:** Implemented (M7)
**Depends on:** sales, inventory, auth · **Related:** `ui-design.md §7.3`

---

## 1. Description

The landing screen for Manager/Admin (Cashiers land on Sales) that answers three questions in one
glance: *how is today going*, *what needs attention*, and *what just happened*. It aggregates
today's sales, surface low-stock products, and lists recent transactions with one-click access to
their receipts.

The dashboard performs no writes. It never edits, voids, or adjusts anything; every action links to
the owning screen.

## 2. Scope

**In:** today's KPIs (role-scoped), low-stock and out-of-stock counts and lists, recent sales,
manual refresh, last-updated timestamp, navigation shortcuts.

**Out:** goals/targets, comparisons to previous periods (available in Reports), forecasting,
employee attendance, custom widgets.

## 3. Actors and permissions

| Actor | Sees |
|---|---|
| Cashier | Own sales today only; no low-stock panel, no inventory/report links |
| Manager | Store-wide today's KPIs, low stock, recent sales (all cashiers) |
| Admin | Same as Manager, plus shortcut to Users/Settings |

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-DASH-01 | Show four KPI cards for **today**: Gross Sales, Transactions, Average Sale, Items Sold. |
| FR-DASH-02 | KPI definitions are identical to Reports: only `status = 'COMPLETED'` sales count; Gross Sales = Σ `total_centavos`; Transactions = count; Average = Gross ÷ Transactions (0 when none); Items Sold = Σ `item_count`. |
| FR-DASH-03 | "Today" means the workstation's local calendar day, `[00:00, 24:00)` local, converted to UTC for the query. |
| FR-DASH-04 | Cashier scope: KPIs and the recent list contain only sales where `cashier_id` is the session user. Managers/Admins see the whole store. |
| FR-DASH-05 | Show a **Low stock** card (count) and an **Out of stock** card (count) for tracked, active products, hidden from Cashiers. |
| FR-DASH-06 | Show the last **8** sales, newest first: receipt no, time, cashier, item count, total, method, status. Clicking a row opens that sale's receipt detail (permission-checked in history). |
| FR-DASH-07 | Show a low-stock list with name, on hand, threshold, and a **Restock** action that opens the Inventory adjustment for that product (Manager/Admin). |
| FR-DASH-08 | Provide a manual Refresh control and display "Updated h:mm:ss AM/PM". Refresh at most once per 60 s automatically while the screen is visible; stop when hidden. |
| FR-DASH-09 | Every card and list has loading (skeleton), empty, and error states; a failed section does not blank the whole screen. |
| FR-DASH-10 | Quick actions: New Sale (all), Add Product (Manager+), Adjust Stock (Manager+), View Reports (Manager+), Manage Users (Admin). |

## 5. User interactions

1. User lands on `/` after login (Manager/Admin).
2. Skeleton cards render; data loads in one `sales.dashboard` call.
3. KPIs show; recent sales and low-stock panel populate.
4. Clicking **New Sale** or the Sales nav opens `/sales`.
5. Clicking a recent sale opens the sale detail drawer over the dashboard; closing returns focus to
   the row.
6. Clicking **Restock** opens a modal for the adjustment flow without leaving the dashboard; on save,
   the low-stock data refreshes.

## 6. Inputs

None (read-only screen). Optional query parameters come from the session, not the user.

## 7. Outputs

`DashboardDTO`:

```ts
{
  scope: 'STORE' | 'SELF',
  day: string,                        // local YYYY-MM-DD
  kpis: {
    grossSalesCentavos: number,
    transactions: number,
    averageSaleCentavos: number,      // integer, rounded half-up
    itemsSold: number
  },
  counts: { lowStock: number, outOfStock: number },   // omitted for Cashier
  recent: Array<{
    id, receiptNo, createdAt, cashierName, itemCount,
    totalCentavos, paymentMethod, status
  }>,
  lowStock: Array<{ id, name, sku, stockQty, threshold }>   // max 8, omitted for Cashier
}
```

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-DASH-01 | The scope is derived from the session role; a Cashier cannot request store scope by altering input. |
| VR-DASH-02 | Average Sale is an integer; divide with half-up rounding, never a float in the DTO. |
| VR-DASH-03 | Low-stock and out-of-stock counts consider only `track_inventory = 1 AND is_active = 1`. |
| VR-DASH-04 | Recent sales include voided sales (clearly badged) so the day's activity is complete. |
| VR-DASH-05 | Refresh requests within 5 s of the previous one are coalesced (prevents spam). |

## 9. Error handling

| Condition | Behavior |
|---|---|
| Dashboard query fails | Inline error card with Retry; other sections already rendered stay visible |
| Database unavailable | Full-page error state with "Retry" and a log reference; no crash |
| Session expired | Redirect to `/login` with the standard message |
| Sale no longer visible (e.g. scoping changed) | Detail request returns `FORBIDDEN`/`NOT_FOUND`; toast and close drawer |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-DASH-01 | A Manager sees today's four KPIs matching a seeded dataset exactly (to the centavo). |
| AC-DASH-02 | A Cashier sees only their own sales and no low-stock or inventory UI. |
| AC-DASH-03 | Voided sales are excluded from all four KPIs but appear in the recent list with a VOIDED badge. |
| AC-DASH-04 | With no sales today, KPIs show ₱0.00, 0, ₱0.00, 0 and the list shows an empty state — no errors. |
| AC-DASH-05 | Low-stock count equals the number of active tracked products with `stock_qty <= threshold` and `stock_qty > 0`; out-of-stock counts `stock_qty = 0`. |
| AC-DASH-06 | Recent list shows at most 8 rows, newest first, and each opens the correct receipt. |
| AC-DASH-07 | Refreshing after a new sale updates the KPIs and list without a full app reload. |
| AC-DASH-08 | All timestamps display in local time. |
| AC-DASH-09 | Auto-refresh stops when the window is hidden and resumes when shown. |

## 11. Out of scope

Charts on the dashboard, period-over-period deltas, sales targets, top products, cashier rankings
(all live in Reports), notifications/alerts beyond low stock.

## 12. Resolved questions

- **OQ-14 (resolved, v1.1):** No 7-day sparkline on the dashboard. v1 stays minimal; Reports covers trends. Default proposal adopted for M7.

## 13. Test notes

- Integration with a fixed dataset: mixed methods, one voided sale, one sale from yesterday, low and
  out-of-stock products, untracked product; assert every field.
- Day-boundary test: a sale at 23:59:59 local counts today; one at 00:00:00 next day does not.
- E2E: complete a sale, return to dashboard, see KPIs and the new row.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.1 | 2026-03-15 | Resolved OQ-14 (no sparkline). Marked implemented for M7 (dashboard KPIs/recent/low-stock, role scoping, refresh). |
| 1.0 | 2026-12-09 | Initial specification |
