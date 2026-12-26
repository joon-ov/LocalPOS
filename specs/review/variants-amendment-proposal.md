# Amendment Proposal — Product Variants (R-13)

**Date:** 2026-12-24 · **Approved:** 2026-12-25 by the project owner
**Status:** **Approved (Art. 9 amendment; no constitution text change)**
**Authority:** `constitution.md` Art. 7 (change control) and Art. 9 (amendment)
**Approved spec:** `specs/features/13-product-variants.md` 1.1 · **ADR:** `docs/02-decisions.md` ADR-015

## 1. What changes

| Document | Proposed change | Version impact |
|---|---|---|
| `specs/features/13-product-variants.md` | New module R-13, proposed behavior, validation, ACs and OQ-42…OQ-49 | 1.0 (proposed) |
| `specs/features/00-feature-index.md` | Add R-13 row marked Proposed | minor bump |
| `specs/requirements.md` | Add R-13 module commitment marked pending approval; link OQ-42 | minor bump |
| `specs/database-design.md` | Add proposed `product_groups` table, `products` columns and migration `003` note | minor bump |
| `specs/implementation-plan.md` | Add M11 proposal for R-13 once approved; keep deferred until then | minor bump |
| `specs/features/04-product-management.md` | OQ-42 linked to R-13; §2/§11 out-of-scope wording lifted only after approval | minor bump |
| `specs/constitution.md` | **No text change required** if OQ-43 and OQ-44 keep the locked layout and existing data rules; a major-version amendment is required only if an approved decision changes Article 2, the Sales layout, or the permission matrix | none (major only if locked rules change) |

### Affected constitution articles

- **Art. 3.1 / 3.2** — specification is the source of truth; every material variant decision is
  recorded as an Open Question rather than invented.
- **Art. 3.3 / 3.4 / 3.6** — integer centavos, single-transaction writes, append-only ledger: all
  preserved unchanged (each variant is a `products` row with its own ledger).
- **Art. 5.2 / 5.3** — archive instead of delete, snapshot on sale: preserved unchanged.
- **Art. 4 (permission matrix) and `ui-design.md §6` (locked three-column Sales layout)**:
  **unchanged** by this proposal. Any approved decision that would alter them (for example a new
  role or a separate variant column/drawer on the Sales screen) requires a **major** constitution
  amendment before implementation.

## 2. Impact on existing data and installs

- One forward-only migration `003_product_variant_groups.sql` creates `product_groups` and adds
  three **nullable** columns to `products` (`group_id`, `variant_label`, `variant_position`).
- **No existing row is rewritten, merged or deleted.** All current products keep
  `group_id IS NULL` and behave exactly as before.
- Existing `sale_items` snapshots and `inventory_movements` rows are untouched; voids, receipts,
  PDF/PNG exports, reports, search and backups continue to work without change.
- Startup migration runs after the existing pre-migration backup (database-design §8), so rollback
  is backup-and-restore per ADR-011.
- New typed IPC channels are additive; no existing channel contract breaks.
- No new runtime dependency, no hardware access, no POS network traffic, no printing.

## 3. Decisions requested from the owner

Resolve the open questions in `specs/features/13-product-variants.md §12` before approval:

| ID | Decision | Proposed default |
|---|---|---|
| OQ-42 | How to handle products sold in different sizes | Named variant groups (R-13) |
| OQ-43 | Variant presentation inside the locked Sales grid | One card per variant, one-click add |
| OQ-44 | Independent vs shared stock across variants | Independent per-variant stock and ledger |
| OQ-45 | One named option axis vs multi-axis matrix | One axis per group (Size / Color / Flavor) |
| OQ-46 | Inventory view and group stock roll-up | One row per variant, labelled with group + option |
| OQ-47 | Reports at variant or group level | Variant-level, no SQL change |
| OQ-48 | Max variants per group and image inheritance | ≤ 20; group image with optional override |
| OQ-49 | Minimum variants and empty-group lifecycle | ≥ 2 on create; groups may be emptied by archiving |

## 4. Approval record

- [x] Owner answered OQ-42…OQ-49 on 2026-12-25 and approved
      `specs/features/13-product-variants.md` 1.1 (all proposed defaults selected).
- [x] Owner approved ADR-015 and the affected-doc table in §1.
- [x] Confirmed no locked requirement is changed: Art. 2, the Sales layout and the permission
      matrix are untouched; **no major-version amendment required** and `constitution.md` 2.0
      remains in force.
- [x] Affected spec versions/changelogs updated, M11 added to `implementation-plan.md`, and
      `specs/review/traceability.md` seeded with R-13 criteria.
- [ ] Implement R-13 one module at a time under the normal test gates (M11 in progress).
