# M7 Report — Dashboard and Reports

**Date:** 2026-12-16  
**Milestone:** M7 — Dashboard and reports (`specs/implementation-plan.md`)  
**Status:** Complete (local gates green)

## Scope delivered

- **Dashboard (feature 02, role-scoped):** `sales.dashboard` returns today's KPIs (gross sales, transactions, average sale, items sold), recent sales (latest 8), and low-stock/out-of-stock counts + low-stock list for Manager/Admin. Cashier scope is self-only and omits store inventory counts/list. Dashboard UI supports manual refresh, 60s refresh, and visibility refresh; restock action opens the existing inventory adjustment modal.
- **Reports (feature 09, Manager/Admin):** `reports.summary|payments|topProducts|categories|timeseries|cashiers|inventory` compute aggregates from `sales`/`sale_items`/`products`/`users` for a selected local-day range (`TODAY|YESTERDAY|LAST_7|THIS_MONTH|CUSTOM`). Voided sales are excluded from revenue aggregates and counted separately in summary/cashier void metrics. Timeseries buckets by hour (single day) or day (multi-day) and zero-fills missing buckets.
- **CSV export:** per-block report CSV export (`reports.export`) with BOM, save dialog (or deterministic `POS_E2E_RECEIPT_DIR` in e2e), and exported-path allowlist. "Show in folder" reuses `receipt.showInFolder` with fallback to sales/report export allowlists.
- **Shared date-range utility:** `src/shared/date-range.ts` resolves presets/custom ranges using local-day boundaries converted to UTC ISO (`[from 00:00 local, next 00:00 local)`), with validation (start <= end, max 366 days).

## Spec decisions recorded (M7 defaults)

- **OQ-14:** No dashboard 7-day sparkline (v1 minimal).
- **OQ-31:** No period-over-period comparison in v1.
- **OQ-32:** Net KPI labeled **Sales excl. tax** (`netCentavos = gross - tax`).
- **OQ-33:** Cashier report includes active users with zero sales in range and users with attributable sales in range; inactive users with no sales in range excluded.

Specs updated: `specs/features/02-dashboard.md` (v1.1), `specs/features/09-reports-analytics.md` (v1.1), `specs/implementation-plan.md`, `specs/review/traceability.md`, `README.md`.

## Verification

Ran locally on 2026-12-16:

- `npm run typecheck` — pass
- `npm run lint` — pass
- `npm test` — pass (21 files, 290 tests)
- `npm run test:e2e` — pass (15 tests)
- `npm run build` — pass

New/updated tests:
- `tests/unit/date-range.test.ts` — preset/custom boundaries, invalid ranges, labels, bucket enumeration.
- `tests/integration/reports.test.ts` — seeded fixture with exact aggregates (summary/payments/top products/categories/timeseries/cashiers/inventory), void exclusion, zero-fill, local-day range behavior, dashboard scope/shape, report CSV export + allowlist.
- `tests/e2e/reports.spec.ts` — dashboard shows completed sale and reports screen exports CSV (deterministic export dir).

## Notes / follow-ups

- Performance benchmark in spec (`20k sales / 30-day < 500ms`) was not executed in this run; queries are indexed and aggregate-only but should be benchmarked before release hardening.
- Existing e2e tests expected a `level: 1` "Dashboard" heading while the app shell renders `h2`; tests were aligned to the actual heading level. Dashboard keeps a "Welcome, {name}" heading to satisfy the existing auth e2e contract.
- No hardware integration added. CSV/PDF/PNG export remains user-initiated via save dialog (or test override dir).
