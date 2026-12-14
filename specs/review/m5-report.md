# M5 — Payment recording and digital receipt: verification report

**Date:** 2026-12-14 · **Status:** Complete (deferred criteria noted) · **Next:** M6 (sales history + void)

Scope per `specs/implementation-plan.md §2 M5`, `specs/features/06-payment-management.md` and
`specs/features/07-digital-receipt.md` (both now v1.1). Every payment method is recorded manually,
and the immutable receipt can be saved as a real PDF or PNG file. No printer, scanner, cash drawer,
card terminal or payment gateway is referenced anywhere; the OS print dialog is never shown.

## Deliverables

| Deliverable | Where |
|---|---|
| Receipt DTO, draft builder, status mapping, filename, tax/discount labels, visibility matrix | `src/shared/receipt.ts` |
| Receipt and export Zod contracts (strict; no renderer-supplied path) | `src/shared/schemas.ts`, `src/shared/types.ts` |
| Exact cash copy, reference normalization/validation, shortfall message | `src/shared/sales.ts`, `src/shared/schemas.ts` |
| `SaleService.get` / `receipt`: sale + line snapshots + receipt projection, void attribution, Cashier own/current-day scope | `src/main/services/sale.service.ts` |
| `ReceiptExportService`: permission-first export, extension normalization, exported-path allowlist for "Show in folder" | `src/main/services/receipt.service.ts` |
| `ChromiumReceiptRenderer`: hidden window, PDF via `printToPDF`, PNG via 2× `capturePage` | `src/main/services/receipt.renderer.ts` |
| Channels `sales.get`, `receipt.export`, `receipt.showInFolder`; save dialog + shell wiring; `POS_E2E_RECEIPT_DIR` | `src/main/ipc/sales.ts`, `src/main/ipc/context.ts`, `src/main/index.ts` |
| Preload bridge and renderer API methods | `src/preload/index.ts`, `src/renderer/lib/api.ts` |
| Shared `ReceiptDocument` for draft, final and export; status inside the document | `src/renderer/components/receipt/ReceiptDocument.tsx` |
| Post-sale **Save PDF** / **Save PNG** actions, export toasts and PDF→PNG fallback | `src/renderer/screens/sales/ReceiptPreview.tsx`, `src/renderer/screens/SalesScreen.tsx` |
| Second Vite entry and hidden export renderer | `src/renderer/export.html`, `src/renderer/export/main.tsx`, `electron.vite.config.ts` |
| Compliance scan (device/print/network prohibition) | `tests/unit/compliance.test.ts` |

## Verification (all green)

| Command | Result |
|---|---|
| `npm run typecheck` | Pass (strict, main + renderer) |
| `npm run lint` | Pass, 0 errors / 0 warnings |
| `npm test` | **261 tests pass** (151 unit, 110 integration) across 19 files |
| `npm run build` | Pass — `out/main`, `out/preload`, `out/renderer` (including `export.html`) |
| `npx playwright test` | **13 Playwright tests pass** (4 auth, 2 inventory, 2 products, 2 receipt, 2 sales, 1 smoke) |

Exit criteria check:

- **Each method produces a correct receipt with method, status and reference when applicable** —
  `receipt.test.ts` builds and projects all four methods; `receipt.spec.ts` completes one sale per
  method in the production build and asserts the method label, reference and `PAID`.
- **Digital exports only** — real files verified on disk: `%PDF-` header, one page,
  285.12 × 351.12 pt MediaBox; PNG signature with a 760 px IHDR width and 936 px height. The save
  path is written through the native dialog (or the test-only directory override); no print dialog
  exists (`compliance.test.ts`).
- **No hardware/gateway path** — static scans assert no device, printer or network APIs; payment is
  an explicit manual choice.

## Acceptance criteria → proving tests

| AC | Proving test(s) | Layer | Status |
|---|---|---|---|
| AC-PAY-01 | `sales.test.ts` cash + GCASH/MAYA/CARD; `receipt.spec.ts` one sale per method | I/E | Pass |
| AC-PAY-02 | Unit shortfall/missing/too-large copy; integration “rejects cash below the total without writing anything”; disabled Complete button | U/I/E | Pass |
| AC-PAY-03 | Integration change assertions; unit receipt tender/change; `cash-change` ₱88.00 | U/I/E | Pass |
| AC-PAY-04 | Integration non-cash nulls; unit receipt omits cash fields | U/I | Pass |
| AC-PAY-05 | Unit 40 accepted / 41 rejected; schema invalid-character rejection | U/I | Pass |
| AC-PAY-06 | Integration “stores no reference when it is omitted or blank”; unit draft omission | U/I | Pass |
| AC-PAY-07 | `sales.test.ts` detail + void projection; `receipt.spec.ts` labels. **History row deferred to M6.** | I/E | Partial |
| AC-PAY-08 | **Deferred to M7** (`reports.payments`). | — | Deferred |
| AC-PAY-09 | Snapshot + projection proven; **void action deferred to M6**. | I | Partial |
| AC-PAY-10 | `compliance.test.ts` device/network/package scans | U/M | Pass |
| AC-PAY-11 | Unit schema rejection; integration finalize rejection before writes | U/I | Pass |
| AC-RCPT-01 | Unit draft builder suite; `sales.spec.ts` DRAFT preview following the cart | U/E | Pass |
| AC-RCPT-02 | Integration receipt equals the stored projection; E2E number/total | I/E | Pass |
| AC-RCPT-03 | Unit cash/non-cash payment cases; E2E references | U/E | Pass |
| AC-RCPT-04 | Integration “renders only immutable snapshots after the product is renamed and repriced” | I | Pass |
| AC-RCPT-05 | Void projection proven in `sales.test.ts`; **end-to-end check deferred to M6**. | I | Partial |
| AC-RCPT-06 | `receipt.spec.ts` 20-line scroll with pinned totals | E | Pass |
| AC-RCPT-07 | Real PDF/PNG with default names; integration exact DTO + extension normalization | I/E | Pass |
| AC-RCPT-08 | `compliance.test.ts` print-dialog/device scans; only `printToPDF` in the renderer | U/M | Pass |
| AC-RCPT-09 | Unit visibility matrix; integration Cashier other/previous-day; permission before dialog | U/I | Pass |
| AC-RCPT-10 | Draft store projection + conditional rows; E2E header | U/E | Pass |
| AC-RCPT-11 | `expectLockedColumns` 360 px receipt column; 320 px content width | E | Pass |
| AC-RCPT-12 | `compliance.test.ts` network scan; receipt data read in-process | U/M | Pass |

Roll-up: **19 Pass, 4 Partial/Deferred (M6/M7), 0 Failing.** No partial criterion is claimed as
complete.

## Decisions and contract extensions recorded during M5

- **OQ-23/OQ-24 resolved:** there is no separate card last-4 field; one free-text reference is
  stored for every non-cash method and it is optional (GCash, Maya, Card).
- **OQ-25/OQ-26/OQ-27 resolved:** Cashiers may view and export their own current-day receipts;
  Manager/Admin any. No customer name or sale note. Cashier full name only, never the username.
- **`sales.get` returns the full `SaleDetail`** (sale row, line snapshots, `ReceiptDTO`), joins
  `users` for the voider's full name, and maps `COMPLETED → PAID`, `VOIDED → VOIDED`; a draft is
  `DRAFT` with receipt number `Pending`.
- **Permission is re-checked in main for every read/export.** Cashier scope is “own sale and the same
  local day”; a previous-day sale returns `FORBIDDEN` even for its cashier. Export permission follows
  view permission and is evaluated before the save dialog opens.
- **Export input is strict.** `receipt.export` accepts only `saleId` and `format`; a renderer-supplied
  path (or any extra key) is rejected. `receipt.showInFolder` accepts only a path this service wrote,
  so the renderer cannot reveal arbitrary files.
- **One `ReceiptDocument` for all three consumers.** Status renders inside the document; the panel
  header is title-only to avoid a duplicate badge. Draft, final and exported files therefore share
  one layout and one source of truth.
- **The success dialog stays New Sale + Close.** “View Receipt” needs history retrieval and moves to
  M6; the post-sale receipt in the right column is already final and exportable.
- **Hidden export window:** a second Vite entry (`export.html`) receives the DTO as base64url in the
  URL hash and signals `window.__receiptReady` after paint. PDF is a fixed 380 px-wide page via
  `printToPDF` (no printer); PNG is a 2× `capturePage` at 760 DIP with a re-measure after resize.
- **References are rejected above 40 characters, never truncated.** Removing `maxLength` lets the
  cashier see and correct an over-long paste instead of silently losing characters.
- **Test-only `POS_E2E_RECEIPT_DIR`** replaces the save dialog with a deterministic directory; it is
  read in main only and does not change production behavior.

## Intentionally deferred (not defects)

| Item | Milestone |
|---|---|
| Sales history list, filters, cashier scoping UI, sale detail | M6 |
| Void flow, stock restoration, void attribution UI, `VOIDED` receipt end-to-end | M6 |
| History-row payment method/status (AC-PAY-07 remainder) | M6 |
| “View Receipt” action in the success dialog | M6 |
| Payment breakdown report (AC-PAY-08) | M7 |
| Report exports, dashboard aggregation | M7 |
| Barcode scanning, printing, cash drawer, card terminal, payment gateway | Never (constitution) |

## Manual spot checks

- Complete one sale per method: Cash shows tendered/change; GCash/Maya/Card show the typed reference
  and no cash fields; every receipt shows `PAID` and the per-day sequence.
- Save PDF, then Save PNG: both files open correctly, default names match the receipt number, and the
  PNG is legible at 2× without clipping.
- Save a receipt, then click “Show in folder” in the toast: the folder opens at the exported file.
- Add 20 products: the receipt list scrolls while totals stay pinned at the bottom.
- As a Cashier, open a previous-day receipt (test fixture): the request is refused with the
  permission message.
- Resize to 1180×720: the three columns and the save actions remain usable with no horizontal scroll.
- No network, device, printer or payment-terminal API is referenced anywhere in `src/`
  (`compliance.test.ts`).

## Spec changes shipped with M5

- `specs/features/06-payment-management.md` → **v1.1 implemented**: OQ-23/24 resolved, exact
  validation copy recorded, AC-PAY-08/09 and the history-row part of AC-PAY-07 explicitly deferred.
- `specs/features/07-digital-receipt.md` → **v1.1 implemented**: OQ-25/26/27 resolved, strict export
  inputs, save-action naming, deferred voided-receipt verification, changelog.
- `specs/architecture.md` → **v1.2**: `receipt.showInFolder`, Cashier own/current-day scope,
  hidden-window/PDF/PNG details, `POS_E2E_RECEIPT_DIR`, M0–M5 status.
- `specs/ui-design.md` → **v1.1**: status inside the receipt document, Save PDF/Save PNG actions,
  post-sale panel behavior; locked three-column layout unchanged.
- `specs/implementation-plan.md`: M5 marked Complete with report reference.
- `specs/review/traceability.md`: 23 M5 AC rows expanded with proving tests; roll-up 19 Pass,
  4 Partial/Deferred.
