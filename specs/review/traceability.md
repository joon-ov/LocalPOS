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
| AC-AUTH-01/02 | No default credentials; setup creates one Admin | `auth.setup-required-on-empty-db`, `auth.setup-creates-admin` | I/E | Spec |
| AC-AUTH-03 | Setup cannot run twice | `auth.setup-rejects-second-run` | I | Spec |
| AC-AUTH-06 | Lockout enforced | `auth.lockout-after-n-failures` | I/E | Spec |
| AC-AUTH-09 | Idle lock ends the session | `auth.idle-lock-clears-session` | I/E | Spec |
| AC-AUTH-12 | No hash/salt leaves main | `auth.dto-has-no-secret-fields` | I | Spec |
| AC-PROD-02/03 | SKU uniqueness, centavo money | `products.duplicate-sku`, `products.price-is-centavos` | I | Spec |
| AC-PROD-06 | Archive hides from POS, keeps history | `products.archived-not-sellable` | I/E | Spec |
| AC-INV-07 | Ledger equals balance after any sequence | `inventory.ledger-equals-balance` | I | Spec |
| AC-INV-04 | No negative stock from adjustments | `inventory.reject-remove-below-zero` | I | Spec |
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
| M1 | 13 | — | — | |
| M2 | 12 | — | — | |
| M3 | 13 | — | — | |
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
