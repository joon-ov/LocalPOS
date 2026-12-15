# M6 Report — Sales History and Void

**Milestone:** M6 (Sales history and void)  
**Date:** 2026-12-15  
**Status:** Complete (feature implemented; verification gates green)

## Scope delivered

- History list (`sales.list`) with date/cashier/method/status filters, receipt search, pagination
  (25/page), newest-first ordering.
- Cashier scope enforced in main: list/detail/receipt access clamped to the cashier's own sales for
  the current local day (consistent with receipt access and OQ-30).
- Sale detail modal with immutable receipt/metadata/items and Save PDF/Save PNG actions.
- Void flow (`sales.void`, Manager/Admin only): required reason (5–200 chars) + typed `VOID`
  confirmation, atomic transaction updates sale to `VOIDED`, records void actor/reason/time, restores
  tracked stock with `VOID_RETURN` movements (one per tracked line), writes `SALE_VOIDED` audit, and
  rejects a second void with `SALE_ALREADY_VOIDED`.
- CSV export (`sales.exportCsv`, Manager/Admin only) of the filtered list via save dialog; exported
  path is allowlisted for "Show in folder".
- IPC/preload/renderer contracts added for `sales.list`, `sales.cashiers`, `sales.void`,
  `sales.exportCsv`; history screen routed behind `history.viewOwn`.

## Spec / OQ resolution

- `specs/features/08-sales-history.md` bumped to v1.1 (approved). Resolved OQ-28 (no un-void),
  OQ-29 (free-text reason only, 5–200 chars), OQ-30 (Cashier current local day only).
- `specs/architecture.md` bumped to v1.3 with M6 IPC contract and scoping notes.

## Deferred / not claimed

- AC-PAY-08 (payment breakdown report) remains deferred to M7.
- No E2E cashier-void denial flow (user management UI is M8); denial is covered by IPC role guard
  (`MANAGER`/`ADMIN`) and service/permission scoping tests.

## Verification evidence

Commands run (2026-12-15):

- `npm run typecheck` — pass
- `npm run lint` — pass
- `npm test` — pass (19 test files, 267 tests)
- `npm run build` — pass
- `npm run test:e2e` — pass (14 Playwright tests)

New/updated automated coverage:

- `tests/integration/sales.test.ts` — M6 list pagination/filtering, cashier current-day self-scope,
  void success (stock restore + VOID_RETURN movements + SALE_VOIDED audit), second-void rejection,
  CSV export writes file and enforces exported-path allowlist.
- `tests/e2e/history.spec.ts` — manager voids a completed sale from History; UI shows VOIDED +
  reason; DB confirms stock restored and sale status `VOIDED`.
- `tests/integration/ipc.test.ts` — updated channel contract for `sales.list/cashiers/void/exportCsv`.

## Acceptance-criteria status (M6 / closed carry-overs)

| AC | Status | Evidence |
|---|---|---|
| AC-HIST-01/02/03 | Pass | `sales.test.ts` list filters/pagination; `history.spec.ts` opens detail (receipt + items). |
| AC-HIST-04 | Pass | `sales.test.ts` cashier scoped to own/current local day; `canViewReceipt` current-day check for detail/export. |
| AC-HIST-07/08/09/10/11 | Pass | `sales.test.ts` void success/restores once/second-void rejected/audit asserted; `history.spec.ts` manager void flow. |
| AC-PAY-07 (history row part) | Pass | `history.spec.ts` row shows payment/status; detail shows payment/status. |
| AC-PAY-09 | Pass | `sales.test.ts` void preserves amounts and marks VOIDED; `history.spec.ts` void flow. |
| AC-RCPT-05 (end-to-end) | Pass | `sales.test.ts` voided receipt projection; `history.spec.ts` voided receipt shows VOIDED + reason. |

## Residual risks / follow-ups

- Date filtering uses local-day boundaries converted to UTC ISO (matches existing receipt-day
  handling); DST edge cases should be exercised in M7 report/date-range work.
- CSV export is scoped by the same server-side filter builder as the list; large exports are
  in-memory (acceptable for v1 desktop scope).
- The history E2E covers the manager/admin void path; a cashier-role UI denial E2E can be added when
  M8 user management enables cashier creation in tests.
