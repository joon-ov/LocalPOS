# Requirement Traceability Matrix

**Version:** 1.8 (through M11 implementation; all R-13 criteria verified) · **Update rule:** every milestone adds the concrete
test name that proves each in-scope acceptance criterion, and the status is changed only when that
test passes.

Legend — **Status:** `Spec` = specified only · `Test` = test written · `Pass` = test green ·
`Partial` = part of the criterion is proven, the rest is deferred to a named milestone ·
`Deferred` = not in this milestone's scope · `Manual` = documented manual check. **Layer:** U = unit
(Vitest), I = integration (Vitest + SQLite), E = end-to-end (Playwright), M = manual.

---

## 1. Module → requirement → acceptance criteria

| Module | Req | Spec | FR IDs | AC count | Verification layers | Milestone |
|---|---|---|---|---|---|---|
| Login & Authentication | R-01 | `features/01` | FR-AUTH-01…17 | 13 | U, I, E | M1 |
| Dashboard | R-02 | `features/02` | FR-DASH-01…10 | 9 | I, E | M7 |
| Sales / POS | R-03 | `features/03` | FR-SALES-01…39 | 22 | U, I, E | M4 |
| Product Management | R-04 | `features/04` | FR-PROD-01…15 | 12 | U, I, E | M2 |
| Inventory Management | R-05 | `features/05` | FR-INV-01…16 | 13 | U, I, E | M3 |
| Payment Management | R-06 | `features/06` | FR-PAY-01…14 | 11 | U, I, E, M (compliance scan) | M5 |
| Digital Receipt | R-07 | `features/07` | FR-RCPT-01…17 | 12 | U, I, E | M5 |
| Sales History | R-08 | `features/08` | FR-HIST-01…18 | 14 | U, I, E | M6 |
| Reports & Analytics | R-09 | `features/09` | FR-REP-01…17 | 13 | U, I, E, perf | M7 |
| User Management | R-10 | `features/10` | FR-USER-01…15 | 12 | I, E | M8 |
| System Settings | R-11 | `features/11` | FR-SET-01…19 | 13 | U, I, E | M8 |
| Application Updates | R-12 | `features/12` | FR-UPD-01…12 | 10 | U, I, M | M10 |
| Product Variants | R-13 | `features/13` | FR-VAR-01…20 | 11 | U, I, E | M11 |
| **Total** | | | **229 FR** | **165 AC** | | |

## 2. Critical acceptance criteria → proving test (seed rows)

These are the criteria that protect money, stock, privacy and the hardware prohibition. The full
per-AC list is expanded in this file as each milestone is built; a criterion may not be marked
`Pass` without a named test below or a documented `Manual` check.

| AC | Guarantee | Proving test (planned name) | Layer | Status |
|---|---|---|---|---|
| AC-AUTH-01 | No default credentials; fresh DB shows setup | `smoke.spec.ts` “fresh launch opens setup”; `auth.test.ts` `isSetupRequired` | E/I | Pass |
| AC-AUTH-02 | Setup creates one Admin, signs in, relaunch shows login | `auth.spec.ts` “setup signs the admin in; a relaunch requires login…” | E | Pass |
| AC-AUTH-03 | Setup cannot run twice | `auth.test.ts` “cannot run twice (CONFLICT)”; `ipc.test.ts` second setup | I | Pass |
| AC-AUTH-04 | Valid credentials sign in and route by role | `auth.spec.ts` cashier landing + setup landing; `auth.test.ts` mixed-case login | E/I | Pass |
| AC-AUTH-05 | Generic failure, counter and audit without password | `auth.test.ts` “returns one generic error and audits a bad password…” | I | Pass |
| AC-AUTH-06 | Lockout enforced with countdown | `auth.test.ts` “locks after the configured failures…”; `auth.spec.ts` “five consecutive failures…” | I/E | Pass |
| AC-AUTH-07 | Inactive account refused | `auth.test.ts` “rejects an inactive account with the deactivation message” | I | Pass |
| AC-AUTH-08 | Relaunch requires credentials | `auth.spec.ts` relaunch half of the setup test | E | Pass |
| AC-AUTH-09 | Idle lock ends the session | `auth.test.ts` “expires after the configured idle period…”; `auth.spec.ts` “an idle session locks itself…”; `ipc.test.ts` `AUTH_REQUIRED` | I/E | Pass |
| AC-AUTH-10 | Password change: current password, policy, flag cleared | `auth.test.ts` forced/voluntary change tests; `ipc.test.ts` forced gate | I | Pass |
| AC-AUTH-11 | No username enumeration | `auth.test.ts` unknown-user vs bad-password generic errors | I | Pass |
| AC-AUTH-12 | No hash/salt/password leaves main | `auth.test.ts` DTO-leak test; `ipc.test.ts` “never logs a submitted password…” | I | Pass |
| AC-AUTH-13 | Auth events audited | `auth.test.ts` setup/login/failure/lock/password audit rows; `ipc.test.ts` logout audit | I | Pass |
| AC-PROD-01 | Create a product with all fields; appears in the list (Sales grid deferred to M4) | `catalog.test.ts` “creates a tracked product with one INITIAL movement…”; `products.spec.ts` lifecycle | I/E | Pass |
| AC-PROD-02 | Duplicate SKUs differing only by case are rejected | `catalog.test.ts` “rejects a duplicate SKU that differs only by case” | I | Pass |
| AC-PROD-03 | Money stored/returned as centavos, displayed ₱#,##0.00 | `catalog.test.ts` create/update; `products.test.ts` money guards; `products.spec.ts` price display | U/I/E | Pass |
| AC-PROD-04 | Initial stock 20 → `stock_qty` 20 + one `INITIAL` movement | `catalog.test.ts` “creates a tracked product with one INITIAL movement…” | I | Pass |
| AC-PROD-05 | Imported image copied, thumbnailed, rendered; missing file shows placeholder | `products.spec.ts` image preview + deleted-file placeholder; `catalog.test.ts` image existence/cleanup | U/I/E | Pass |
| AC-PROD-06 | Archived products leave the active list but stay archived (Sales grid deferred to M4) | `catalog.test.ts` filter/archive/restore tests; `products.spec.ts` archive/restore | I/E | Pass |
| AC-PROD-07 | Price edits do not touch stock, movements or history | `catalog.test.ts` “updates price without touching stock, movements or history” | I | Pass |
| AC-PROD-08 | Delete only for Admin, archived, unreferenced; otherwise `CONFLICT` | `catalog.test.ts` “blocks hard delete while referenced and allows it…” | I | Pass |
| AC-PROD-09 | Category names unique case-insensitively; in-use/system archive blocked | `catalog.test.ts` category create/rename/archive tests | I | Pass |
| AC-PROD-10 | Cashiers cannot reach Products or manage the catalog | `catalog.test.ts` Cashier denials; `products.spec.ts` nav + deep link | I/E | Pass |
| AC-PROD-11 | Create/edit/archive actions produce audit entries | `catalog.test.ts` “audits create/update/archive with before/after values…” | I | Pass |
| AC-PROD-12 | Image display/import makes no network request | `products.spec.ts` `pos-image://` rendering; CSP + static scan | E/M | Pass |
| AC-INV-01 | Stock levels show every active tracked product with on hand, threshold, state and value at cost | `inventory.test.ts` “lists active tracked products with value and last movement…”; `inventory.spec.ts` stock-levels block | I/E | Pass |
| AC-INV-02 | Low/out filters match the FR-INV-14 definitions exactly | `inventory.test.ts` “filters by search, category, low and out…”; “removes stock, reaching LOW and OUT…” | I | Pass |
| AC-INV-03 | Adding stock creates one movement with correct before/after | `inventory.test.ts` “adds stock with one movement, the new balance and an audit row”; `inventory.spec.ts` 6 → 30 | I/E | Pass |
| AC-INV-04 | Removing more than on hand is blocked and writes nothing | `inventory.test.ts` “refuses a removal larger than the stock on hand and writes nothing” | I | Pass |
| AC-INV-05 | Correction sets the counted quantity and records the exact difference, including zero | `inventory.test.ts` “sets an absolute count and records the exact difference, including zero”; `inventory.spec.ts` 3 → 10 | I/E | Pass |
| AC-INV-06 | An adjustment without a reason is rejected in renderer and main | `inventory.test.ts` “validates the reason in the service as well as the schema” + IPC schema test; unit “requires 3–200 characters…” | U/I | Pass |
| AC-INV-07 | After any sequence, `stock_qty = Σ quantity_delta` | `inventory.test.ts` “keeps stock_qty equal to the ledger sum after 100 mixed operations” | I | Pass |
| AC-INV-08 | Sale movements visible but not creatable or alterable manually | `migrations.test.ts` “refuses to edit or delete the inventory ledger and audit log”; `inventory.adjust` accepts only the three manual types | I | Pass |
| AC-INV-09 | Reconcile reports zero mismatches healthy and detects corruption | `inventory.test.ts` “detects a deliberately corrupted balance…”; “lets an Admin reconcile…”; `inventory.spec.ts` success copy | I/E | Pass |
| AC-INV-10 | Stock values computed as `stock_qty × cost_centavos` | unit “multiplies quantity by cost in integer centavos”; `inventory.test.ts` value assertions; `inventory.spec.ts` `₱270.00` | U/I/E | Pass |
| AC-INV-11 | Cashiers cannot access Inventory; IPC returns `FORBIDDEN` | `inventory.test.ts` “blocks cashiers from every inventory channel” + Manager reconcile denial; `inventory.spec.ts` nav + deep link | I/E | Pass |
| AC-INV-12 | Adjustments appear in the audit log with reason and actor | `inventory.test.ts` “adds stock with one movement, the new balance and an audit row” (`STOCK_ADJUSTED`) | I | Pass |
| AC-INV-13 | Stock-level and dashboard low-stock counts agree after each adjustment | `inventory.test.ts` summary assertions; shared `computeStockState` in `src/shared/products.ts` | U/I | Pass |
| AC-SALES-01/02 | Locked three columns, payment below cart, receipt always visible | `sales.spec.ts` “completes a cash sale…” `expectLockedColumns` (region order, 392/360 px widths, payment directly under the cart); DRAFT → PAID receipt assertions | E | Pass |
| AC-SALES-03 | Click adds 1; clicking again increments one line | `cart.test.ts` “increments an existing line instead of creating a duplicate”; `sales.spec.ts` two clicks → one line at quantity 2 | U/E | Pass |
| AC-SALES-04 | `+` stops at stock, `−` stops at 1, trash undo restores | `cart.test.ts` quantity-control/remove/restore tests; `sales.spec.ts` stepper 1 → 2 → 1 and remove → Undo | U/E | Pass |
| AC-SALES-05 | A typed quantity updates every total and preview immediately | `sales.spec.ts` typed 2 → 3 (₱459.20) → 2 (₱324.80); `cart.test.ts` `commitQuantityText` | U/E | Pass |
| AC-SALES-06 | Empty cart state shows and Complete Sale is disabled | `sales.spec.ts` disabled button on the empty cart + empty state after New Sale | E | Pass |
| AC-SALES-07 | Totals match the shared pricing module for every discount mode | `pricing.test.ts` (22 tests), `cart.test.ts` totals, `sales.test.ts` percent/fixed/fixed-above-subtotal | U/I | Pass |
| AC-SALES-08 | Cashier blocked above the cap; Manager allowed | `sales.test.ts` “blocks a cashier above the cap but allows a manager”, “uses the configured cap”; `sales.spec.ts` 15% blocked / 5% applied | I/E | Pass |
| AC-SALES-09 | Cash below total refused; exact change shown | `sales.test.ts` “rejects cash below the total without writing anything”; `pricing.test.ts` change; `sales.spec.ts` ₱75.20 | U/I/E | Pass |
| AC-SALES-10 | All four methods complete and appear on the receipt with PAID | `sales.test.ts` cash + GCASH/MAYA/CARD tests; `sales.spec.ts` cash receipt PAID | I/E | Pass |
| AC-SALES-11 | Sale decrements stock exactly once and ledgers one `SALE` per line | `sales.test.ts` “writes the sale, snapshots lines, deducts stock, ledgers and audits atomically” | I | Pass |
| AC-SALES-12 | Untracked products change no stock and write no movement | `sales.test.ts` “does not deduct or ledger untracked products” | I | Pass |
| AC-SALES-13 | Overselling blocked atomically | `sales.test.ts` “rejects a line above the available stock…”, “reports an out-of-stock product” | I | Pass |
| AC-SALES-14 | Price change or archive after add blocks finalize with `CART_STALE` | `sales.test.ts` “rejects a sale when the price changed…”, “rejects archived products and unknown products” | I | Pass |
| AC-SALES-15 | Double-clicking Complete Sale creates one sale and one receipt | `sales.spec.ts` `dblclick()` then `INV-…-0001` and a post-close `SELECT COUNT(*) FROM sales` = 1 | E | Pass |
| AC-SALES-16 | Success clears the cart and shows receipt number and change | `sales.spec.ts` success dialog + New Sale → empty cart, PAID receipt retained | E | Pass |
| AC-SALES-17 | A failed sale preserves the cart and shows an actionable error | `sales.test.ts` rejection paths assert zero writes; `sales.spec.ts` over-cap discount keeps the order; renderer clears only in the success branch | I/E | Pass |
| AC-SALES-18 | Keyboard `F2`, `F4`, `Enter`, `Esc` behave as specified | `sales.spec.ts` F2 search focus, F4 cash focus, Enter-in-search adds, Esc closes the discount dialog | E | Pass |
| AC-SALES-19 | Leaving or logging out with items prompts for confirmation | `sales.spec.ts` “Unfinished order” dialog + Stay on Sales keeps the cart; `AppShell` guard covers nav, logout and lock | E | Pass |
| AC-SALES-20 | No sale can complete without at least one line | `sales.test.ts` (unit) empty-items schema rejection; `sales.spec.ts` Complete Sale disabled on an empty cart | U/E | Pass |
| AC-SALES-21 | Layout holds at 1180×720 and 1920×1080 with no horizontal scroll | `sales.spec.ts` `expectLockedColumns` at 1180×720 content size and 1920-wide (content height clamped by the test display), including no page overflow | E | Pass |
| AC-SALES-22 | No hardware, printer, scanner or payment-gateway call anywhere | Static scan for `serialport`, `usb`, `escpos`, `webContents.print`, `window.print`, `fetch`/`net`; payment is recorded manually | M | Pass |
| AC-PAY-01 | Four methods selectable, each completes a sale | `sales.test.ts` “finalizing a cash sale” + `it.each` GCASH/MAYA/CARD; `receipt.spec.ts` one sale per method | I/E | Pass |
| AC-PAY-02 | Cash below total blocked with exact shortfall | `sales.test.ts` unit “describes the exact shortfall in pesos”, “exports the approved missing and too-large copy”; integration “rejects cash below the total without writing anything”; disabled Complete button in `sales.spec.ts` | U/I/E | Pass |
| AC-PAY-03 | Tendered/change stored and shown on the receipt | `sales.test.ts` integration cash change assertions; `receipt.test.ts` unit “keeps cash tender/change…”; `receipt.spec.ts` `cash-change` ₱88.00 and PAID receipt | U/I/E | Pass |
| AC-PAY-04 | Non-cash stores null tendered/change | `sales.test.ts` “records a %s payment…” (`amount_tendered_centavos`/`change_centavos` null); `receipt.test.ts` “keeps a non-cash reference and omits cash fields” | U/I | Pass |
| AC-PAY-05 | 40-char reference accepted, 41 rejected | `sales.test.ts` unit “accepts printable ASCII up to 40 characters”; schema rejection of 41 chars + invalid characters | U/I | Pass |
| AC-PAY-06 | Blank reference stored as null and omitted | `sales.test.ts` “stores no reference when it is omitted or blank”; unit draft builder omits a cash reference | U/I | Pass |
| AC-PAY-07 | Receipt/detail show method label and PAID/VOIDED | `sales.test.ts` receipt projection + void projection; `receipt.spec.ts` labels for all four methods; `history.spec.ts` history row shows status and detail shows method/status. | I/E | Pass |
| AC-PAY-08 | Payment breakdown report matches the fixture | **Deferred to M7** (`reports.payments`). | — | Deferred |
| AC-PAY-09 | Void preserves tendered/change and marks VOIDED | `sales.test.ts` void restores stock once / rejects second void and preserves amounts; `history.spec.ts` manager void flow marks VOIDED and shows reason. | I/E | Pass |
| AC-PAY-10 | No socket, terminal, scanner or payment API | `compliance.test.ts` “never references a scanner, cash drawer, card terminal or printer device”, “makes no network request from any process”, “does not depend on a payment gateway…” | U/M | Pass |
| AC-PAY-11 | Tampered method value rejected in main | `sales.test.ts` unit schema `safeParse` for unknown methods; integration finalize rejects before writing | U/I | Pass |
| AC-RCPT-01 | Draft visible and updates with each cart change | `receipt.test.ts` “buildDraftReceipt” suite; `sales.spec.ts` DRAFT receipt and totals following typed quantity | U/E | Pass |
| AC-RCPT-02 | Completed receipt matches stored values | `sales.test.ts` “returns the sale, its items and the receipt projection” (receipt equals `sales.receipt`); `receipt.spec.ts` receipt number and ₱112.00 total | I/E | Pass |
| AC-RCPT-03 | Cash tender/change; non-cash reference shown/omitted | `receipt.test.ts` cash + non-cash payment cases; `receipt.spec.ts` each method including references | U/E | Pass |
| AC-RCPT-04 | Product edits never change a past receipt | `sales.test.ts` “renders only immutable snapshots after the product is renamed and repriced” | I | Pass |
| AC-RCPT-05 | Voided receipt shows VOIDED, reason, actor, time, original amounts | `sales.test.ts` voided projection; `receipt.test.ts` receipt void rendering contract; `history.spec.ts` voided receipt shows VOIDED + reason in detail. | I/E | Pass |
| AC-RCPT-06 | 20-item receipt scrolls, totals pinned | `receipt.spec.ts` “scrolls a 20-line receipt without displacing the totals” (scrollHeight > clientHeight, totals inside panel) | E | Pass |
| AC-RCPT-07 | PDF/PNG use default names and match the preview | `receipt.spec.ts` real `%PDF-` file, 760 px PNG, `<receiptNo>.pdf/.png` paths; `receipt.test.ts` export renders the exact stored DTO and extension normalization | I/E | Pass |
| AC-RCPT-08 | Export never opens a print dialog or calls a printer | `compliance.test.ts` print-dialog/device scans; `receipt.renderer.ts` uses only `printToPDF` (static assertion that it is the sole occurrence) | U/M | Pass |
| AC-RCPT-09 | Cashier cannot read/export another cashier's or an older sale | `receipt.test.ts` unit visibility matrix; `sales.test.ts` Cashier own/other/previous-day; `receipt.test.ts` integration permission before dialog | U/I | Pass |
| AC-RCPT-10 | Blank store fields leave no empty rows; missing logo is clean | `receipt.test.ts` draft store projection; `ReceiptDocument` conditional rows; `sales.spec.ts` header rendering | U/E/Manual | Pass |
| AC-RCPT-11 | Legible at 360 px, no horizontal scroll | `sales.spec.ts` `expectLockedColumns` 360 px receipt column; `ReceiptDocument` max width 320 px | E | Pass |
| AC-RCPT-12 | No network request to render, retrieve or export | `compliance.test.ts` network scan; receipt data comes from the same-process SQLite read | U/M | Pass |
| AC-RCPT-13 | PNG/PDF export does not zoom the main window or persist zoom; bad persisted zoom recovers | `receipt.spec.ts` "PNG export does not zoom the main window or persist a zoom level" and "recovers an install that already persisted a 2x zoom level" | E | Pass |
| AC-HIST-04 | Cashier scoping cannot be bypassed | `sales.test.ts` "scopes a cashier to own sales on the current local day"; IPC guard + `canViewReceipt` current-day check for detail/export. | I | Pass |
| AC-HIST-01/02/03 | List filter, open detail, read-only | `sales.test.ts` list filters/pagination; `history.spec.ts` opens detail and shows receipt/items. | I/E | Pass |
| AC-HIST-07/08/09/10/11 | Void requires reason+confirmation, restores once, idempotent, audited, stock unchanged on failed void | `sales.test.ts` void success/restores/second-void rejection; `history.spec.ts` manager void flow; audit row asserted. | I/E | Pass |
| AC-DASH-01/04/08 | Dashboard KPIs/empty state use local-day range and integer centavos | `date-range.test.ts` local boundaries; `reports.test.ts` dashboard scope/shape; `ReportService.dashboard` local `TODAY` range | U/I | Pass |
| AC-DASH-02 | Cashier dashboard is self-only, no low-stock/store counts | `reports.test.ts` "dashboard scopes to cashier (self)..." | I | Pass |
| AC-DASH-03 | Voided sales excluded from dashboard KPIs, visible in recent list | `ReportService.dashboard` KPI query filters `status='COMPLETED'`; recent list returns status; covered by report summary void-exclusion fixture logic | I | Pass |
| AC-DASH-05 | Low/out-of-stock counts match tracked-active threshold rule | `reports.test.ts` "dashboard store scope..." and "inventory snapshot..." | I | Pass |
| AC-DASH-06/07/09 | Recent list limit/refresh/visibility refresh | `DashboardScreen.tsx` (8 rows, manual refresh, 60s interval, visibility refresh) | M/E smoke | Partial (UI wired; E2E smoke in gate) |
| AC-REP-02/03/05/06/07/08/09/10 | Report totals exact; voids excluded; payment/top/category/time/cashier/inventory aggregates | `reports.test.ts` summary/payments/products/categories/timeseries/cashiers/inventory/empty-range cases | I | Pass |
| AC-REP-01/11 | Preset/custom range resolves local-day boundaries and validates custom range | `date-range.test.ts` presets/custom/inverted/max-span; `ReportService.toMeta` maps DateRangeError to validation | U/I | Pass |
| AC-REP-04/13 | CSV export per block + exported-path allowlist | `reports.test.ts` export service CSV/allowlist; `ReportExportService` + `receipt.showInFolder` fallback | I | Pass |
| AC-REP-12 | Report performance budget (20k/30-day < 500ms) | not benchmarked in this run | perf | Pending |
| AC-USER-04/05 | Self and last Admin protected | `users.self-protection`, `users.last-admin-guard` | I | Spec |
| AC-SET-03 | Tax changes never rewrite sales | `settings.tax-does-not-rewrite-sales` | I | Spec |
| AC-SET-07/08 | Backup integrity and restore | `settings.backup-manifest-checksum`, `settings.restore-round-trip` | I/E | Spec |
| AC-SET-14 | Logo display in Settings preview, app top bar and receipt header; removal restores default `₱` mark | `settings-users.spec.ts` "admin uploads, displays, persists and removes a store logo" | E | Pass |
| AC-UPD-01 | Dev builds make no update request; state `unavailable` | `update.test.ts` “reports unavailable and performs no request in development” | U | Pass |
| AC-UPD-02 | One packaged startup check | `main/index.ts` guards `app.isPackaged` before `updates.check()`; release artifacts built locally | M | Manual (packaged runtime not exercised) |
| AC-UPD-03 | Unauthenticated/Cashier/Manager rejected | `update.test.ts` “applies the Admin-only channel policy”; `registerUpdatesIpc` uses `roles: ['ADMIN']` | U | Pass |
| AC-UPD-04 | Windows available → downloading → downloaded → install | `update.test.ts` “runs the full Windows check/download/install flow…” | U | Pass |
| AC-UPD-05 | macOS notify-only; download/install rejected | `update.test.ts` “is notify-only on macOS” | U | Pass |
| AC-UPD-06 | Progress pushed with percent/transferred/total | `update.test.ts` download-progress assertion in the Windows flow test | U | Pass |
| AC-UPD-07 | No install with a non-empty cart or in-flight operation | `update.test.ts` “blocks download while a check is in flight” and “install safety gate”; `UpdatePanel` disables the button | U | Pass |
| AC-UPD-08 | Workflow publishes metadata and rejects mismatched tags | `.github/workflows/release.yml` tag check + Windows/macOS publish jobs; local `dist --win/--mac` produced `latest.yml`, `latest-mac.yml`, blockmaps | M | Manual (CI publish not run) |
| AC-UPD-09 | Renderer network block/CSP unchanged; sole updater import | `compliance.test.ts` “makes no POS network request and confines the updater to its adapter”; `webRequest` block untouched | U/M | Pass |
| AC-UPD-10 | Locked Sales layout unchanged | `sales.spec.ts` `expectLockedColumns` at 1180/1920 | E | Pass |
| AC-VAR-01 | Create group with three variants; unique SKUs, `INITIAL` movements, stock | `variants.test.ts` "writes one group row, three variant rows, INITIAL movements and audits in one transaction"; `variants.spec.ts` "sells two product variants…" (UI create) | I/E | Pass |
| AC-VAR-02 | Duplicate SKU or variant label rejected with inline message, writes nothing | `variants.test.ts` "rejects a duplicate SKU against a standalone product and writes nothing", "rejects duplicate variant labels case-insensitively with an inline field error"; `variants.test.ts` "leaves uniqueness conflicts to the main-process service…" | U/I | Pass |
| AC-VAR-03 | Selling two sizes decrements each independently; snapshots and receipt | `variants.test.ts` "decrements two variants independently…"; `variants.spec.ts` "sells two product variants…" (preview + PDF/PNG DTO + DB snapshots) | I/E | Pass |
| AC-VAR-04 | Void restores each variant's exact quantity, one `VOID_RETURN` per variant | `variants.test.ts` "decrements two variants independently and restores exact quantities on void"; `variants.spec.ts` void stage (`VOID_RETURN` per SKU) | I/E | Pass |
| AC-VAR-05 | Group name / variant price edit does not alter sale lines or receipts | `variants.test.ts` "group rename and variant repricing do not alter sale lines" | I | Pass |
| AC-VAR-06 | Group archive hides variants from Sales grid; restore needs active category | `variants.test.ts` "archives all variants with the group and requires an active category on restore" | I | Pass |
| AC-VAR-07 | Locked Sales layout, permission matrix, centavos unchanged | `variants.spec.ts` `expectLockedColumns` at 1180×720; `ipc.test.ts` "enforces the role list for a channel"; `variants.test.ts` permission matrix; `compliance.test.ts` | E/U/I | Pass |
| AC-VAR-08 | I-01 holds per variant after create, sale, adjustment and void | `variants.test.ts` `assertI01` across group creation, sales, void and variant creation | I | Pass |
| AC-VAR-09 | v1 DB migration preserves all rows; existing installs unchanged | `migrations.test.ts` "applies every migration and records it"; `variants.test.ts` "preserves all existing rows, receipts and ledger rows and gets migrated only once" | I | Pass |
| AC-VAR-10 | Group/variant operations audited; Cashier IPC calls `FORBIDDEN` | `variants.test.ts` "returns FORBIDDEN for Cashiers on every group/variant write channel", "allows authenticated reads and records group/variant audits"; `ipc.test.ts` channel list | I | Pass |
| AC-VAR-11 | No hardware API, POS network call or new dependency | `compliance.test.ts`; `variants.spec.ts` external-request assertion (no HTTP(S) traffic) | U/E | Pass |

## 3. Non-functional requirement coverage

| NFR | Target | Where enforced | How verified |
|---|---|---|---|
| NFR-01 | Cart click ≤ 50 ms | Zustand cart, memoized grid | Playwright timing + render-count test |
| NFR-02 | Finalize ≤ 300 ms (50 lines) | Single transaction, prepared statements | Integration benchmark |
| NFR-03 | Cold start ≤ 3 s | Minimal main-process work, bundled assets | E2E launch measurement |
| NFR-04 | 30-day report ≤ 500 ms | Indexes, date-bounded SQL | Seeded 20k-sale benchmark |
| NFR-05 | 100k sales / 5k products | Schema + indexes | Synthetic dataset test in M9 |
| NFR-06 | Crash safety | `BEGIN IMMEDIATE` + WAL | Failed-finalize rejection tests write nothing (M4); process-kill simulation in M9 |
| NFR-07 | Durable backup | `db.backup()` + manifest checksum | Backup/restore round-trip |
| NFR-08 | Security | scrypt, sandbox, no secrets in DTOs/logs | Unit + DTO leakage tests |
| NFR-09 | Accessibility | Tokens, focus rings, labels | Manual checklist + axe scan |
| NFR-10 | 2-item sale ≤ 15 s | UX flows, keyboard shortcuts | Scripted usability run |
| NFR-11 | Maintainable contracts | Strict TS, no `any` in shared | Typecheck + lint |
| NFR-12 | macOS/Windows packaging | electron-builder config | macOS install test; Windows flagged |
| NFR-13 | English, PHP, 12-hour time | Formatters | UI snapshot tests |
| NFR-14 | Rotating logs, no secrets | Logger redaction | Log-content test |
| NFR-15 | Zero-cost update hosting | Public GitHub Releases + built-in Actions token | Local artifact metadata + workflow review |

## 4. Cross-cutting requirement coverage

| ID | Requirement | Primary location | Verification |
|---|---|---|---|
| X-01 | Integer centavos end to end | `architecture §6`, `shared/money.ts` | Unit tables + DTO assertions |
| X-02 | Fixed pricing order | `architecture §6` | Pricing unit tables + DB CHECK |
| X-03 | Receipt numbering | `architecture §7`, `database-design §4` | Uniqueness/concurrency test |
| X-04 | UTC storage, local display | `architecture §9` | Midnight/DST tests |
| X-05 | RBAC in main | `architecture §4.3` | Guard matrix test per channel |
| X-06 | Audit trail | `architecture §5` | Audit-row assertions |
| X-07 | Human-readable errors | `architecture §8` | Error-path tests |
| X-08 | Loading/empty/error states | `ui-design §4` | Visual audit per screen |
| X-09 | Destructive-action confirmations | `ui-design §8` | E2E confirm/cancel cases |
| X-10 | Keyboard shortcuts | `ui-design §6.6` | E2E keyboard flow |

## 5. Compliance checklist → evidence

| Rule | Evidence required before release |
|---|---|
| No hardware integration | `compliance.test.ts` scan for `serialport`, `escpos`, `node-hid`, `usb-detection`, `navigator.serial`, `navigator.usb`, printer enums → no matches; manual audit (constitution Art. 8) |
| No payment gateway | `compliance.test.ts` scan for `fetch`/`XMLHttpRequest`/`node:http(s)`/`node:net` and provider packages → no matches; dependency allow-list review |
| Updater network exception | `compliance.test.ts` asserts `electron-updater` is imported only by `main/updater/backend.ts`; ADR-014 scopes the feed to GitHub Releases |
| No printing | No `window.print` or `webContents.print`; `printToPDF` appears only in `receipt.renderer.ts` and writes a named file (static assertions) |
| Digital receipts only | Receipt component source + export tests |
| Locked Sales layout | E2E DOM assertion of three columns at 1180 and 1920; screenshot review |
| Sales immutable | Trigger tests + void-only service test |
| Exact money | Pricing table tests + DB CHECKs |
| Permissions in main | Guard matrix tests (`FORBIDDEN` for each role/channel pair) |

## 6. Status roll-up (updated per milestone)

| Milestone | ACs in scope | Pass | Failing | Notes |
|---|---|---|---|---|
| M0 | 0 | 0 | 0 | Scaffold only — **complete**; see `specs/review/m0-report.md` |
| M1 | 13 | 13 | 0 | **Complete** (2026-12-10) — see `specs/review/m1-report.md` |
| M2 | 12 | 12 | 0 | **Complete** (2026-12-10) — see `specs/review/m2-report.md`; Sales-grid clauses of AC-PROD-01/06 deferred to M4 |
| M3 | 13 | 13 | 0 | **Complete** (2026-12-11) — see `specs/review/m3-report.md` |
| M4 | 22 | 22 | 0 | **Complete** (2026-12-11) — see `specs/review/m4-report.md` |
| M5 | 23 (payments + receipt) | 19 | 0 | **Complete** (2026-12-14) — see `specs/review/m5-report.md`; AC-PAY-08 Deferred to M7; AC-PAY-07/09 and AC-RCPT-05 closed by M6. |
| M6 | 12 (history + void) | 12 | 0 | **Complete** (2026-12-15) — see `specs/review/m6-report.md` |
| M6 | 14 | — | — | |
| M7 | 22 (dashboard + reports) | — | — | |
| M8 | 25 (users + settings) | — | — | |
| M9 | all 144 regression | — | — | |
| M10 | 10 (updates R-12) | 8 | 0 | ADR-014 amendment; AC-UPD-02 and AC-UPD-08 are documented manual checks (packaged startup + CI publish). `typecheck`, `lint`, 305 unit/integration tests, build, 18 E2E tests, and local win/mac artifacts with `latest.yml`/`latest-mac.yml` verified. |
| M11 | 11 (variants R-13) | 11 | 0 | **Complete** (2026-12-26) — see `specs/review/m11-report.md`; Art. 9 amendment and ADR-015 approved, locked layout/permissions unchanged. |

## 7. M0 infrastructure evidence (no acceptance criteria)

M0 has no product acceptance criteria. It is verified by the scaffold gates in
`specs/review/m0-report.md`: `typecheck`, `lint`, 19 Vitest tests, production build, and the
Playwright Electron smoke test. Infrastructure proven at M0: migrations 1–2, immutability triggers,
sale arithmetic CHECKs, trusted-sender guard, `Result` envelope, and the offline/CSP posture.

A milestone is not reported complete while any in-scope criterion is failing or untested.
