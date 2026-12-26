# 02 — Architecture Decision Records

Short, durable records of decisions that shape the system. Each is binding once the spec is
approved; changing one requires a spec change and a new ADR entry.

---

## ADR-001 — Desktop app on Electron + React + TypeScript

**Status:** Proposed (pending Phase 3 approval)
**Context:** The brief requires a GUI-based desktop POS, offline, single workstation.
**Decision:** Electron 45 shell, React 19 renderer, TypeScript 7 everywhere, built with electron-vite.
**Consequences:** One codebase; Playwright can drive the real app; larger installer than Tauri; the
project must actively refuse hardware APIs (constitution enforces this).

---

## ADR-002 — SQLite in the main process, accessed only through services

**Status:** When planning, "Proposed" with `better-sqlite3`; **driver superseded by ADR-013** (Node built-in
`node:sqlite`). The architectural rule below is unchanged and approved.
**Context:** Data must be local, transactional, and safe against a reloading/closing window.
**Decision:** SQLite opens in the Electron **main** process. The renderer holds no database handle.
All reads/writes go through `src/main/services/*` invoked over typed IPC.
**Consequences:** A single writer, simple transactions, no cross-process locking issues. Every new
query lives in main and is reviewed for integrity. The renderer stays sandboxed.

---

## ADR-003 — Money is integer centavos

**Status:** Proposed
**Context:** Floating point produces totals that fail to reconcile (e.g. 0.1 + 0.2).
**Decision:** Every monetary value in the database, IPC layer and calculations is an integer number
of **centavos** (1 PHP = 100). Formatting to `₱1,234.50` happens only at the UI boundary.
**Consequences:** Exact arithmetic (integer + round-half-up on percentage math). All DTO fields are
suffixed `_centavos`. A single `shared/money.ts` module owns format/parse/round.

---

## ADR-004 — Single payment per sale; payment is recorded, never processed

**Status:** Proposed
**Context:** Digital receipt must show a payment method and status; no gateway is permitted.
**Decision:** A sale has exactly one payment method (`CASH | GCASH | MAYA | CARD`). Cash records an
amount tendered and change due; e-wallet/card accept an optional reference number. Nothing is
transmitted anywhere. `payment_status` is `PAID` or `VOIDED` in v1.
**Consequences:** No split tender in v1 (deferred, OQ-03). No "unpaid/credit" sales in v1 (OQ-04).

---

## ADR-005 — Receipts are digital-only, rendered from stored snapshots

**Status:** Proposed
**Context:** Printers are forbidden and receipts must remain historically accurate.
**Decision:** On sale completion, each line stores a snapshot of product name, SKU and unit price.
The receipt view renders from the sale record, not from current product data. Optional "Save as
PDF/PNG" uses the app's own document export — it never invokes a printer driver.
**Consequences:** Renaming or repricing a product never alters past receipts. No print subsystem.

---

## ADR-006 — Inventory changes are an append-only ledger

**Status:** Proposed
**Context:** "Stock is 4" is unexplainable; "why is stock 4" must be answerable.
**Decision:** `inventory_movements` records every change with `quantity_delta`, before/after balances,
type, actor and reference. `products.stock_qty` is a materialized running balance updated in the
same transaction as the movement insert.
**Consequences:** Full auditability, restock-on-void is a ledger entry, and a reconciliation test can
assert `sum(deltas) == stock_qty` for every product.

---

## ADR-007 — Cart and sale math have one canonical implementation

**Status:** Proposed
**Context:** The cart panel, receipt preview and stored sale must agree to the centavo.
**Decision:** `shared/pricing.ts` computes line totals, subtotal, discount, tax and grand total from
the cart lines + settings. The renderer uses it for live display; the main process re-runs it before
persisting and rejects mismatches. Threshold rounding is half-up at the tax line only.
**Consequences:** No duplicated pricing logic; a tampered renderer cannot write different totals.

---

## ADR-008 — Authentication is local; sessions are in-memory; passwords use scrypt

**Status:** Proposed
**Context:** No network, no identity provider. Cashiers share one workstation.
**Decision:** Users authenticate with username + password. Passwords are hashed with
`crypto.scrypt` (N=16384, r=8, p=1, 16-byte salt, 64-byte key) stored as `scrypt$N$r$p$salt$hash`.
The active session lives in main-process memory only (never persisted, never in `localStorage`).
Failed attempts and lockouts are recorded. An idle lock returns the app to the login screen while
keeping the window open.
**Consequences:** Restarting the app always requires login. No "remember me". Password reset is an
Admin action that sets a temporary password requiring change at next login.

---

## ADR-009 — Context isolation, no Node in the renderer

**Status:** Proposed
**Context:** The renderer shows product data and images from disk; it must not be able to read
arbitrary files or execute OS commands.
**Decision:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
`webSecurity: true`. The preload exposes a single frozen `window.pos` object with
channel-per-operation methods validated in main. External navigation and new windows are denied.
**Consequences:** All privileged work is explicit and auditable in main. A compromised renderer is
limited to the typed API surface.

---

## ADR-010 — Images are imported, copied, and referenced by relative path

**Status:** Proposed
**Context:** Product photos must survive app updates and remain offline.
**Decision:** On product create/edit, the user picks an image through an Electron dialog. Main copies
it into `userData/images/products/<uuid>.<ext>`, validates type/size, generates a thumbnail, and
stores the relative path. No remote URLs are fetched.
**Consequences:** Portable backups (database + images folder). Missing files fall back to a branded
placeholder, never a broken image icon.

---

## ADR-011 — Migrations are forward-only and versioned

**Status:** Proposed
**Context:** Schema will evolve during the build and after release.
**Decision:** `database/migrations/NNN_name.sql` applied in order inside a transaction, tracked in
`schema_migrations`. On startup the app migrates, then checks a minimum supported schema version.
Downgrades are not supported; backup-and-restore is the rollback strategy.
**Consequences:** Deterministic upgrades. Tests run all migrations into a fresh in-memory database.

---

## ADR-012 — No auto-update, no telemetry, no network in v1

**Status:** Superseded by ADR-014 (2026-12-21) for the update-check exception. All other clauses
(telemetry, analytics, remote fonts/CDNs, renderer CSP) remain in force.
**Context:** Offline requirement and a store's preference for control.
**Decision:** The app makes zero network requests. No crash reporting or analytics. Updates are
installed manually by the operator. CSP forbids remote origins.
**Consequences:** Simpler security review; the operator is responsible for installing new versions.

---

## ADR-013 — Use Node's built-in `node:sqlite` instead of a native addon

**Status:** Implemented at M0 (2026-12-09)
**Context:** ADR-002 originally chose `better-sqlite3`. During M0 the native rebuild failed because the
repository path contains a space (`node-gyp` limitation), and an ABI mismatch between Electron 45's
Node 24 and the test runner's Node 26 would remain a maintenance risk.
**Decision:** Use the **stable `node:sqlite` module** that ships with Electron 45's Node 24 (and Node 26
for tests). Access is wrapped by a small `DatabasePort` interface in `src/main/db/`.
**Verification:** An Electron main-process probe opened an in-memory database and ran DDL/DML/queries
successfully; Vitest uses the same API. No native module is installed.
**Consequences:** Zero native build steps, no `asarUnpack`, deterministic CI. The port keeps a driver
swap possible. `node:sqlite` has a slightly smaller API surface than `better-sqlite3`, so transaction
helpers and statement wrappers live in `src/main/db/` rather than a third-party library.

---

## ADR-014 — Scoped GitHub Releases updater (supersedes ADR-012 network clause)

**Status:** Approved 2026-12-21; implemented as module R-12.
**Context:** The product remains offline for POS operations, but operators need a zero-cost way to
receive new versions. GitHub Releases is free for the public `joon-ov/LocalPOS` repository and
`electron-builder` already generates the update metadata consumed by `electron-updater`.
**Decision:** Add one privileged network path in the main process only. `src/main/updater/**` may
perform update checks, downloads and one release-page link open against the GitHub Releases feed
declared in `electron-builder.yml`. Checks run once at packaged startup and on explicit Admin
action. The renderer keeps its strict CSP and the existing packaged `webRequest` block. Windows
receives full NSIS auto-update. macOS is notify-only until a paid Developer ID/notarization path is
approved. No telemetry, analytics, remote assets or other outbound requests are allowed.
**Consequences:** A narrow, testable exception to Constitution Art. 2.5 and Art. 3.8. The updater
uses its own Electron session partition, so the packaged renderer's `webRequest` block remains
effective and does not block the feed. Unsigned Windows builds remain functional but show
SmartScreen warnings; macOS users open the release page manually. `electron-updater` is the only new
runtime dependency and is justified here.

---

## ADR-015 — Product variants as grouped `products` rows

**Status:** Approved 2026-12-25 (`specs/features/13-product-variants.md` 1.1 and
`specs/review/variants-amendment-proposal.md`)
**Context:** Stores selling an item in several sizes or options currently have to enter each size as
an unrelated product. A variants model must support independent prices, SKUs and stock while
preserving receipt snapshots, the append-only stock ledger, backups, and the locked three-column
Sales layout.
**Decision (proposed):** Add a non-sellable `product_groups` table (shared name, category, default
image, option-axis label) and make each variant a `products` row with nullable `group_id`,
`variant_label` and `variant_position`. A variant's stored `name` is `<group> (<label>)`; its SKU,
price, cost, stock, threshold, tracking flag, movements and sale-line references use the existing
`products.id` machinery unchanged. Standalone products have `group_id IS NULL`.
**Alternatives considered:**
- A separate `product_variants` table with its own stock and SKU columns: duplicates the product
  service, ledger foreign keys, report joins and receipt snapshot logic, and risks divergent
  invariants.
- Treating sizes as plain independent products with no grouping: already supported today, but
  offers no shared identity, bulk editing or group-level sorting.
**Consequences:** One forward-only migration, no rewrite of existing rows, no new runtime
dependency, no hardware/network/printing impact, and no change to the Sales layout or permission
matrix. Resolved decisions (OQ-43…OQ-49): one card per variant with one-click add, independent
per-variant stock/ledger, one named option axis, one Inventory row per variant, variant-level
reports, ≤ 20 variants with group image + optional override, ≥ 2 variants on creation and empty
groups allowed.
