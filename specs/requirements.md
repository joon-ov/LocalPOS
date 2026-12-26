# Requirements — POS System

**Version:** 1.3 (R-13 amendment approved 2026-12-25) · **Status:** Approved with scoped updater exception · **Companion:** `constitution.md`

---

## 1. Product vision

A cashier opens the app, logs in, and immediately sees a three-column sales screen: products on the
left, the cart in the middle, and a live digital receipt on the right. They add items, adjust
quantities, optionally apply a discount, choose a payment method, and finalize. Stock drops, the
receipt becomes final, and the sale appears in history and reports. An owner can add products,
receive stock, fix a mistake with a void, review the day's numbers, and manage staff accounts —
entirely offline, entirely through the interface.

**Success looks like:** a two-item sale can be completed in under 15 seconds by a first-time cashier;
every peso on screen reconciles exactly with the stored record; and no operation ever requires
hardware.

## 2. Users

| Persona | Role | Needs |
|---|---|---|
| **Cashier** | `CASHIER` | Speed, large targets, clear totals, minimal clicks, no clutter |
| **Store manager** | `MANAGER` | Stock accuracy, product upkeep, oversight, voids, reports |
| **Owner / administrator** | `ADMIN` | User accounts, tax and store settings, backups, full access |

One person may hold any role; only one session is active at a time on the workstation.

## 3. Scope

### 3.1 In scope (v1)

1. Login and authentication with local accounts, roles, lockout, and idle lock.
2. Dashboard with today's KPIs, low-stock alerts and recent sales.
3. Sales / POS interface — the locked three-column layout.
4. Product management with categories, images, prices and stock status.
5. Inventory management with an append-only movement ledger and manual adjustments.
6. Payment management — manual recording of Cash, GCash, Maya, Card.
7. Digital receipt, previewed live and retrievable from history.
8. Sales history with filters, detail view and manager void.
9. Reports and analytics with charts, date ranges and CSV export.
10. User management (Admin).
11. System settings — store profile, tax, discount cap, receipt footer, security, backup/restore.

### 3.2 Explicitly out of scope

- Hardware of any kind (scanners, printers, drawers, terminals, scales, customer displays).
- Payment gateways, e-wallet APIs, card authorization, QR generation/scanning.
- Network sync, cloud backup, multi-terminal, remote access.
- Customer accounts, loyalty points, gift cards, layaway.
- Purchase orders, suppliers, receiving workflows beyond a simple stock-in adjustment.
- Refunds with money returned; only **voids** in v1.
- Split payments, installment payments, credit/utang ledger.
- BIR-accredited receipt formatting or tax filing outputs.
- Multi-currency, multi-branch, multi-warehouse.
- Employee time clock, scheduling, payroll.

## 4. Mandatory constraints (restated)

| # | Constraint |
|---|---|
| C-01 | All interaction is graphical; no CLI, script or remote control surface |
| C-02 | No hardware communication of any kind |
| C-03 | Payments are recorded manually; nothing is processed |
| C-04 | Receipts are displayed digitally; export writes a file and never prints |
| C-05 | Fully offline at runtime; no telemetry or auto-update |
| C-06 | Single workstation, single active session |
| C-07 | The Sales screen keeps the approved three-column layout |
| C-08 | Teal-green and white theme, rounded controls, clean typography |

## 5. Module requirements

Each module has a dedicated feature specification in `specs/features/`. This section states the
module's commitments; the feature spec states the testable detail.

### R-01 — Login and Authentication

- Username + password login against locally stored, hashed credentials.
- First run offers guided creation of the initial Admin account (no shipped default password).
- Failed attempts are counted; the account locks after a configurable number of failures.
- Inactive accounts cannot log in.
- Idle lock returns to the login screen after a configurable period, preserving nothing sensitive.
- Users can change their own password (requires current password).
- All login outcomes are audited.

### R-02 — Dashboard

- Cards: today's gross sales, transaction count, average sale value, items sold.
- Counts: low-stock products, out-of-stock products.
- Recent sales list (last 8) with receipt access.
- Low-stock list with direct link to inventory.
- Scope follows role: Cashier sees their own day; Manager/Admin see store-wide.

### R-03 — Sales / POS Interface

- Locked three-column layout: Product Grid | Shopping Cart | Receipt Preview.
- Product cards show image, name, price, category; category chips and search filter the grid.
- Cart supports add, increment, decrement, direct quantity edit, remove, and clear.
- Cart shows line totals, subtotal, discount, tax, grand total.
- Payment section sits **below the cart** with Cash, GCash, Maya, Card.
- Finalize writes the sale atomically and decrements tracked stock.
- The receipt preview updates live before finalize and is final after.
- Insufficient stock blocks the sale with a specific message.
- Cash requires tendered amount ≥ total; change is computed and shown.

### R-04 — Product Management

- List/search/filter products; active/archived views; category management.
- Create and edit: name, SKU, category, price, cost (optional), image, low-stock threshold,
  inventory tracking flag, active status.
- Unique SKU; positive price; non-negative stock and threshold.
- Image import with type/size validation and thumbnail generation.
- Archive instead of delete; hard delete only when unreferenced (Admin).

### R-05 — Inventory Management

- Stock visible per product with low-stock/out-of-stock states.
- Every change recorded as a movement with type, delta, before/after, actor, reason, timestamp.
- Manual adjustments: stock in, stock out, correction — with mandatory reason.
- Sale movements and void returns are system-generated and read-only.
- Ledger filterable by product, type and date; export optional (CSV).

### R-06 — Payment Management

- Four manual methods: Cash, GCash, Maya, Credit/Debit Card.
- Cash: tendered amount and computed change; tendered cannot be less than total.
- GCash/Maya/Card: optional reference number (max 40 chars), recorded verbatim.
- Payment method and status appear on the receipt and in sales history.
- Store-wide payment method breakdown in reports.
- No gateway, no validation of reference formats beyond length/characters.

### R-07 — Digital Receipt

- Live preview during the sale; final receipt after completion.
- Contains: store name/address/contact/TIN, receipt number, date/time, cashier, line items with
  quantity and unit price, subtotal, discount, tax, grand total, payment method, payment status,
  amount tendered and change (cash), reference number (when provided), configurable footer.
- Renders from immutable snapshots.
- Retrievable from sales history; optional save as PDF/PNG via file export only.
- Must fit a narrow column on screen and remain readable.

### R-08 — Sales History

- Reverse-chronological list with receipt number, date/time, cashier, items, total, method, status.
- Filters: date range, cashier, payment method, status, receipt search.
- Detail view of any sale with its receipt.
- Void (Manager/Admin): confirmation with reason, stock restored, status set to `VOIDED`,
  audit entry written. Voided sales remain visible and excluded from revenue totals.
- Cashier sees only their own sales for the current day.

### R-09 — Reports and Analytics

- Date ranges: today, yesterday, last 7 days, this month, custom.
- Sales summary: gross, net of voids, discounts, tax, transaction count, average sale.
- Payment method breakdown.
- Top products by quantity and revenue.
- Sales by category.
- Sales over time (hourly for a single day, daily otherwise).
- Cashier performance (Manager/Admin).
- Inventory snapshot: low stock and stock value at cost.
- CSV export of the visible report.

### R-10 — User Management (Admin)

- List/search users with role, status, last login.
- Create user: full name, username, role, temporary password; must change at first login.
- Edit name/role; reset password; activate/deactivate.
- Guards: cannot modify self destructively; cannot remove the last active Admin; usernames unique
  and case-insensitive.
- No hard delete of users who have activity.

### R-11 — System Settings (Admin)

- Store profile: name, address, contact, TIN, logo.
- Tax: enabled/disabled, rate (default 12%), prices-include-tax toggle.
- Discount cap for cashiers (default 10%).
- Receipt footer text.
- Security: lockout threshold/duration, minimum password length, idle-lock minutes.
- Data: create backup, restore from backup (with confirmation and automatic safety copy),
  database location display.
- About: version, schema version, storage usage.

### R-12 — Application Updates (Admin)

- Packaged startup checks the public GitHub Releases feed once; no other automatic network traffic.
- Admin-only status, manual check, download, install, and release-page actions over typed IPC.
- Windows NSIS: download with progress and explicit `Restart to install` confirmation from Settings
  with an empty cart.
- macOS: status and release-page link only; no in-app download/install until signing is approved.
- Dev builds report `unavailable`; no update traffic leaves a development session.

### R-13 — Product Variants *(approved 2026-12-25; M11)*

- Group one item's sellable options (e.g. Small / Medium / Large) under a shared name, category and
  default image, with one named option axis.
- Each variant is an individually SKU'd, priced, costed and stock-tracked product row with its own
  append-only ledger; sale lines snapshot the `<group> (<variant>)` name and variant SKU.
- Cashiers sell variants using the unchanged three-column Sales layout; Managers/Admins create,
  edit, archive and restore groups and variants under the unchanged permission matrix.
- Forward-only migration adds `product_groups` and nullable columns on `products`; existing rows,
  sales, receipts and movements are not rewritten.
- Full behavior, validation and open questions OQ-42…OQ-49:
  `specs/features/13-product-variants.md` and `specs/review/variants-amendment-proposal.md`.

## 6. Cross-cutting requirements

| # | Requirement |
|---|---|
| X-01 | **Money** is integer centavos everywhere; displayed as `₱#,##0.00`; parsed from cashier input accepting `1234.5`, `1,234.50`, `₱1234`. |
| X-02 | **Pricing order is fixed:** line totals from snapshots → subtotal → discount (percent or fixed, capped by settings) → taxable base = subtotal − discount → tax → grand total. |
| X-03 | **Receipt numbers** are `INV-YYYYMMDD-NNNN`, sequential per local calendar day, allocated inside the sale transaction; gaps are not reused. |
| X-04 | **Timestamps** stored UTC, displayed local; receipts show local date and time to the minute. |
| X-05 | **Roles** per the constitution matrix; unauthorized IPC calls are rejected in main. |
| X-06 | **Audit** records actor, action, entity, before/after or details, timestamp, for sensitive operations. |
| X-07 | **Errors** are human-readable, actionable, non-technical; details go to the app log only. |
| X-08 | **Empty, loading, and error states** exist for every list and panel. |
| X-09 | **Destructive actions** (void, restore, deactivate, delete) require explicit confirmation. |
| X-10 | **Keyboard**: search focus on `F2`, payment section focus on `F4`, close dialogs on `Esc`. (Proposed; see OQ-12.) |

## 7. Non-functional requirements

| ID | Requirement | Target |
|---|---|---|
| NFR-01 | Add-to-cart responsiveness | ≤ 50 ms perceived, no full grid re-render |
| NFR-02 | Sale finalization | ≤ 300 ms on the reference workstation for a 50-line sale |
| NFR-03 | Cold start to login | ≤ 3 s |
| NFR-04 | Dashboard/report query (30 days, 20k sales) | ≤ 500 ms |
| NFR-05 | Data volume v1 | 100k sales, 5k products, 50 users without degradation |
| NFR-06 | Crash safety | Kill the process mid-sale; database reopens consistent, no partial sale |
| NFR-07 | Durability | WAL mode; backup produces a consistent copy |
| NFR-08 | Security | Scrypt password hashing; sandboxed renderer; no plaintext secrets; idle lock |
| NFR-09 | Accessibility | ≥ 4.5:1 text contrast; visible focus rings; keyboard reachable; no color-only status |
| NFR-10 | Usability | Cashier completes a 2-item cash sale in ≤ 15 s after training |
| NFR-11 | Maintainability | Modular services; strict TypeScript; no `any` in public contracts |
| NFR-12 | Portability | macOS + Windows packaging; database in `userData` |
| NFR-13 | Localization | English UI, `PHP` currency, 12-hour time with AM/PM (proposed, OQ-13) |
| NFR-14 | Logging | Rotating local log, 7 days, no sensitive payloads (no passwords) |
| NFR-15 | Update hosting cost | Zero paid services: public GitHub Releases + GitHub Actions + open-source updater only |

## 8. Operational requirements

- **First run:** explain the app, create the Admin account, optionally load demo data (clearly
  labeled, removable), then open the Dashboard.
- **Startup:** run migrations, verify schema version, open the window, show login.
- **Backup:** single action creates a timestamped backup folder containing a consistent copy of the
  database and the images directory (no archive-format dependency); restore validates the folder and
  safety-copies the current database first.
- **Schema upgrade:** automatic on launch, with a pre-migration backup.
- **Uninstall/data:** removing the app does not silently delete the database; the user is told where
  it lives.

## 9. Assumptions

| # | Assumption | If wrong |
|---|---|---|
| A-01 | One workstation, one active user, no concurrent terminals | Architecture would need a server/multi-client design (out of scope) |
| A-02 | Products are sold as whole units (no weighed goods) | Quantity model must support decimals |
| A-03 | One tax rate applies to all products | Per-product tax classes required |
| A-04 | Prices are tax-exclusive by default | Config toggle already exists |
| A-05 | Sales are final, corrected only by void | Refund workflow required |
| A-06 | Store info and logo are provided by the owner | Placeholder "My Store" used until set |
| A-07 | English-language operation | i18n layer required |
| A-08 | Cashier discounts are an allowed, capped action | Cap could be set to 0% |

## 10. Open questions

Fourteen decisions need confirmation before or during implementation. The full list, with proposed
defaults, impact and the milestone that would be blocked, is in
[`specs/review/phase-3-review.md §5`](review/phase-3-review.md). Summary of the ones that most affect
behavior:

- **OQ-01** Reference image for the Sales layout is missing — **placeholders will be used for now** (2026-12-09); the real image can be added later for visual reconciliation only.
- **OQ-02** Tax model: exclusive 12% VAT (proposed) vs inclusive.
- **OQ-03** Split payments — proposed out of scope for v1.
- **OQ-04** Unpaid/credit sales — proposed out of scope for v1.
- **OQ-05** Discount approval: cap-only (proposed) vs manager override dialog.
- **OQ-06** Refunds — proposed out of scope; void only.
- **OQ-UP-01** Periodic re-check while the app stays open — deferred; v1 checks once at packaged startup and on Admin action.
- **OQ-UP-02** macOS full in-app install — deferred until an Apple Developer ID/notarization budget is approved.
- **OQ-UP-03** Staged/forced rollouts — out of scope; every published latest release is offered.
- **OQ-42…OQ-49** Product variant handling — **resolved 2026-12-25** in
  `specs/features/13-product-variants.md §12`: one card per variant (one-click add), independent
  per-variant stock/ledger, one named option axis, one Inventory row per variant, variant-level
  reports, ≤ 20 variants with group image + optional override, ≥ 2 on create and empty groups
  allowed.

## 11. Traceability

| Module | Requirement | Feature spec |
|---|---|---|
| Login & Authentication | R-01 | `features/01-login-authentication.md` |
| Dashboard | R-02 | `features/02-dashboard.md` |
| Sales / POS | R-03 | `features/03-sales-pos-interface.md` |
| Product Management | R-04 | `features/04-product-management.md` |
| Inventory Management | R-05 | `features/05-inventory-management.md` |
| Payment Management | R-06 | `features/06-payment-management.md` |
| Digital Receipt | R-07 | `features/07-digital-receipt.md` |
| Sales History | R-08 | `features/08-sales-history.md` |
| Reports & Analytics | R-09 | `features/09-reports-analytics.md` |
| User Management | R-10 | `features/10-user-management.md` |
| System Settings | R-11 | `features/11-system-settings.md` |
| Application Updates | R-12 | `features/12-auto-update.md` |
| Product Variants | R-13 | `features/13-product-variants.md` |

The full requirement → acceptance-criterion matrix is in `specs/review/traceability.md`.

## 12. Sign-off

| Item | Decision | Date |
|---|---|---|
| Scope (§3) | ☐ Approved ☐ Changes requested | |
| Constraints (§4) | ☐ Approved ☐ Changes requested | |
| Module requirements (§5) | ☐ Approved ☐ Changes requested | |
| NFRs (§7) | ☐ Approved ☐ Changes requested | |
| Open questions (§10) | ☐ Defaults accepted ☐ Answers attached | |

---

**Changelog**

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial requirements set for review |
| 1.1 | 2026-12-21 | Approved R-12 amendment (ADR-014): zero-cost GitHub Releases updater; Windows auto-update, macOS notify-only; NFR-15 added |
| 1.2 | 2026-12-24 | Proposed R-13 (Product Variants) module commitment and OQ-42…OQ-49 pointer. Pending owner approval; approved v1 scope unchanged. |
| 1.3 | 2026-12-25 | Approved R-13 amendment (M11) with OQ-42…OQ-49 resolved; no change to Art. 2, locked Sales layout or permission matrix. |
