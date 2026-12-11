# M3 — Inventory management: verification report

**Date:** 2026-12-11 · **Status:** Complete · **Next:** M4 (sales core)

Scope per `specs/implementation-plan.md §2 M3` and `specs/features/05-inventory-management.md`
(now v1.1). Managers and Admins can inspect stock, filter low/out items, adjust quantities with a
mandatory reason, audit the movement ledger and — for Admins — reconcile every cached balance
against its movement sum. Cashiers cannot reach the module.

## Deliverables

| Deliverable | Where |
|---|---|
| Adjustment type enum, reason/quantity rules, day-key filtering, stock-value and preview helpers | `src/shared/inventory.ts`, `src/shared/constants.ts` |
| Inventory Zod contracts, including the optional `expectedStock` optimistic token | `src/shared/schemas.ts` |
| `StockRow`, `InventorySummary`, `Movement`, `AdjustStockResult`, `InventoryReconcileResult` DTOs and `PosApi` methods | `src/shared/types.ts`, `src/preload/index.ts`, `src/renderer/lib/api.ts` |
| Inventory service: filtered stock levels + global summary, paged movement history, transactional adjust with `STOCK_ADJUSTED` audit, read-only reconcile | `src/main/services/inventory.service.ts` |
| Channels `inventory.list`, `inventory.movements`, `inventory.adjust` (Manager+) and `inventory.reconcile` (Admin) behind role + Zod guards | `src/main/ipc/inventory.ts`, `src/main/ipc/index.ts` |
| Inventory screen: summary strip, Stock levels / Movement history tabs, search + category + low/out filters, value/last-movement columns, paging | `src/renderer/screens/InventoryScreen.tsx` |
| Adjust stock modal: add/remove/set counted quantity, live current → new preview with delta, inline validation, stale-balance retry | `src/renderer/screens/inventory/AdjustStockModal.tsx` |
| Admin reconcile dialog: read-only report with exact success copy, mounted per open so each run is fresh | `src/renderer/screens/inventory/ReconcileDialog.tsx` |
| Real Inventory route replacing the M3 placeholder | `src/renderer/app/AppShell.tsx`, `src/renderer/screens/ModuleScreens.tsx` |
| Uncategorized-id fix: fixed seeded id accepted where category ids are validated | `src/shared/schemas.ts` |

## Verification (all green)

| Command | Result |
|---|---|
| `npm run typecheck` | Pass (strict, main + renderer) |
| `npm run lint` | Pass, 0 errors / 0 warnings |
| `npm test` | **141 tests pass** (70 unit, 71 integration) across 12 files |
| `npm run build` | Pass — `out/main`, `out/preload`, `out/renderer` |
| `npm run test:e2e` | **9 Playwright tests pass** (4 auth, 2 inventory, 2 products, 1 smoke) |

Exit criteria check:

- **`stock_qty == Σ deltas` for every product** — integration runs 100 mixed adjustments plus a
  correction sequence, then asserts the ledger sum, the cached balance and a zero-mismatch
  reconcile; the DB CHECK `stock_after = stock_before + quantity_delta` and the append-only
  triggers are exercised by the migration tests.
- **Managers adjust; Admins reconcile; Cashiers are excluded** — channel tests assert
  `FORBIDDEN` for every Cashier call and for a Manager on `inventory.reconcile`; the E2E deep-link
  falls back to `/sales`.

## Acceptance criteria → proving tests

| AC | Proving test(s) | Layer | Status |
|---|---|---|---|
| AC-INV-01 | `inventory.test.ts` “lists active tracked products with value and last movement, sorted by name”; `inventory.spec.ts` stock-levels block | I, E | Pass |
| AC-INV-02 | `inventory.test.ts` “filters by search, category, low and out…”; `inventory.test.ts` “removes stock, reaching LOW and OUT…” | I | Pass |
| AC-INV-03 | `inventory.test.ts` “adds stock with one movement, the new balance and an audit row”; `inventory.spec.ts` add 6 → 30 | I, E | Pass |
| AC-INV-04 | `inventory.test.ts` “refuses a removal larger than the stock on hand and writes nothing”; `inventory.test.ts` unit “refuses an OUT larger…” | U, I | Pass |
| AC-INV-05 | `inventory.test.ts` “sets an absolute count and records the exact difference, including zero”; unit “allows a zero-delta correction”; `inventory.spec.ts` correction 3 → 10 | U, I, E | Pass |
| AC-INV-06 | `inventory.test.ts` “validates the reason in the service as well as the schema” + IPC schema test; unit “rejects a short reason…” | U, I | Pass |
| AC-INV-07 | `inventory.test.ts` “keeps stock_qty equal to the ledger sum after 100 mixed operations”; `migrations.test.ts` immutability/CHECK tests | I | Pass |
| AC-INV-08 | `migrations.test.ts` “refuses to edit or delete the inventory ledger…” + DB CHECK for SALE/VOID_RETURN signs; no IPC creates SALE movements (`inventory.adjust` accepts only the three manual types) | I, M | Pass |
| AC-INV-09 | `inventory.test.ts` “detects a deliberately corrupted balance and reports every mismatch”; “lets an Admin reconcile…”; `inventory.spec.ts` success copy | I, E | Pass |
| AC-INV-10 | Unit “multiplies quantity by cost in integer centavos”; `inventory.test.ts` stock value assertions; `inventory.spec.ts` `₱270.00` / `₱1,350.00` | U, I, E | Pass |
| AC-INV-11 | `inventory.test.ts` “blocks cashiers from every inventory channel” + Manager reconcile denial; `inventory.spec.ts` nav + deep link | I, E | Pass |
| AC-INV-12 | `inventory.test.ts` “adds stock with one movement, the new balance and an audit row” asserts `STOCK_ADJUSTED` details | I | Pass |
| AC-INV-13 | `inventory.test.ts` summary assertions (low/out counts) after adjustments; shared `computeStockState` used by both inventory and product DTOs | U, I | Pass |

## Decisions and contract extensions recorded during M3

- **`expectedStock` is an optional optimistic token on `inventory.adjust`.** The spec requires a
  `CONFLICT` when stock changed between opening the modal and saving; the renderer sends the balance
  it displayed. Omitted means “no check”. A mismatch returns
  “Stock changed while you were editing. Review the new quantity.” and writes nothing.
- **The adjustment row and the balance update share one transaction.** Stock is re-read and the
  guards re-checked inside it; the movement, `products.stock_qty` and the `STOCK_ADJUSTED` audit row
  either all commit or none do.
- **The summary strip is global, not filter-scoped.** Total stock value, low count and out count
  always describe all active tracked products so filtering the table cannot make the business look
  healthier than it is.
- **Archived tracked products can be adjusted** (OQ-20 resolved: yes) so leftover stock can be
  zeroed before an Admin deletes an unreferenced product. They remain out of the stock-levels table
  and the summary.
- **Untracked products are excluded from levels, summary and reconciliation.** `inventory.adjust`
  rejects them with `CONFLICT` (“This product does not track inventory.”) instead of silently
  creating a meaningless ledger.
- **`CORRECTION` is the only type that may record a zero delta**, so a recount that confirms the
  balance still leaves an audit trail. IN/OUT require at least 1.
- **Date filters are local-day boundaries stored as UTC instants.** `from` is local midnight of that
  day; `to` is local midnight of the following day, exclusive, so a same-day `from`/`to` includes
  the whole day.
- **Reconcile is read-only and covers every tracked product, active or archived.** No repair
  button (OQ-21 resolved: no in v1); a mismatch is an incident.
- **Decimal quantities stay out** (OQ-22 resolved: no), consistent with A-02.
- **The seeded Uncategorized id is not an RFC 4122 UUID.** Zod 4's `.uuid()` rejected it on
  product create in the form path; `categoryIdSchema` accepts the fixed id or a real UUID and is
  used for category updates, category activation, product create/update, product list filtering and
  inventory filtering.

## Intentionally deferred (not defects)

| Item | Milestone |
|---|---|
| `SALE` / `VOID_RETURN` movement generation and visibility with real sales | M4 / M6 |
| Dashboard low-stock widgets (shared definition already exists) | M7 |
| Low-stock badge on the Sales product grid | M4 |
| Multi-location stock, purchase orders, stocktake approval | Out of scope (feature 05 §11) |

## Manual spot checks

- Add 24 to a product with 6 on hand; the preview shows 6 → 30 and the toast reads
  “Stock updated: Iced Latte 6 → 30”. The summary value rises by 24 × cost.
- Remove 27 from 30; the badge becomes Low stock. Try to remove 4 when 3 remain; the field shows
  “Only 3 on hand. Enter 3 or fewer.” and nothing is written.
- Correct 3 to a counted 10; history shows one Correction row with delta `+7`.
- Open Adjust twice on the same row (two windows/rapid actions), change stock elsewhere, and save
  the stale form; it is refused with the concurrent-change message and the new quantity is shown
  after refresh.
- Filter Low stock only, then check the summary strip: the counts do not change with the filter.
- As an Admin, Reconcile shows “All stock balances match the ledger.”; corrupting `stock_qty` in a
  scratch database produces the mismatch table with the difference.
- As a Manager, Reconcile is absent; as a Cashier, the rail has no Inventory item and `#/inventory`
  redirects to Sales.
- No network, device, printer or payment-terminal API is referenced anywhere in `src/`.
