# Feature Specification Index

**Version:** 1.3 · Every system module has exactly one specification below.
Each specification follows the same template so it can be reviewed, tested and traced consistently.

## Template

1. Description and purpose
2. Scope (in / out)
3. Actors and permissions
4. Functional requirements (`FR-<MODULE>-NN`)
5. User interactions (flows)
6. Inputs (field, type, required, constraints)
7. Outputs (DTOs and side effects)
8. Validation rules (`VR-<MODULE>-NN`)
9. Error handling (condition → code → message → state)
10. Acceptance criteria (`AC-<MODULE>-NN`)
11. Out of scope
12. Open questions (`OQ-NN`)
13. Test notes
14. Changelog

## Modules

| # | Module | Requirement | Spec | FR | AC | Milestone | Status |
|---|---|---|---|---:|---:|---|---|
| 01 | Login & Authentication | R-01 | [01-login-authentication.md](01-login-authentication.md) | 17 | 13 | M1 | Implemented |
| 02 | Dashboard | R-02 | [02-dashboard.md](02-dashboard.md) | 10 | 9 | M7 | Proposed |
| 03 | Sales / POS Interface | R-03 | [03-sales-pos-interface.md](03-sales-pos-interface.md) | 39 | 22 | M4 | Implemented |
| 04 | Product Management | R-04 | [04-product-management.md](04-product-management.md) | 15 | 12 | M2 | Implemented |
| 05 | Inventory Management | R-05 | [05-inventory-management.md](05-inventory-management.md) | 16 | 13 | M3 | Implemented |
| 06 | Payment Management | R-06 | [06-payment-management.md](06-payment-management.md) | 14 | 11 | M5 | Implemented |
| 07 | Digital Receipt | R-07 | [07-digital-receipt.md](07-digital-receipt.md) | 17 | 12 | M5 | Implemented (history view M6) |
| 08 | Sales History | R-08 | [08-sales-history.md](08-sales-history.md) | 18 | 14 | M6 | Proposed |
| 09 | Reports & Analytics | R-09 | [09-reports-analytics.md](09-reports-analytics.md) | 17 | 13 | M7 | Proposed |
| 10 | User Management | R-10 | [10-user-management.md](10-user-management.md) | 15 | 12 | M8 | Proposed |
| 11 | System Settings | R-11 | [11-system-settings.md](11-system-settings.md) | 19 | 13 | M8 | Proposed |
| 12 | Application Updates | R-12 | [12-auto-update.md](12-auto-update.md) | 12 | 10 | M10 | Approved |
| 13 | Product Variants | R-13 | [13-product-variants.md](13-product-variants.md) | 20 | 11 | M11 | Approved 2026-12-25 |
| | **Total** | | | **229** | **165** | | |

## Supporting documents

| Document | Purpose |
|---|---|
| `specs/constitution.md` | Binding principles, permissions, definition of done |
| `specs/requirements.md` | Scope, module commitments, NFRs, assumptions |
| `specs/architecture.md` | Stack, process model, IPC, money, transactions, errors |
| `specs/database-design.md` | Schema, DDL, invariants, migrations, backup |
| `specs/ui-design.md` | Tokens, shell, **locked three-column Sales layout** |
| `specs/implementation-plan.md` | Milestones, gates, risks, estimates |
| `specs/review/phase-3-review.md` | Conflict analysis, compliance audit, approval questions |
| `specs/review/variants-amendment-proposal.md` | Written amendment proposal for proposed R-13 (Art. 9) |
| `specs/review/traceability.md` | Requirement → criterion → test matrix |

## Status legend

- **Proposed** — written, awaiting Phase 3 approval.
- **Approved** — review signed off; implementation may start.
- **In progress** — implementation started; spec frozen except for approved changes.
- **Verified** — all acceptance criteria pass and are traced to tests.
- **Changed** — an approved change was applied; changelog updated.

## Change policy

A behavioral change requires updating the spec's version, changelog and (if applicable) the
traceability matrix in the same change set. Changes to locked requirements (constitution Article 2,
the Sales layout, the permission matrix) require major-version approval.

## Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial module index. |
| 1.1 | 2026-12-21 | Added approved module R-12 (Application Updates) after ADR-014. |
| 1.2 | 2026-12-24 | Added proposed module R-13 (Product Variants) and the Art. 9 amendment proposal link. Pending approval; no approved behavior change. |
| 1.3 | 2026-12-25 | R-13 approved with OQ-42…OQ-49 resolved; M11 scheduled. |
