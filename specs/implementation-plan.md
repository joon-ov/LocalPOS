# Implementation Plan — POS System

**Version:** 1.6 · **Status:** M0–M8 and M11 complete; M9 partial; M10 (R-12) approved amendment ADR-014
**Rule:** one module at a time; a milestone does not start until the previous one's exit criteria pass.

---

## 1. Gate structure

```
Phase 3 review  ──▶  [APPROVAL]  ──▶  M0 Scaffold
                                        │
        ┌───────────────────────────────┴──────────────────────────────┐
        ▼                                                              ▼
   M1 Foundation (auth, shell, DB)  ──▶ M2 Products ──▶ M3 Inventory
        │                                                              │
        └──────────────▶ M4 Sales core ──▶ M5 Payment + Receipt ◀──────┘
                                              │
                                              ▼
                          M6 History + Void ──▶ M7 Dashboard + Reports
                                              │
                                              ▼
                          M8 Users + Settings + Backup ──▶ M9 Hardening
                                              │
                                              ▼
                                    [RELEASE CANDIDATE]
```

Each milestone ends with: typecheck, lint, unit + integration tests green, the milestone's E2E
flows green, the constitution compliance audit, and an updated `specs/review/traceability.md`.
A milestone is reported as **partial** if any exit criterion is unmet.

---

## 2. Milestones

### M0 — Scaffold (no product behavior)

**Status:** Complete (2026-12-09) — evidence in `specs/review/m0-report.md`.

**Deliverables**
- `package.json` with pinned versions and scripts: `dev`, `build`, `typecheck`, `lint`, `format`,
  `test`, `test:e2e`, `dist`.
- electron-vite config (main / preload / renderer), TypeScript strict, ESLint + Prettier.
- Tailwind theme carrying the `ui-design.md` tokens as CSS variables + utility mapping.
- Window: 1440×900, min 1180×720, single-instance lock, no menu bar on Windows/Linux production,
  external navigation denied, CSP set.
- `src/preload` skeleton exposing a typed `window.pos` with only `app.info`.
- DB connection module: open at `userData/pos.sqlite`, pragmas, migration runner, `001` and `002`
  migrations applied, integrity check on boot.
- Test harness: Vitest with in-memory DB helper; Playwright launching the built app.
- Logging skeleton and an `app.log` writer.

**Exit criteria**
- App launches to a placeholder screen; `npm run build` succeeds; `npm test` runs a trivial DB
  migration test; `schema_migrations` contains versions 1 and 2; no network calls at runtime.

**Estimate:** 1–1.5 days.

---

### M1 — Foundation: session, authentication, onboarding, shell, routing

**Status:** Complete (2026-12-10) — evidence in `specs/review/m1-report.md`.

**Specs:** `features/01-login-authentication.md`, `constitution.md §4`, `ui-design.md §3, §7.1–7.2`
**Deliverables**
- Onboarding status check and three-step setup that creates the first Admin.
- `auth.service`: scrypt hashing/verification, login, failed-attempt counting, lockout, session,
  logout, change password, idle lock.
- Guard pipeline (session + role + Zod) and the `Result` envelope with error codes.
- App shell: sidebar rail, top bar, route guards, role-filtered navigation.
- Login and setup screens.
- Audit entries for login success/failure and password changes.

**Tests**
- Unit: hash round-trip, timing-safe compare, lockout window math, password policy, username casing.
- Integration: onboarding cannot run twice; inactive user rejected; locked account returns
  `AUTH_LOCKED`; session cleared on lock; unauthorized IPC rejected with `AUTH_REQUIRED`.
- E2E: setup → login → idle lock → re-login; wrong password × N → lockout countdown.

**Exit criteria:** no route is reachable without a session; Cashier cannot see admin nav items; a
restarted app always requires login.

**Estimate:** 2 days.

---

### M2 — Product and category management

**Status:** Complete (2026-12-10) — evidence in `specs/review/m2-report.md`.

**Specs:** `features/04-product-management.md`
**Deliverables**
- Category CRUD/archive, product CRUD/archive, search/filter, active/archived views.
- SKU uniqueness (case-insensitive), price/cost/threshold validation.
- Image import: dialog → validate → copy → re-encode → thumbnail; placeholder fallback.
- Products screen with table + form modal; category inline creation.
- `INITIAL` stock movement when a tracked product is created with stock > 0.

**Tests**
- Unit: product/category schemas, SKU normalisation, image type/size guard.
- Integration: duplicate SKU → `CONFLICT`; archive hides from POS grid; delete blocked when
  referenced; image copy lands in `userData` and missing file falls back.
- E2E: create category → create product with image → edit price → archive → restore.

**Exit criteria:** a Manager can fully maintain the catalog; a Cashier sees only active products.

**Estimate:** 2 days.

---

### M3 — Inventory management

**Status:** Complete (2026-12-11) — evidence in `specs/review/m3-report.md`.

**Specs:** `features/05-inventory-management.md`
**Deliverables**
- Stock levels screen with low/out-of-stock filters and stock value.
- Adjustment modal (`ADJUSTMENT_IN`, `ADJUSTMENT_OUT`, `CORRECTION`) with mandatory reason.
- Movement history with filters and pagination.
- Ledger-vs-balance reconciliation service and its Admin UI.
- Low-stock badges wired to the product grid and dashboard data.

**Tests**
- Integration: every adjustment writes exactly one movement with correct before/after; negative
  stock rejected; correction sets absolute count with correct delta; reconcile detects a
  deliberately corrupted balance (test-only direct SQL) and reports it.
- E2E: adjust stock up/down, verify movement row and product badge.

**Exit criteria:** `stock_qty == Σ deltas` holds for every product after the full test suite.

**Estimate:** 1.5 days.

---

### M4 — Sales core: cart, pricing, finalize (no receipt export yet)

**Status:** Complete (2026-12-11) — evidence in `specs/review/m4-report.md`. Process-kill and
synthetic-dataset stress fixtures are carried into M9 hardening.

**Specs:** `features/03-sales-pos-interface.md`, `architecture.md §6–§7`
**Deliverables**
- `shared/pricing.ts` + `shared/money.ts` with exhaustive tests.
- Locked three-column Sales screen: product grid, cart, live receipt preview shell, payment section.
- Search/category filters, card states, add/increment/decrement/edit/remove/clear, undo removal.
- Discount modal with cashier cap enforcement.
- `sales.finalize` transaction: snapshots, receipt number allocation, stock decrement, movements,
  audit; `CART_STALE` and `INSUFFICIENT_STOCK` handling.
- Success dialog with change due and "New Sale".

**Tests**
- Unit: pricing table (0%/5%/100%, tax incl./excl., rounding boundaries, fixed-clamp, zero-price),
  money parse/format, cart reducer.
- Integration: 50-line sale atomicity; concurrent finalize attempts serialize; stock cannot go
  negative; archived product in cart → `CART_STALE`; receipt sequence unique per day; kill process
  mid-transaction (simulated) leaves no partial sale.
- E2E: add 3 items → quantity changes → discount → cash sale → stock decremented.

**Exit criteria:** totals in cart, receipt preview and database match to the centavo for every test
case; no path writes a sale without items.

**Estimate:** 3 days.

---

### M5 — Payment recording and digital receipt

**Status:** Complete (2026-12-14) — evidence in `specs/review/m5-report.md`. Retention of the
history-row field for AC-PAY-07, AC-PAY-08, AC-PAY-09 and the end-to-end voided receipt
(AC-RCPT-05) is tracked for M6/M7 and not claimed here.

**Specs:** `features/06-payment-management.md`, `features/07-digital-receipt.md` (both v1.1)
**Deliverables**
- Four method tiles with method-specific fields; tendered/change validation and quick amounts.
- Reference number capture and display (optional for GCash/Maya/Card).
- Receipt component shared by preview, final view, and the hidden export window; PAID/DRAFT/VOIDED
  states and void attribution.
- Receipt retrieval by sale id; PDF/PNG export via save dialog (no print dialog) plus a
  "Show in folder" action restricted to paths the export service wrote.
- Payment method/status on receipts; a draft receipt before finalize.

**Tests**
- Unit: receipt DTO/draft builder, status mapping, filename, tax/discount labels, visibility matrix,
  strict IPC schemas (`tests/unit/receipt.test.ts`).
- Integration: cash below total rejected with exact shortfall; change computed exactly; reference
  trimmed/rejected above 40 chars; every method persists and round-trips; snapshot immutability;
  Cashier own/current-day scoping; export path allowlist (`tests/integration/sales.test.ts`,
  `tests/integration/receipt.test.ts`).
- E2E: one sale per method; real PDF/PNG files written; 20-line receipt scrolls with pinned totals
  (`tests/e2e/receipt.spec.ts`).

**Exit criteria:** each method produces a correct receipt with method, status, and reference when
applicable; exports are digital files with no print dialog. **Met** — see the M5 report for the
deferred criteria.

**Estimate:** 1.5 days.

---

### M6 — Sales history and void

**Status:** Complete (2026-12-15) — evidence in `specs/review/m6-report.md`.

**Specs:** `features/08-sales-history.md` (v1.1)
**Deliverables**
- History list with date/cashier/method/status filters, pagination, receipt search.
- Cashier scoping (own, current local day) enforced in main for list/detail/export.
- Sale detail with receipt + metadata and Save PDF/PNG.
- Void flow: reason, typed `VOID` confirmation, stock restoration (tracked lines only), status/audit
  update, idempotency (`SALE_ALREADY_VOIDED`).
- CSV export of the filtered list (Manager/Admin) via save dialog.

**Tests**
- Integration: list pagination/filters; cashier scope clamped to self + current local day; void
  restores tracked stock once and records VOID_RETURN movement + SALE_VOIDED audit; double void
  rejected; CSV export writes file and enforces exported-path allowlist (`tests/integration/sales.test.ts`).
- E2E: manager voids a sale from History → receipt shows VOIDED + reason, stock restored in DB
  (`tests/e2e/history.spec.ts`).

**Exit criteria:** history is complete and immutable; voids are attributable and reversible only by
a new sale. **Met.**

**Estimate:** 2 days.

---

### M7 — Dashboard and reports

**Specs:** `features/02-dashboard.md`, `features/09-reports-analytics.md`
**Deliverables**
- Dashboard KPIs, recent sales, low-stock panel (role-scoped). Cashier dashboard is self-only;
  store counts/low-stock list are Manager/Admin only.
- Report services: summary, payments, top products, categories, time series, cashiers, inventory.
- Reports screen with presets/custom range, charts/tables, per-block CSV export.
- Shared date-range utilities with local-day boundaries converted to UTC ISO (`src/shared/date-range.ts`).
- IPC: `sales.dashboard`, `reports.summary|payments|topProducts|categories|timeseries|cashiers|inventory|export`.

**Tests**
- Integration: seeded fixture asserts exact aggregates; voided sales excluded from revenue but
  counted in void metrics; payment methods zero-filled/stable; top products/categories ordering;
  hourly/day timeseries zero-fill; cashier rows include active zero-sales users and exclude inactive;
  inventory snapshot counts; empty ranges return zeros; dashboard scope/shape (`tests/integration/reports.test.ts`).
- Unit: date-range preset/custom resolution, local-day boundaries, month boundary, bucket enumeration (`tests/unit/date-range.test.ts`).
- E2E: dashboard/report smoke + range/export flow (`tests/e2e/reports.spec.ts`) — run in full gate.

**Exit criteria:** every number on screen traces to a query covered by a test with known fixtures. **Met (code/tests added; gate confirmation required).**

**Estimate:** 2.5 days.

---

### M8 — User management, settings, backup/restore

**Status:** Complete (2026-12-17) — evidence in `specs/review/m8-report.md`.

**Specs:** `features/10-user-management.md`, `features/11-system-settings.md`
**Deliverables**
- Users screen + guards (unique username, last admin, self-protection, temp password flow).
- Settings panels (store, tax/discounts, receipt footer, security, data, about) with typed
  validation and live tax example.
- Backup folder creation (DB copy + images + manifest) and restore with validation, safety copy and
  restart.
- Reconcile-inventory action; diagnostics panel.

**Tests**
- Integration: last admin cannot be deactivated/demoted; username casing collision; reset password
  forces change; settings validation ranges; backup manifest matches DB; corrupt folder →
  `BACKUP_INVALID`; restore creates a pre-restore copy.
- E2E: change tax rate → next sale uses it, old receipts unchanged; backup → restore → data intact.

**Exit criteria:** an Admin can run the store end-to-end without developer help.

**Estimate:** 2 days.

---

### M9 — Hardening, accessibility, packaging, release candidate

**Status:** Partial (2026-12-17) — evidence in `specs/review/m9-report.md`. macOS RC prep/hardening done; Windows installer smoke test pending.

**Deliverables**
- Full E2E regression suite; accessibility pass (keyboard, focus, labels, contrast).
- Empty/loading/error state audit on every screen.
- Performance pass (NFR-01…05) and 100k-row synthetic dataset check.
- electron-builder config: macOS dmg (arm64/x64) + Windows nsis x64; asarUnpack for the native module.
- Installer smoke test on a clean user profile; first-run setup; backup/restore.
- Documentation sync, changelog, known-limitations section.

**Exit criteria:** constitution Article 8 checklist fully green; no P1/P2 defects; all acceptance
criteria in `traceability.md` marked verified.

**Estimate:** 2–3 days.

---

### M10 — Application Updates (ADR-014 amendment)

**Status:** Approved 2026-12-21; follows M9 packaging work.

**Deliverables**
- `electron-updater` main-process service with a fakeable backend and `updates.*` IPC contract.
- Admin-only Settings panel + header notice; Windows download/progress/install; macOS release link.
- `publish` provider, macOS `zip` target, and GitHub Actions tagged-release workflow.
- Zero-cost release notes: public GitHub Releases only; no paid server or subscription.

**Exit criteria:** all AC-UPD-01…10 pass; Article 8 audit green with the sole updater exception;
signed-release limitations documented (unsigned Windows, notify-only macOS).

**Estimate:** 1.5–2 days.

---

### M11 — Product Variants (R-13, ADR-015 amendment)

**Status:** Complete 2026-12-26 (approved 2026-12-25; OQ-42…OQ-49 resolved; Art. 9 amendment signed off; see `specs/review/m11-report.md`).

**Deliverables**
- Forward-only migration `003_product_variant_groups.sql`: `product_groups` table, nullable
  `products.group_id` / `variant_label` / `variant_position`, unique indexes and trigger; no data
  backfill or rewrite.
- Main-process group/variant service, Zod-validated `groups.*` and `variant.*` IPC channels,
  permission and audit enforcement, transactional create/edit/archive/restore/delete and image
  inheritance/override.
- Products screen group creation/editing and variant rows; Sales grid one card per variant with
  one-click add; Inventory and Reports variant-level labelling; receipt snapshots unchanged.
- Tests: migration/upgrade, unit schemas, integration service/IPC matrix, E2E sell/export/void flow.

**Exit criteria:** all AC-VAR-01…11 pass; locked three-column Sales layout, permission matrix,
integer centavos, append-only ledger and Article 8 audit green; `specs/review/traceability.md`
updated with proving tests; all gates in §6 pass.

**Estimate:** 2–3 days.

---

## 3. Order rationale

- **DB + auth before features:** every screen needs a session and a migrated database.
- **Products before inventory:** inventory rows require products.
- **Inventory before sales:** finalize decrements stock and writes movements; the ledger must exist
  and be trustworthy first.
- **Sales before payment UI:** the cart/pricing core is the riskiest part; validate it before layering
  method-specific fields.
- **Receipt after payment:** the receipt displays method-specific fields.
- **History/void after sales:** it operates on completed sales.
- **Reports after history:** reports aggregate the same data and must respect void status.
- **Users/settings last among features:** they refine the system rather than enable the core loop.
- **Dashboard before reports:** it is a lighter consumer of the same aggregates and surfaces UI
  issues early.
- **Updates after packaging:** the updater consumes metadata produced by electron-builder, so M10
  depends on the M9 packaging targets.

## 4. Total estimate

| Milestone | Days |
|---|---|
| M0 Scaffold | 1.0–1.5 |
| M1 Foundation | 2.0 |
| M2 Products | 2.0 |
| M3 Inventory | 1.5 |
| M4 Sales core | 3.0 |
| M5 Payment + receipt | 1.5 |
| M6 History + void | 2.0 |
| M7 Dashboard + reports | 2.5 |
| M8 Users + settings + backup | 2.0 |
| M9 Hardening + packaging | 2.0–3.0 |
| M10 Application updates | 1.5–2.0 |
| **Total** | **21.0–24.5 days** |

Estimates are for a single developer with the specs already approved. They exclude review cycles.

## 5. Risk register

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R-01 | **Resolved at M0:** native SQLite rebuild impossible (path contains a space) | ~~Medium~~ | ~~High~~ | Switched to Node's built-in `node:sqlite` (verified in Electron 45 and Node 26); no native addon, no ABI rebuild |
| R-02 | Reference image for the Sales screen is missing (OQ-01 / D-01) | Resolved | Low | **Placeholders approved**; layout specified from the written brief; reconcile visuals only if an image is supplied |
| R-03 | Scope creep (refunds, split tender, credit sales) | Medium | Medium | Constitution Art. 2/7; deferred items listed in §7; any addition needs approval |
| R-04 | Money rounding disputes | Low | High | Centavo integers, single rounding point, exhaustive table tests, DB CHECK constraints |
| R-05 | Timezone/day-boundary errors in receipts and reports | Medium | Medium | Store UTC, convert once, range helper with `[from, to)` semantics, midnight tests |
| R-06 | Report performance with large data | Low | Medium | Indexes per `database-design.md`, date-bounded queries, 20k/100k fixture benchmarks in M7/M9 |
| R-07 | Image import accepts malicious or huge files | Low | Medium | Type allow-list, 5 MB cap, dimension cap, full decode + re-encode, random filenames |
| R-08 | Loss of data on upgrade | Low | High | Pre-migration backup, forward-only migrations, `integrity_check`, restore path tested in M8 |
| R-09 | Windows packaging untested (no Windows host) | Medium | Medium | nsis config authored from the start; flagged as a release blocker for Windows until tested; macOS acceptance first |
| R-10 | Cashier discount abuse | Medium | Low | Setting cap, cashier limit, audit entries, Manager/Admin unlimited |
| R-11 | Hidden requirement discovered late (e.g. unpaid sales) | Medium | Medium | Open Questions reviewed at each milestone boundary; changes go through spec change control |

## 6. Test gates (applied at every milestone)

1. `npm run typecheck` — zero errors, no `any` in shared contracts.
2. `npm run lint` — zero errors.
3. `npm test` — all unit + integration tests pass; coverage of `shared/` ≥ 95% statements.
4. `npm run test:e2e -- --grep <milestone>` — milestone flows pass against the built app.
5. Constitution Art. 8 audit — no hardware, no POS network, no printing, layout unchanged; the sole
   permitted network path is `src/main/updater/**` (ADR-014).
6. Traceability update — every AC in scope marked verified with the test name that proves it.
7. Spec changelog updated if behavior changed during implementation.

## 7. Deferred backlog (explicitly not built in v1)

Refunds with money returned · split payments · credit/unpaid sales · customer records and loyalty ·
modifiers/add-ons and multi-axis option matrices (R-13 single-axis variants are M11) · per-product tax classes · multi-terminal sync · cloud backup ·
barcode input · thermal printing · multi-currency · i18n · dark mode. Auto-update is no longer
deferred: it is M10 under ADR-014. Periodic re-checks, macOS in-app install and staged rollouts stay
deferred under OQ-UP-01…03.

Each deferred item requires a constitution amendment and a new spec cycle.

R-13 product variants (`specs/features/13-product-variants.md`, ADR-015,
`specs/review/variants-amendment-proposal.md`) was approved on 2026-12-25 and is scheduled as M11.

## 8. Delivery artifacts

- Source repository with lockfile and passing gates.
- `README.md` with install, first-run, and operational guidance.
- Packaged installers (macOS dmg, Windows nsis) once R-09 is cleared.
- Final `specs/review/traceability.md` fully verified.
- A short operator guide: daily open/close, backup routine, void policy, user roles.

## 9. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial plan for review |
| 1.1 | 2026-12-14 | M5 marked Complete with `specs/review/m5-report.md`; plan status advanced to M0–M5 complete, M6 next. Deferred ACs (AC-PAY-07 history row, AC-PAY-08, AC-PAY-09, AC-RCPT-05 end-to-end) remain tracked for M6/M7. |
| 1.2 | 2026-12-17 | M9 packaging status and Windows smoke-test blocker recorded. |
| 1.3 | 2026-12-21 | M10 added for approved R-12 updater amendment (ADR-014); auto-update removed from deferred backlog. |
| 1.4 | 2026-12-24 | Recorded proposed R-13 product variants as a potential M11 pending approval of OQ-42…OQ-49 and the Art. 9 amendment proposal. No schedule or behavior change. |
| 1.5 | 2026-12-25 | R-13 approved with OQ-42…OQ-49 resolved; M11 deliverables and exit criteria added; variants removed from deferred backlog. |
| 1.6 | 2026-12-26 | M11 implemented and verified (AC-VAR-01…11 green); `specs/review/m11-report.md` added and `traceability.md` updated to 1.8. |
