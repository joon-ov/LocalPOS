# M11 Report — Product Variants (R-13, ADR-015)

**Date:** 2026-12-26  
**Status:** Complete (all AC-VAR-01…11 verified)

## Delivered

- **Approved specs and governance (2026-12-25):** `specs/features/13-product-variants.md` 1.2,
  `specs/review/variants-amendment-proposal.md` (Art. 9 amendment approved with no constitution
  text change), `docs/02-decisions.md` ADR-015, `specs/requirements.md` 1.3,
  `specs/features/00-feature-index.md` 1.3, `specs/database-design.md` 1.2,
  `specs/implementation-plan.md` 1.6, `specs/review/traceability.md` 1.8, `CHANGELOG.md`.
- **Forward-only migration:** `database/migrations/003_product_variant_groups.sql` adds
  `product_groups`, nullable `products.group_id` / `variant_label` / `variant_position`, unique
  indexes and the group/label null-pairing trigger; `src/main/db/migrate.ts` advances to version 3.
  No existing rows, receipts or snapshots are rewritten.
- **Main-process service and IPC:** `src/main/services/group.service.ts`,
  `src/main/ipc/groups.ts`, `src/shared/variants.ts`, `src/shared/schemas.ts`,
  `src/shared/types.ts`, `src/main/ipc/index.ts`, `src/main/ipc/context.ts`,
  `src/main/services/product.service.ts`, `src/main/index.ts`, `src/preload/index.ts`,
  `src/renderer/lib/api.ts`.
  - One transaction writes the group, all variant rows, `INITIAL` movements and audit rows.
  - Zod validates shape in main; the service enforces global SKU and case-insensitive per-group
    label uniqueness with `CONFLICT` messages and `variants.<index>.*` field paths.
  - `groups.list/get/create/update/archive/restore/delete` and
    `variant.create/update/archive/restore` follow the unchanged permission matrix (writes
    MANAGER_PLUS, `groups.delete` ADMIN only, reads authenticated).
  - Group image is inherited by variants unless overridden; direct `products.update` on variants
    and per-variant category overrides are rejected.
- **Renderer UI:** `ProductsScreen.tsx` groups panel with **New product group**, archive/restore/
  delete and variant rows; `GroupFormModal.tsx` creates/edits groups and variants (≥ 2 on creation,
  ≤ 20 total); `ProductFormModal.tsx` variant edit mode; `ProductGrid.tsx` one card per variant
  labelled `<group> · <label>` with one-click add in the locked three-column Sales layout.
- **Tests:** `tests/unit/variants.test.ts` (6), `tests/integration/variants.test.ts` (12),
  `tests/e2e/variants.spec.ts` (1), plus updates to migration/IPC/catalog/inventory tests and
  exact-name selectors in existing E2E specs for the new **New product group** button.

## Resolved OQs (2026-12-25)

OQ-42…OQ-49 resolved in `specs/features/13-product-variants.md §12`: named variant groups, one
card per variant in the locked grid, independent per-variant stock and ledger, one named option
axis, one Inventory row per variant, variant-level reports, ≤ 20 variants with group image plus
optional override, ≥ 2 variants on creation, and empty groups permitted.

## Verification

Passed on 2026-12-26 (all five gates green):

- `npm run typecheck`
- `npm run lint`
- `npm test` (27 files, 329 tests)
- `npm run test:e2e` (23 tests, including `tests/e2e/variants.spec.ts`)
- `npm run build`

`tests/e2e/variants.spec.ts` creates a two-size group through the UI, asserts the locked
1180×720 three-column layout, sells both variants in one sale, checks the live receipt preview
and captured hidden-export DTO used for PDF/PNG export, verifies `sale_items` snapshots and
per-variant stock, voids the sale and reconciles `VOID_RETURN` movements, checks Inventory
variant rows, and asserts no HTTP(S) requests. `tests/integration/variants.test.ts` proves
AC-VAR-01…10 including I-01, v1 database upgrade, audit rows and the Cashier `FORBIDDEN`
matrix; `tests/unit/compliance.test.ts` and the E2E request check cover AC-VAR-11.

## Notes / follow-ups

- Receipt, cart, inventory ledger and report SQL contracts are unchanged; variants are ordinary
  `products` rows so existing snapshots and append-only guarantees remain intact.
- No release or tag was created for this work; installed 0.2.0 builds do not yet receive the
  M11 features or the earlier logo/export-zoom fixes through the updater.
- Constitution 2.0 text, the locked Sales layout and the permission matrix were not changed.
