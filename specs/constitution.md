# Constitution — POS System

**Version:** 2.0 (approved amendment 2026-12-21)
**Status:** Approved amendment — offline POS with one scoped updater exception (ADR-014)
**Authority:** This document outranks every other document in the repository. Where any spec,
plan, or line of code conflicts with it, this document wins and the conflict must be resolved before
merge.

---

## Article 1 — Purpose

The system is a **GUI-based Point-of-Sale application** for a single retail workstation. It records
sales, manages products and stock, takes **manually recorded** payments, presents **digital**
receipts, and reports on sales. It exists to be fast, legible and dependable for a cashier during a
queue, and trustworthy for an owner at the end of the day.

## Article 2 — Non-negotiable constraints

These are not features to be negotiated per milestone. They are the identity of the product.

**2.1 GUI-only operation.** Every operation — including login, sale finalization, inventory
adjustment, user administration, settings and reports — is performed through the graphical interface.
There is no CLI mode, no hidden scripting surface, and no remote administration.

**2.2 No hardware integration.** The application must never:
- read from a barcode scanner, camera scanner, or any HID/serial/USB input device other than the
  keyboard and mouse;
- talk to a receipt printer, label printer, cash drawer, or card terminal;
- implement ESC/POS, OPOS, or any device protocol;
- open sockets, serial ports, or USB endpoints for peripherals;
- process a payment through any external gateway.

**2.3 Manual payments only.** `CASH`, `GCASH`, `MAYA`, `CARD` are *labels for how the customer paid*.
The cashier records the method. The application performs no authorization, capture, or verification.
Any reference number is typed by the cashier and is informational.

**2.4 Digital receipts only.** A receipt is a screen inside the application, rendered from stored
sale data. Optional document export (PDF/PNG) writes a file; it must never invoke a print dialog,
printer driver, or spooler.

**2.5 Offline for POS operations; one updater exception.** Zero network requests during sales,
inventory, authentication, reports, backup, or any other POS workflow. No telemetry, no analytics,
no remote fonts or CDNs. All assets ship with the app. The only permitted outbound traffic is the
update check/download implemented by `src/main/updater/**` against the GitHub Releases feed declared
in `electron-builder.yml`. It runs once at packaged startup and only on explicit Admin action after
that; the renderer session remains network-blocked.

**2.6 Single workstation.** One database file, one running instance, one active session at a time.
Multi-terminal synchronization is out of scope.

## Article 3 — Governing principles

**3.1 Specification is the source of truth.** Behavior is defined in `specs/`. Code follows specs,
not the reverse. Undocumented behavior is a defect.

**3.2 No invented requirements.** If the spec is silent on something material, the implementer
records an Open Question and stops at the boundary. Proposed defaults may be implemented only when
the reviewer has approved them.

**3.3 Exact money.** Money is an integer number of centavos end to end. Floats are banned from
pricing, storage and IPC. Rounding occurs once, at percentage/tax computation, half-up.

**3.4 Data integrity over convenience.** A sale is written in a single transaction: sale row, line
items, inventory movements, stock balances. Partial writes are impossible.

**3.5 Sales history is immutable.** Completed sales are never edited or deleted. A mistake is
corrected by a **void**, which preserves the original record, restores stock, and is attributed to
the user who voided it.

**3.6 Append-only stock ledger.** Every stock change is an `inventory_movements` row. The product's
`stock_qty` is a running balance that must always equal the sum of its movements (verified by test).

**3.7 Least privilege.** Cashiers sell. Managers manage stock, products, voids and reports. Admins
manage users and system settings. The UI hides what a role cannot do, and **the main process
re-checks permission** — hiding a button is not authorization.

**3.8 Least dependency.** A new runtime dependency requires justification in
`docs/01-technology-stack.md`. No library may perform network I/O or device access, except the
approved updater dependency confined to `src/main/updater/**` and used only for the Article 2.5
exception.

**3.9 Legibility first.** The POS screen is used under time pressure: large tap/click targets
(≥ 40 px), high contrast, unambiguous totals, and no destructive action without confirmation.

**3.10 Documentation stays synchronized.** A behavior change and its spec change ship together, with
the spec version and changelog updated.

## Article 4 — Roles and permissions

Three fixed roles. Roles are assigned by an Admin; a user has exactly one role.

| Capability | Cashier | Manager | Admin |
|---|:--:|:--:|:--:|
| Log in / log out / change own password | ✅ | ✅ | ✅ |
| Open Sales screen and complete a sale | ✅ | ✅ | ✅ |
| Apply a discount within the configured cap | ✅ | ✅ | ✅ |
| Apply a discount above the cap | ❌ | ✅ | ✅ |
| View receipt of own sales | ✅ | ✅ | ✅ |
| View any receipt | ❌ | ✅ | ✅ |
| View sales history — own, current day | ✅ | ✅ | ✅ |
| View sales history — all users, any date | ❌ | ✅ | ✅ |
| Void a sale | ❌ | ✅ | ✅ |
| View Dashboard KPIs | ✅ (own day) | ✅ | ✅ |
| View Reports and export | ❌ | ✅ | ✅ |
| Add / edit / archive products and categories | ❌ | ✅ | ✅ |
| Permanently delete an unused archived product | ❌ | ❌ | ✅ |
| View inventory and movements | ❌ | ✅ | ✅ |
| Adjust inventory | ❌ | ✅ | ✅ |
| Manage users (create, edit, reset password, deactivate) | ❌ | ❌ | ✅ |
| Edit store settings, tax, receipt footer | ❌ | ❌ | ✅ |
| Backup / restore database | ❌ | ❌ | ✅ |

Rules that follow from the table:
- A user cannot deactivate or delete their own account.
- The last active Admin cannot be deactivated, demoted, or deleted.
- Cashier discounts are capped by `pos.max_cashier_discount_percent` (default **10%**); the cap
  applies to percentage discounts and to fixed discounts expressed as a share of the subtotal.
  Anything above the cap is rejected for Cashiers, not silently reduced.

## Article 5 — Data rules

5.1 **Never delete a sale.** Sales are voided, never removed.
5.2 **Never hard-delete a referenced product.** Archive (`is_active = 0`). Hard delete only when the
product has no sale lines and no inventory movements, and only by an Admin.
5.3 **Snapshot on sale.** Product name, SKU and unit price are copied onto each sale line. Receipts
render from snapshots, so later edits never rewrite history.
5.4 **Users are deactivated, not deleted.** Their sales and audit trail must remain attributable.
5.5 **Sensitive changes are audited.** Logins (success/failure), voids, inventory adjustments, user
and settings changes, backups and restores.
5.6 **No secrets in the database in plaintext.** Passwords use scrypt with per-user salt. Sessions
are in-memory only.
5.7 **Timestamps are stored in UTC** (ISO-8601 text) and rendered in the workstation's local time.
5.8 **Images are imported, not linked.** Files are copied into application data and referenced by a
relative path.

## Article 6 — Definition of Done

A feature is complete only when **all** of the following hold:

1. Every acceptance criterion in its feature spec passes, demonstrated by a test or a recorded check.
2. Input validation is enforced in **both** renderer and main process.
3. Every specified error path produces the specified message and leaves data consistent.
4. Database writes are transactional where the spec requires atomicity.
5. No hardware integration, POS network call, or dependency outside the approved stack was
   introduced; the only network path is the Article 2.5 updater exception.
6. The UI matches `specs/ui-design.md` tokens and layout, including empty, loading and error states.
7. `npm run typecheck`, `npm run lint`, `npm test` pass; relevant E2E tests pass.
8. The feature spec is updated if approved behavior changed, and its changelog records it.
9. No acceptance criterion is marked complete while failing. Partial work is reported as partial.

## Article 7 — Change control

- Specs carry a version and a changelog. Any behavioral change bumps the **minor** version; a change
  to a locked requirement (Article 2, the Sales layout, the permission matrix) bumps the **major**
  version and requires explicit approval.
- An approved change is applied to the spec **before or with** the code.
- Architectural choices are recorded as ADRs in `docs/02-decisions.md`. Superseding an ADR adds a new
  one; it never rewrites history.
- Database changes ship as a new forward-only migration; applied migrations are never edited.

## Article 8 — Compliance audit (run at the end of every milestone)

- [ ] No new dependency performs network I/O or device access, except the approved updater backend
  under `src/main/updater/**`.
- [ ] No code path opens a printer, scanner, drawer, or payment gateway.
- [ ] No `fetch`, `axios`, `net`, `dgram`, `serialport`, or remote URL in renderer or main, except
  the scoped updater backend in `src/main/updater/**` (ADR-014).
- [ ] Payment methods are recorded, never processed.
- [ ] Receipts render from stored snapshots; export never prints.
- [ ] Sales cannot be edited or deleted; voids are attributed and restore stock.
- [ ] Money is integer centavos throughout; no float arithmetic touches currency.
- [ ] Permissions enforced in main, not merely hidden in the UI.
- [ ] The three-column Sales layout is unchanged.

## Article 9 — Amendment

Amendments require: a written proposal, the affected articles and features, the impact on existing
data, and reviewer approval. Until approved, the current text governs.

## 10. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial constitution for Phase 3 review. |
| 2.0 | 2026-12-21 | Approved amendment: Article 2.5 gains a scoped GitHub Releases updater exception; ADR-012 superseded by ADR-014; new module R-12. No change to the Sales layout or permission matrix. |
