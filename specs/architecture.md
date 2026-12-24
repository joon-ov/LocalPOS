# Architecture — POS System

**Version:** 2.2 · **Status:** Approved (M0–M9; R-12 amendment ADR-014; logo display and export zoom isolation amendment 2026-12-24)
**Implements:** `requirements.md` · **Governed by:** `constitution.md`

---

## 1. Architectural drivers

| Driver | Consequence |
|---|---|
| GUI-only, offline, one workstation | Packaged desktop app owning a local database; no server, no network |
| Money must reconcile exactly | Integer centavos; one canonical pricing module; main re-computes before persisting |
| Sales and stock must never be half-written | Single SQLite transaction per sale, per void, per adjustment |
| Business rules must not be bypassable | Renderer is sandboxed; main re-validates and re-authorizes every call |
| History must be explainable | Snapshot columns on sale lines; append-only inventory and audit ledgers |
| Fast cashier workflow | Local synchronous SQLite in main; small IPC payloads; grid never re-renders on cart change |
| Small dependency surface | One UI lib (React), no UI kit, no ORM, no HTTP client, no telemetry |

## 2. Runtime topology

```
┌──────────────────────────────────────────────────────────────────────┐
│ Electron                                                             │
│                                                                      │
│  ┌────────────────────────┐        ┌──────────────────────────────┐  │
│  │ Main process (Node)    │        │ Renderer (Chromium)          │  │
│  │                        │        │                              │  │
│  │  window / app lifecycle│        │  React 19 + Tailwind         │  │
│  │  IPC router            │◀──────▶│  Zustand (cart, session)     │  │
│  │  auth guard, RBAC      │  IPC   │  Router, screens, components │  │
│  │  Zod validation        │        │  NO Node, NO fs, NO db       │  │
│  │  services (business)   │        └──────────────────────────────┘  │
│  │  repositories (SQL)    │                     ▲                    │
│  │  node:sqlite  ────────┼──▶ pos.sqlite (WAL)  │ contextBridge      │
│  │  images/  logs/        │        ┌────────────┴───────────────┐    │
│  └────────────────────────┘        │ Preload (isolated)          │    │
│                                    │ window.pos = frozen API     │    │
│                                    └─────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────────┘
```

**Process rules**

- The **main process** is the only place with database, filesystem, dialog and OS access.
- The **renderer** holds no privileged capability. `nodeIntegration: false`,
  `contextIsolation: true`, `sandbox: true`, `webSecurity: true`.
- The **preload** exposes exactly one frozen object, `window.pos`, whose functions are one-to-one
  with the IPC contract in §4. It performs no logic beyond marshalling. It also forwards the
  main-pushed `session.event` and `updates.status` events.
- External navigation, `window.open`, and webviews are denied. A strict CSP forbids remote origins.
- The packaged renderer's `webRequest` block stays in force. Only `src/main/updater/**` may make an
  outbound request, and only to the declared GitHub Releases feed (ADR-014).

## 3. Layer responsibilities

```
src/main/
  index.ts              app lifecycle, single-instance lock, window creation, menu
  ipc/
    index.ts            registers all handlers, wraps them in guard + envelope
    guard.ts            session check, role check, schema validation, error mapping
    auth.ipc.ts …       one file per domain, thin: parse → service → envelope
  services/
    auth.service.ts     login, lockout, session, password policy
    user.service.ts     CRUD + guards (last admin, self-protection)
    product.service.ts  products, categories, archive rules
    image.service.ts    pick, validate, copy, thumbnail, resolve
    inventory.service.ts adjustments + movement queries + reconciliation
    sale.service.ts     finalize (transaction), void (transaction), queries, dashboard
    receipt.service.ts  receipt retrieval + export orchestration + path allowlist
    receipt.renderer.ts hidden-window PDF/PNG renderer (no printer)
    report.service.ts   aggregate queries for analytics
    settings.service.ts typed settings with defaults
    backup.service.ts   backup folder / restore with validation
    audit.service.ts    write-only audit trail
  updater/
    backend.ts          electron-updater adapter; the only network-capable code (ADR-014)
    update.service.ts   status machine, Admin-gated check/download/install actions
  repositories/
    *.repo.ts           prepared SQL statements only; no business rules
  db/
    connection.ts       open, pragmas, migrate, health check, close
    migrate.ts          forward-only migration runner
    transaction.ts      withTransaction helper
src/preload/index.ts    contextBridge surface (typed)
src/shared/
  types.ts              domain DTOs and enums
  schemas.ts            Zod schemas for every IPC input
  pricing.ts            canonical money/pricing computation
  money.ts              centavo parse/format/round
  receipt.ts            receipt DTO, draft builder, status/filename/visibility helpers
  constants.ts          methods, roles, limits, setting keys & defaults
  errors.ts             error codes + AppError
src/renderer/
  app/                  layouts, router, providers
  export.html           second Vite entry: hidden receipt export window
  screens/              login, dashboard, sales, products, inventory, history,
                        reports, users, settings
  components/           ui primitives (Button, Card, Modal, Table, Input…),
                        sales-specific components, receipt/ReceiptDocument
  stores/               cart.store.ts, session.store.ts, toast.store.ts
  lib/                  ipc client wrapper, formatting, hooks
```

Rules: repositories never contain business rules; services never touch `ipcMain`; screens never
call `window.pos` directly (they call `lib/api.ts`, which is typed and centralizes error toasts).

## 4. IPC contract

### 4.1 Envelope

Every handler returns the same shape; nothing throws across the boundary.

```ts
type Ok<T>  = { ok: true; data: T }
type Err    = { ok: false; error: { code: ErrorCode; message: string; fields?: Record<string,string> } }
type Result<T> = Ok<T> | Err
```

### 4.2 Channels

All channels are namespaced `domain.action`. Every call except `auth.login`, `auth.session`,
`app.info` and `onboarding.*` requires an authenticated session; `Admin`/`Manager` channels are
additionally role-checked.

| Channel | Input (Zod) | Output | Roles |
|---|---|---|---|
| `app.info` | — | app version, schema version, store name and `storeLogoPath` (public subset) | any |
| `onboarding.status` | — | `{ needsSetup: boolean }` | any |
| `onboarding.createAdmin` | name, username, password | session | first run only |
| `auth.login` | username, password | session `{ user, permissions }` | any |
| `auth.logout` | — | `{ ok }` | any |
| `auth.session` | — | session or null | any |
| `auth.changePassword` | currentPassword, newPassword | `{ ok }` | any |
| `auth.lock` | — | `{ ok }` (clears session) | any |
| `users.list` | `{ query?, role?, active? }` | user summaries | Admin |
| `users.create` | name, username, role, password | user | Admin |
| `users.update` | id, name?, role? | user | Admin |
| `users.setActive` | id, active | user | Admin |
| `users.resetPassword` | id, newPassword | `{ ok }` | Admin |
| `categories.list` | `{ includeArchived? }` | categories + product counts | any |
| `categories.create` | name | category | Manager+ |
| `categories.update` | id, name | category | Manager+ |
| `categories.setActive` | id, active | category | Manager+ |
| `products.list` | `{ query?, categoryId?, active?, includeArchived?, lowStockOnly? }` | product cards | any |
| `products.get` | id | product detail | any |
| `products.create` | product input | product | Manager+ |
| `products.update` | id, product input | product | Manager+ |
| `products.setActive` | id, active | product | Manager+ |
| `products.delete` | id | `{ ok }` | Admin (unreferenced only) |
| `images.pickAndImport` | `{ productId? }` | `{ cancelled: false, imagePath, thumbPath } \| { cancelled: true }` | Manager+ |
| `inventory.list` | `{ query?, filter? }` | stock rows | Manager+ |
| `inventory.movements` | `{ productId?, type?, from?, to?, limit, offset }` | movements | Manager+ |
| `inventory.adjust` | productId, type, quantity, reason | movement + new stock | Manager+ |
| `inventory.reconcile` | — | per-product `{ stock, ledgerSum, ok }` | Admin |
| `sales.context` | — | store receipt profile, tax config, role discount cap | any |
| `sales.finalize` | cart lines, discount, method, tendered, reference | full `FinalizeSaleResult` | any |
| `sales.get` | id | full sale + lines + receipt projection | any; Cashier only own sale from the current local day |
| `sales.list` | filters + pagination | paged sale summaries | any (Cashier clamped to own, current local day) |
| `sales.cashiers` | — | cashier filter options | any (Cashier = self only) |
| `sales.void` | id, reason, typed confirmation | voided sale detail + receipt projection | Manager+ |
| `sales.exportCsv` | same filters as list | `{ cancelled, path? }` | Manager+ |
| `sales.dashboard` | — | KPI block + recent + low stock | any (scoped) |
| `reports.summary` | range | summary metrics | Manager+ |
| `reports.payments` | range | method breakdown | Manager+ |
| `reports.topProducts` | range, limit | ranking | Manager+ |
| `reports.categories` | range | category split | Manager+ |
| `reports.timeseries` | range, bucket | points | Manager+ |
| `reports.cashiers` | range | per-cashier metrics | Manager+ |
| `reports.inventory` | — | stock snapshot | Manager+ |
| `reports.export` | report id + format CSV | file path | Manager+ |
| `settings.get` | — | typed settings | Admin (store subset: any) |
| `settings.update` | partial settings | settings; asserts logo file exists, deletes replaced/removed branding file | Admin |
| `settings.pickLogo` | — | `{ cancelled: true } \| { cancelled: false, imagePath: 'images/branding/logo.webp' }` | Admin |
| `receipt.export` | saleId, format `pdf`\|`png` | `{ cancelled: false, path }` \| `{ cancelled: true }` | any; same scope as `sales.get` |
| `receipt.showInFolder` | path returned by a previous `receipt.export` | `{ ok }` | any; rejects any other path |
| `backup.create` | — | folder path | Admin |
| `backup.restore` | folder path | `{ ok, restartRequired }` | Admin |
| `updates.status` | — | current `UpdateStatus` snapshot | Admin |
| `updates.check` | — | `UpdateStatus` after check | Admin |
| `updates.download` | — | `UpdateStatus` after download starts/completes | Admin |
| `updates.install` | — | `{ ok }`; closes and relaunches the app | Admin |
| `updates.openRelease` | — | `{ ok }`; opens the GitHub release page in the browser | Admin |

### 4.3 Guard pipeline

```
ipcMain.handle(channel, async (event, rawInput) => {
  try {
    assertTrustedSender(event)        // no remote frames
    const session = requireSession(channel)   // skip for public channels
    requireRole(channel, session.role)
    const input = schemaFor(channel).parse(rawInput)   // Zod
    const data  = await service(input, session)
    return { ok: true, data }
  } catch (e) {
    log.warn({ channel, code: toCode(e) })          // no secrets, no passwords
    return { ok: false, error: toPublicError(e) }
  }
})
```

`assertTrustedSender` compares the sender frame URL against the packaged renderer origin.

## 5. Business rules that live in main (not the UI)

1. Only an authenticated, active user may act; the session role is authoritative.
2. A sale recomputes pricing from server-side product snapshots and **rejects** any client-supplied
   total that differs from the canonical computation (`CART_STALE`).
3. Stock is re-checked inside the sale transaction; insufficient stock aborts the whole sale.
4. Receipt sequence is allocated inside the same transaction as the sale.
5. A void requires Manager/Admin, a non-empty reason, a non-voided sale, and restores stock for
   tracked products exactly once.
6. Inventory adjustments cannot drive stock below zero unless type is `CORRECTION` (which sets an
   absolute value, recorded as a delta).
7. The last active Admin cannot be deactivated or demoted; a user cannot deactivate themselves.
8. Discount above the cashier cap is rejected for `CASHIER` (`DISCOUNT_LIMIT`).
9. Archived products cannot be sold. If a cart contains a product archived or repriced since it was
   added, finalize fails with `CART_STALE` and names the affected items.
10. All sensitive actions append an audit row in the same transaction.
11. Update checks/download/install are Admin-only. Install is accepted only after an explicit
    confirmation from Settings while the cart is empty; main re-checks the role and downloaded state.
    macOS exposes status only and opens the release page instead of downloading/installing.

## 6. Money and pricing (canonical)

`src/shared/pricing.ts` — pure, fully unit-tested, imported by renderer and main.

```ts
type CartLine = { productId: string; quantity: number; unitPriceCentavos: number; discountCentavos?: number }
// lineTotal = unitPrice * quantity  (line discounts are not used in v1)

subtotal      = Σ lineTotal
discount      = type === 'PERCENT' ? roundHalfUp(subtotal * valueBp / 10000)
                                  : type === 'FIXED' ? min(valueCentavos, subtotal)
                                  : 0
taxableBase   = subtotal - discount
tax           = taxEnabled ? (pricesIncludeTax ? roundHalfUp(taxableBase - taxableBase/(1+rateBp/10000))
                                               : roundHalfUp(taxableBase * rateBp / 10000)) : 0
grandTotal    = pricesIncludeTax ? taxableBase : taxableBase + tax
```

- `rateBp` is basis points (12% → `1200`), so the tax rate itself is integer arithmetic.
- `roundHalfUp` is the **only** rounding point: `Math.floor(x + 0.5)` on non-negative integers.
- `grandTotal` must be ≥ 0. A fixed discount is clamped to `subtotal`; a percentage discount is
  validated to `0..10000` bp.
- Cash: `tendered ≥ grandTotal`; `change = tendered - grandTotal`.
- Parsing user input: strip `₱`, spaces, thousands separators; accept `.` or `,` decimal separator
  only when unambiguous; reject more than 2 decimals; return centavos or a field error.

**Worked example:** 2 × ₱120.00 + 1 × ₱45.50, 12% VAT exclusive, 5% discount.
subtotal 28550 → discount 1428 (1427.5 half-up) → base 27122 → tax 3255 (3254.64) → total 30377.

## 7. Transactions

`withTransaction(db, fn)` uses `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`.

**Finalize sale** — one transaction:
1. `BEGIN IMMEDIATE`
2. Lock-free read of each product (`SELECT … WHERE id IN …`); verify active, tracked stock.
3. Compute canonical totals; compare with client totals for display fields only.
4. Allocate receipt number (`INSERT OR IGNORE` day row, `UPDATE … SET last_seq = last_seq + 1 RETURNING`).
5. Insert `sales`, `sale_items` (snapshots).
6. For each tracked product: `UPDATE products SET stock_qty = stock_qty - q` and insert
   `inventory_movements(SALE, -q, before, after, sale_id)`.
7. Insert `audit_log('SALE_CREATED')`.
8. `COMMIT`. Return `saleId`, `receiptNo`, totals.

**Void sale** — one transaction: verify role/state, restore stock for tracked lines, insert
`VOID_RETURN` movements, set `status='VOIDED'`, `voided_by`, `void_reason`, `voided_at`, audit.
Idempotency: a second void attempt returns `SALE_ALREADY_VOIDED`.

**Adjust stock** — one transaction: read product, compute before/after, reject negative (except
`CORRECTION`), update balance, insert movement, audit.

## 8. Error model

| Code | HTTP-like meaning | Typical cause | UI behavior |
|---|---|---|---|
| `VALIDATION_ERROR` | 400 | Bad field | Inline field messages from `error.fields` |
| `AUTH_REQUIRED` | 401 | No session / locked | Redirect to login |
| `AUTH_INVALID_CREDENTIALS` | 401 | Wrong user/password | Shake + inline message, no user enumeration |
| `AUTH_LOCKED` | 423 | Too many failures | Show remaining lock time |
| `FORBIDDEN` | 403 | Role not allowed | Toast "You do not have permission…" |
| `NOT_FOUND` | 404 | Missing entity | Toast + refresh list |
| `CONFLICT` | 409 | Duplicate SKU/username, last-admin guard | Inline/toast |
| `INSUFFICIENT_STOCK` | 409 | Not enough stock | Highlight offending lines, block finalize |
| `CART_STALE` | 409 | Price/stock/active changed since add | Offer to refresh cart |
| `DISCOUNT_LIMIT` | 403 | Cashier above cap | Explain cap, suggest manager |
| `SALE_ALREADY_VOIDED` | 409 | Double void | Toast, refresh detail |
| `BACKUP_INVALID` | 422 | Bad restore source | Explain which check failed |
| `IO_ERROR` / `DB_ERROR` | 500 | Disk/SQLite failure | Generic message + log reference |

Messages are written for a cashier: *"Not enough stock for Iced Latte. Only 2 left."*
Technical detail goes to `logs/app.log` only.

## 9. Session, authentication, authorization

- Session object in main memory: `{ userId, username, fullName, role, loginAt, lastActivityAt }`.
  Never written to disk. App restart ⇒ login required.
- `lastActivityAt` is touched by any successful IPC call. An interval (default 60 s) checks idle time
  against `security.idleLockMinutes` (default 15); on expiry the session is cleared and all renderers
  are told to navigate to login.
- Passwords: `scrypt` (N=16384, r=8, p=1) with 16-byte random salt and 64-byte key, stored as
  `scrypt$16384$8$1$<saltB64>$<hashB64>`; compared with `timingSafeEqual`.
- Lockout: `security.lockoutAttempts` (default 5) within a rolling window; lockout lasts
  `security.lockoutSeconds` (default 60). Attempts recorded per user; unknown usernames are counted
  only in the audit log and still return `AUTH_INVALID_CREDENTIALS` after the same delay.
- First login with a temporary password forces a change (`must_change_password = 1`).
- Renderer also receives a `permissions` array derived from the constitution matrix, used **only**
  to hide/disable UI. It is never the enforcement point.

## 10. Settings

Typed keys with defaults, stored in a `settings` key/value table, cached in main after first read
and invalidated on update.

| Key | Type | Default |
|---|---|---|
| `store.name` | string | `"My Store"` |
| `store.address` | string | `""` |
| `store.contact` | string | `""` |
| `store.tin` | string | `""` |
| `store.logoPath` | string | `""` (empty = default `₱` mark; managed value `images/branding/logo.webp`) |
| `store.receiptFooter` | string | `"Thank you for your purchase!"` |
| `tax.enabled` | boolean | `true` |
| `tax.rateBp` | integer | `1200` (12%) |
| `tax.inclusive` | boolean | `false` |
| `pos.maxCashierDiscountPercent` | integer | `10` |
| `pos.lowStockThresholdDefault` | integer | `5` |
| `security.lockoutAttempts` | integer | `5` |
| `security.lockoutSeconds` | integer | `60` |
| `security.minPasswordLength` | integer | `8` |
| `security.idleLockMinutes` | integer | `15` |
| `app.schemaVersion` | integer | set by migrations |

## 11. Files and paths

| Path | Contents |
|---|---|
| `{userData}/pos.sqlite` (+ `-wal`, `-shm`) | Database |
| `{userData}/images/products/<uuid>.webp` | Imported product images (re-encoded WebP, longest side ≤ 2000 px) |
| `{userData}/images/products/thumbs/<uuid>.webp` | Thumbnails (300×300 cover-cropped WebP) |
| `{userData}/images/branding/logo.webp` | Store logo (single managed WebP file) |
| `{userData}/logs/app.log` | Rotating log (7 days) |
| `{userData}/backups/…` | Operator-created backup folders |
| `{userData}/exports/…` | CSV / PDF / PNG exports |

Product image validation: `png|jpg|jpeg|webp`, ≤ 5 MB, dimensions ≤ 6000 px, decoded and re-encoded
to WebP (prevents polyglot files), longest stored side ≤ 2000 px, thumbnail 300×300 cover-cropped.
Store logo validation: same content/magic-byte checks, ≤ 2 MB, ≤ 4000 px per side, re-encoded to a
single `images/branding/logo.webp` with an atomic replace; removal deletes that file. The database
stores only relative paths; the renderer loads them through the privileged
`pos-image://product|thumb/<uuid>.webp` and `pos-image://branding/logo.webp` schemes, never a
filesystem path or remote URL. The `pos-image://` handler is registered on both the default session and the hidden export
window's isolated in-memory `receipt-export` session (`session.fromPartition('receipt-export')`)
so the export window can load the same logo. The export session receives the same offline
request block and permission handlers as the default session, and keeps its 2× PNG zoom out of
the default session's persisted `per_host_zoom_levels`. On startup the main window resets its zoom
factor to 1 if a previous install left a persisted non-1 zoom level.

## 12. Receipt rendering

- One `ReceiptDocument` component renders the receipt for three consumers: live draft preview, final
  receipt (sale record), and the hidden export window. The same document — including its status
  row — is what a customer sees and what is written to a file.
- **Draft** shows `Pending` and `DRAFT`; a stored sale maps `COMPLETED → PAID` and `VOIDED →
  VOIDED`. A voided receipt also carries the reason, actor name and timestamp.
- The receipt is a plain scrollable panel in the right column; long carts scroll inside it while the
  totals stay pinned.
- Export opens a hidden `BrowserWindow` that loads `export.html` (a second Vite entry). The receipt
  DTO travels as base64url in the URL hash; the window signals `window.__receiptReady` after paint.
- **PDF**: the window is sized to the measured CSS height at 380 px wide and Chromium's
  `webContents.printToPDF` is used purely as a document converter (page size in inches, zero
  margins). No printer is enumerated or invoked and no print dialog is shown.
- **PNG**: the same window (in the isolated `receipt-export` session) is zoomed 2×, resized to
  760 DIP, re-measured and captured with `webContents.capturePage`, producing a 760 px-wide image.
  The zoom factor applies only to that in-memory session, so the main window is never zoomed and
  no zoom level is persisted across restarts.
- The target path always comes from the native save dialog. The renderer never supplies a path, and
  "Show in folder" only accepts a path the export service just wrote.

## 13. Logging and diagnostics

- Structured JSON lines: timestamp, level, channel, code, duration, userId (never password, never
  full card/reference payloads).
- Rotation at 2 MB, keep 7 files.
- A `Diagnostics` section in Settings shows app version, schema version, database path, size, and a
  "copy diagnostics" button (text only).

## 14. Testing strategy

| Layer | Tool | Coverage target |
|---|---|---|
| Pure logic (`pricing`, `money`, validators) | Vitest | 100% of branches; table-driven edge cases |
| Repositories/migrations | Vitest + in-memory SQLite | All migrations apply; constraints enforce |
| Services | Vitest + temp file DB | Sale atomicity, void idempotency, stock ledger, RBAC guards, discount cap |
| IPC guard | Vitest | Unauthenticated/unauthorized rejection, envelope shape |
| UI units | Vitest + Testing Library (only where logic is non-trivial) | Cart reducer, quantity controls |
| E2E | Playwright `_electron` | Login → sale → receipt → history → void → stock; role restrictions; lockout; backup/restore |

Every acceptance criterion in a feature spec must map to at least one test or a documented manual
check; the matrix lives in `specs/review/traceability.md`.

Test-only environment overrides (read in main only, never exposed to the renderer; production
behavior is unchanged): `POS_DB_PATH` selects the database file, `POS_IDLE_LOCK_MINUTES` shortens the
idle timer, `POS_USER_DATA` relocates `userData` for E2E isolation, `POS_E2E_IMAGE_PATH` and
`POS_E2E_LOGO_PATH` substitute fixtures for the native product-image and logo dialogs, and
`POS_E2E_RECEIPT_DIR` replaces the receipt save dialog with a deterministic directory so exports
can be asserted on disk.

## 15. Build and packaging

- `npm run dev` → electron-vite dev (main hot reload, renderer HMR).
- `npm run build` → typecheck + bundle main/preload/renderer.
- `npm run dist` → electron-builder: `dmg` + `zip` (macOS arm64/x64), `nsis` (Windows x64).
- `npm run publish` → electron-builder `--publish always` with `GH_TOKEN`, used by the release workflow.
- `asar: true`; no native addons are bundled (SQLite is built into Electron's Node runtime).
- Publish provider: GitHub Releases (`joon-ov/LocalPOS`); update metadata (`latest.yml`,
  `latest-mac.yml`) and blockmaps ship with each release.
- No code signing in v1. Windows NSIS works unsigned with SmartScreen warnings; macOS update is
  notify-only until a paid Developer ID/notarization path is approved (ADR-014).

## 16. Deferred architecture (documented, not built)

Multi-terminal sync, server mode, refunds, split tender, credit sales, barcode input from a keyboard
wedge, thermal printing, cloud backup. None may be added without a constitution amendment.

## 17. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification |
| 1.1 | 2026-12-10 | M2 implementation sync: `images.pickAndImport` result shape; `products.list` `includeArchived`; images re-encoded to WebP with stored longest side ≤ 2000 px and served via `pos-image://`; test-only environment overrides documented |
| 1.2 | 2026-12-14 | M5 implementation sync: `receipt.showInFolder` channel and scoped `receipt.export` result; Cashier own/current-day scope for `sales.get`; §12 documents the shared `ReceiptDocument`, hidden `export.html` window, PDF page sizing and 2× PNG capture; `POS_E2E_RECEIPT_DIR` added; status advanced to M0–M5 |
| 1.3 | 2026-12-15 | M6 implementation sync: `sales.list`/`sales.cashiers`/`sales.void`/`sales.exportCsv` channels; Cashier list/detail/export scoped to own current local day; void is Manager/Admin, typed `VOID`, atomic stock return + audit; CSV export uses save dialog and exported-path allowlist; status advanced to M0–M6 |
| 2.0 | 2026-12-21 | ADR-014 amendment: scoped GitHub Releases updater; `src/main/updater/**` is the sole network path; `updates.*` IPC channels and pushed status event; Windows NSIS full auto-update, macOS notify-only; GitHub Actions tagged release publishing |
| 2.1 | 2026-12-23 | Logo display sync: dedicated `images/branding/logo.webp` served via `pos-image://branding/logo.webp`; `settings.pickLogo` and `app.info.storeLogoPath` contracts; logo validation and cleanup on removal; `POS_E2E_LOGO_PATH` documented |
| 2.2 | 2026-12-24 | Export zoom isolation: hidden receipt window uses an isolated in-memory `receipt-export` session with its own `pos-image://` handler and offline rules; main window resets persisted non-1 zoom on startup |
