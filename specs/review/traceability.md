# Requirement Traceability Matrix

**Version:** 1.0 (initial, pre-implementation) · **Update rule:** every milestone adds the concrete
test name that proves each in-scope acceptance criterion, and the status is changed only when that
test passes.

Legend — **Status:** `Spec` = specified only · `Test` = test written · `Pass` = test green ·
`Manual` = documented manual check. **Layer:** U = unit (Vitest), I = integration (Vitest + SQLite),
E = end-to-end (Playwright), M = manual.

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
| **Total** | | | **197 FR** | **144 AC** | | |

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
| AC-SALES-01/02 | Locked three columns, payment below cart, receipt always visible | `ui.sales-three-column-layout` | E | Spec |
| AC-SALES-11 | Sale decrements stock exactly once | `sales.stock-decrement-per-line` | I | Spec |
| AC-SALES-13 | Overselling blocked atomically | `sales.insufficient-stock-writes-nothing` | I | Spec |
| AC-SALES-14 | Stale cart blocked | `sales.cart-stale-rejected` | I | Spec |
| AC-SALES-15 | No duplicate sale on double submit | `sales.finalize-is-idempotent` | I/E | Spec |
| AC-SALES-21 | Layout holds at min and large sizes | `ui.layout-at-1180-and-1920` | E | Spec |
| AC-PAY-02/03 | Cash validation and exact change | `payments.cash-boundaries`, `payments.change-exact` | U/I | Spec |
| AC-PAY-10 | No gateway/device path | `compliance.no-network-apis`, `compliance.no-print-apis` | I/M | Spec |
| AC-RCPT-04 | Receipts use immutable snapshots | `receipt.snapshot-survives-product-edit` | I | Spec |
| AC-RCPT-08 | Export never prints | `receipt.export-does-not-call-print` | I/E | Spec |
| AC-HIST-04 | Cashier scoping cannot be bypassed | `history.cashier-scope-enforced` | I | Spec |
| AC-HIST-08/09 | Void restores once, is idempotent | `history.void-restores-stock-once`, `history.double-void-noop` | I | Spec |
| AC-REP-02/03 | Report totals exact; voids excluded | `reports.fixture-totals`, `reports.voids-excluded` | I | Spec |
| AC-REP-12 | Report performance budget | `reports.30-day-under-500ms` | I/perf | Spec |
| AC-USER-04/05 | Self and last Admin protected | `users.self-protection`, `users.last-admin-guard` | I | Spec |
| AC-SET-03 | Tax changes never rewrite sales | `settings.tax-does-not-rewrite-sales` | I | Spec |
| AC-SET-07/08 | Backup integrity and restore | `settings.backup-manifest-checksum`, `settings.restore-round-trip` | I/E | Spec |

## 3. Non-functional requirement coverage

| NFR | Target | Where enforced | How verified |
|---|---|---|---|
| NFR-01 | Cart click ≤ 50 ms | Zustand cart, memoized grid | Playwright timing + render-count test |
| NFR-02 | Finalize ≤ 300 ms (50 lines) | Single transaction, prepared statements | Integration benchmark |
| NFR-03 | Cold start ≤ 3 s | Minimal main-process work, bundled assets | E2E launch measurement |
| NFR-04 | 30-day report ≤ 500 ms | Indexes, date-bounded SQL | Seeded 20k-sale benchmark |
| NFR-05 | 100k sales / 5k products | Schema + indexes | Synthetic dataset test in M9 |
| NFR-06 | Crash safety | `BEGIN IMMEDIATE` + WAL | Simulated kill test in M4 |
| NFR-07 | Durable backup | `db.backup()` + manifest checksum | Backup/restore round-trip |
| NFR-08 | Security | scrypt, sandbox, no secrets in DTOs/logs | Unit + DTO leakage tests |
| NFR-09 | Accessibility | Tokens, focus rings, labels | Manual checklist + axe scan |
| NFR-10 | 2-item sale ≤ 15 s | UX flows, keyboard shortcuts | Scripted usability run |
| NFR-11 | Maintainable contracts | Strict TS, no `any` in shared | Typecheck + lint |
| NFR-12 | macOS/Windows packaging | electron-builder config | macOS install test; Windows flagged |
| NFR-13 | English, PHP, 12-hour time | Formatters | UI snapshot tests |
| NFR-14 | Rotating logs, no secrets | Logger redaction | Log-content test |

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
| No hardware integration | Static scan for `serialport`, `usb`, `escpos`, `node-hid`, printer enums → no matches; manual audit (constitution Art. 8) |
| No payment gateway | No `fetch`/`net`/`https`/provider SDKs in `dist/`; dependency allow-list review |
| No printing | No `webContents.print`, `window.print`, `printToPDF` used for anything but a named file path; spy assertion |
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
| M4 | 22 | — | — | |
| M5 | 23 (payments + receipt) | — | — | |
| M6 | 14 | — | — | |
| M7 | 22 (dashboard + reports) | — | — | |
| M8 | 25 (users + settings) | — | — | |
| M9 | all 144 regression | — | — | |

## 7. M0 infrastructure evidence (no acceptance criteria)

M0 has no product acceptance criteria. It is verified by the scaffold gates in
`specs/review/m0-report.md`: `typecheck`, `lint`, 19 Vitest tests, production build, and the
Playwright Electron smoke test. Infrastructure proven at M0: migrations 1–2, immutability triggers,
sale arithmetic CHECKs, trusted-sender guard, `Result` envelope, and the offline/CSP posture.

A milestone is not reported complete while any in-scope criterion is failing or untested.
