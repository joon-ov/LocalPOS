# M4 — Sales core: verification report

**Date:** 2026-12-11 · **Status:** Complete · **Next:** M5 (payment recording + digital receipt)

Scope per `specs/implementation-plan.md §2 M4` and `specs/features/03-sales-pos-interface.md`
(now v1.1). Every signed-in role can sell from the locked three-column Sales screen. The cart is
priced by one shared module in the renderer, re-priced canonically in main, and persisted together
with item snapshots, stock movements, a receipt number and an audit row in a single transaction.
Payment is recorded manually; there is no hardware, printer, scanner or gateway path.

## Deliverables

| Deliverable | Where |
|---|---|
| Canonical pricing: line/subtotal, percent and fixed discounts, inclusive/exclusive tax, `roundHalfUp`, discount cap, quick cash, change | `src/shared/pricing.ts`, `src/shared/money.ts` |
| Sales rules: receipt number format, quantity caps/parsing/errors, reference normalization/validation | `src/shared/sales.ts` |
| Pure cart reducer: add/increment/decrement/typed quantity/remove/restore/reconcile/count | `src/shared/cart.ts` |
| Sale Zod contracts (lines, discount, expected totals, payment) and DTOs | `src/shared/schemas.ts`, `src/shared/types.ts` |
| `SaleService`: `sales.context` + transactional `sales.finalize` (reload, recompute, stale/stock/cap checks, sequence, snapshots, stock, ledger, audit) | `src/main/services/sale.service.ts` |
| Authenticated channels `sales.context` and `sales.finalize` | `src/main/ipc/sales.ts`, `src/main/ipc/index.ts`, `src/main/index.ts` |
| Preload bridge and renderer API methods | `src/preload/index.ts`, `src/renderer/lib/api.ts` |
| In-memory cart store with completed-sale snapshot (never persisted) | `src/renderer/stores/cart.store.ts` |
| Locked Sales screen: grid/search/categories, cart, payment below cart, receipt preview, success dialog | `src/renderer/screens/SalesScreen.tsx`, `src/renderer/screens/sales/*` |
| Discount modal with role cap and live total preview | `src/renderer/screens/sales/DiscountDialog.tsx` |
| 5 s undo toast with action button | `src/renderer/stores/toast.store.ts`, `src/renderer/components/ui/ToastViewport.tsx` |
| Unfinished-order guard for nav, logout and lock | `src/renderer/app/AppShell.tsx`, `src/renderer/app/App.tsx` |
| Real Sales route replacing the placeholder | `src/renderer/app/AppShell.tsx`, `src/renderer/screens/ModuleScreens.tsx` |

## Verification (all green)

| Command | Result |
|---|---|
| `npm run typecheck` | Pass (strict, main + renderer) |
| `npm run lint` | Pass, 0 errors / 0 warnings |
| `npm test` | **220 tests pass** (115 unit, 105 integration) across 16 files |
| `npm run build` | Pass — `out/main`, `out/preload`, `out/renderer` |
| `npm run test:e2e` | **11 Playwright tests pass** (4 auth, 2 inventory, 2 products, 2 sales, 1 smoke) |

Exit criteria check:

- **Totals match to the centavo in the cart, receipt preview and database** — the same
  `computeCartTotals` runs in the renderer for the live preview and in main before insert; the
  integration suite asserts the stored subtotal/discount/tax/total, the returned DTO and the
  receipt sequence. The e2e checks ₱324.80 / ₱459.20 and ₱75.20 change against the rendered values.
- **No path writes a sale without items** — `saleFinalizeInputSchema` requires at least one line,
  `SaleService.finalize` rejects an empty cart, and Complete Sale is disabled while empty.
- **No hardware or network path** — static scan for `serialport`, `usb`, `escpos`,
  `webContents.print`, `window.print`, `fetch`/`net`; payments are explicit manual choices.

## Acceptance criteria → proving tests

| AC | Proving test(s) | Layer | Status |
|---|---|---|---|
| AC-SALES-01/02 | `sales.spec.ts` “completes a cash sale…” `expectLockedColumns` (order, 392/360 px widths, payment under cart); DRAFT → PAID | E | Pass |
| AC-SALES-03 | `cart.test.ts` duplicate-line test; `sales.spec.ts` two clicks → quantity 2 | U/E | Pass |
| AC-SALES-04 | `cart.test.ts` caps/remove/restore; `sales.spec.ts` stepper and remove → Undo | U/E | Pass |
| AC-SALES-05 | `sales.spec.ts` typed 2 → 3 → 2 with ₱459.20 / ₱324.80; `cart.test.ts` typed commit | U/E | Pass |
| AC-SALES-06 | `sales.spec.ts` disabled Complete on empty cart and empty state after New Sale | E | Pass |
| AC-SALES-07 | `pricing.test.ts` (22), `cart.test.ts`, `sales.test.ts` percent/fixed/fixed-above-subtotal | U/I | Pass |
| AC-SALES-08 | `sales.test.ts` cap at/above/configured + Manager allowed; `sales.spec.ts` 15% blocked, 5% applied | I/E | Pass |
| AC-SALES-09 | `sales.test.ts` cash below total; `pricing.test.ts` change; `sales.spec.ts` ₱75.20 | U/I/E | Pass |
| AC-SALES-10 | `sales.test.ts` cash + GCASH/MAYA/CARD; `sales.spec.ts` PAID receipt | I/E | Pass |
| AC-SALES-11 | `sales.test.ts` atomic cash sale; 50-line sale with 50 movements | I | Pass |
| AC-SALES-12 | `sales.test.ts` untracked product writes no stock/movement | I | Pass |
| AC-SALES-13 | `sales.test.ts` insufficient and out-of-stock rejections with zero writes | I | Pass |
| AC-SALES-14 | `sales.test.ts` stale price/archive/unknown/mismatched totals | I | Pass |
| AC-SALES-15 | `sales.spec.ts` `dblclick()` → one receipt and post-close sales count = 1 | E | Pass |
| AC-SALES-16 | `sales.spec.ts` success dialog, cart cleared, PAID receipt retained | E | Pass |
| AC-SALES-17 | `sales.test.ts` rejection paths write nothing; `sales.spec.ts` over-cap keeps the order | I/E | Pass |
| AC-SALES-18 | `sales.spec.ts` F2, F4, Enter-in-search, Esc | E | Pass |
| AC-SALES-19 | `sales.spec.ts` “Unfinished order” dialog + Stay on Sales; `AppShell` guard | E | Pass |
| AC-SALES-20 | `sales.test.ts` (unit) empty-items schema; `sales.spec.ts` disabled button | U/E | Pass |
| AC-SALES-21 | `sales.spec.ts` at 1180×720 content size and 1920-wide, no page overflow | E | Pass |
| AC-SALES-22 | Static scan (no device/print/network APIs); manual payment only | M | Pass |

## Decisions and contract extensions recorded during M4

- **`sales.context` is a new authenticated channel.** One bootstrap call returns the store receipt
  profile, the tax configuration and the caller's effective discount cap (`null` for Manager/Admin).
  It avoids a settings channel and keeps tax/inclusive state consistent with what finalize uses.
- **The renderer sends identifiers and expectations only.** Finalize re-reads every product inside
  the transaction, recomputes totals with the shared pricing module and compares them with the
  client's `expected` token. Any difference returns `CART_STALE`, so client prices are never trusted.
- **One `BEGIN IMMEDIATE` transaction per sale.** Receipt sequence, sale, item snapshots, stock
  decrements, `SALE` movements and `SALE_CREATED` audit either all commit or all roll back. Failed
  attempts do not consume a receipt number.
- **The cashier cap is an effective percentage of the subtotal**, checked after the expected totals
  match; an over-cap discount is refused with `DISCOUNT_LIMIT` rather than clamped. Managers and
  Admins have no cap (still limited to 0–100%).
- **Quick cash is inclusive round-up.** `Exact` is the total; `+₱100`, `+₱500` and `+₱1,000` round up
  to the next hundred/500/1000, so an exact multiple offers the total itself, never less.
- **Untracked lines cap at 999** and the cart at 200 distinct lines; tracked lines are capped by
  current stock in both the reducer and the service.
- **The cart lives in renderer memory only.** Navigating away, logging out or locking with items
  opens “You have an unfinished order. Leaving will clear it.”; confirming clears the cart, and the
  session-end path in `App.tsx` clears it too.
- **OQ-15 resolved:** after New Sale the last PAID receipt stays visible until the next item is
  added, so change remains readable; the first add returns the preview to DRAFT.
- **Success dialog is New Sale + Close.** “View Receipt” moved to M6, when sale history/retrieval
  exists; the immutable receipt is already visible in the right column.
- **The receipt logo slot uses branded initials** until `store.logoPath` is managed in Settings
  (M8). The rest of the header comes from settings now.
  *Superseded 2026-12-23:* the shared `StoreLogo` renders the uploaded logo or the default `₱` POS
  mark (`03-sales-pos-interface` 1.2, `07-digital-receipt` 1.2, `11-system-settings` 1.2).
- **The Sales screen keeps an accessible `<h1>` without touching the locked layout.** The heading is
  visually hidden (`sr-only`) inside the grid, consistent with the top-bar screen title and existing
  screen-level `h1` conventions.

## Intentionally deferred (not defects)

| Item | Milestone |
|---|---|
| Receipt retrieval by id, PDF/PNG export, “View Receipt” action | M5 / M6 |
| Sales history list, cashier scoping, filters, void and stock restoration | M6 |
| Store logo import/rendering from settings | M8 (Settings) |
| Process-kill simulation, 100k-sale dataset and report performance fixtures | M9 (hardening) |
| Barcode scanning, printing, cash drawer, card terminal, payment gateway | Never (constitution) |

## Manual spot checks

- Add two lattes and a cake: cart, totals and receipt preview all show ₱324.80; typing the latte
  quantity to 3 moves every number to ₱459.20 and back.
- Remove a line: it disappears immediately and the toast Undo restores it at the same quantity.
- Open discount as a cashier: 15% is blocked with the cap message; 5% previews ₱106.40 and completes.
- Try Complete Sale with an empty cart: the button is disabled and the success path is unreachable.
- Double-click Complete Sale: one success dialog, one `INV-YYYYMMDD-0001` number, one row in `sales`.
- Change a product price in another process after adding it, then complete: `CART_STALE` banner with
  **Refresh cart**; no sale, stock or movement rows are written.
- Sell an untracked product five times: stock stays 0 and the ledger has no `SALE` row for it.
- Leave Sales with items via the rail or Log out: the unfinished-order dialog appears; Stay keeps
  the cart, Leave clears it.
- Resize to 1180×720: three columns remain side by side, payment below the cart, no horizontal scroll.
- No network, device, printer or payment-terminal API is referenced anywhere in `src/`.

## Spec changes shipped with M4

- `specs/features/03-sales-pos-interface.md` → **v1.1 approved**: `sales.context` contract, full
  finalize result, New Sale + Close (View Receipt deferred), OQ-15 resolved, logo deferral note.
- `specs/architecture.md §4.2`: added `sales.context` and corrected the `sales.finalize` output row.
- `specs/review/traceability.md`: all 22 AC-SALES rows expanded with proving tests; M4 roll-up 22/22.
