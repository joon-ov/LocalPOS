# Feature 13 — Product Variants (Size / Option Variants)

**Module:** R-13 · **Version:** 1.2 · **Status:** Approved 2026-12-25 (M11; Art. 9 amendment)
**Depends on:** R-04 products, R-05 inventory, R-03 sales, R-07 receipts, R-09 reports
**Related:** `ui-design.md §6` (Sales layout is **locked**), `database-design.md §3, §7, §11`, `docs/02-decisions.md` ADR-015, `specs/review/variants-amendment-proposal.md`
**Constitution:** Art. 3.2 (no invented requirements), Art. 3.3 (exact money), Art. 3.4 (transactional writes), Art. 3.6 (append-only ledger), Art. 7 (change control), Art. 9 (amendment)

> **Approval record:** Owner resolved OQ-42…OQ-49 on 2026-12-25 and approved the Art. 9 amendment
> (`specs/review/variants-amendment-proposal.md`) and ADR-015 with no change to the constitution
> text, the locked three-column Sales layout, or the permission matrix.

---

## 1. Description

Allows one registered store to offer the same item in several sellable options — for example
*Iced Latte* in Small / Medium / Large, or a shirt in S / M / L — without creating unrelated,
separately named products. A **product group** holds the shared identity (name, category, default
image, option-axis label such as "Size"), while each **variant** is an individually priced, SKU'd
and stock-tracked sellable item.

The design keeps every sellable item as a row in `products`. This preserves the existing sale
snapshots, append-only inventory ledger, void returns, reports, backups, and the locked three-column
Sales layout. It adds one lookup table (`product_groups`) and two nullable columns on `products`;
existing rows and existing installs are untouched by the migration.

**Non-goals:** no modifiers/add-ons on top of a variant (extra shots, wrapping), no multi-axis
size × colour matrix, no weighed/decimal quantities, no hardware or barcode integration, no change
to the approved Sales layout or permission matrix.

## 2. Scope

**In:**
- Create, edit, archive and restore a product group with an ordered list of variants (option axis
  named by the store, e.g. "Size", "Color", "Flavor").
- Per-variant SKU, price, cost, initial stock, low-stock threshold, inventory-tracking flag and
  optional image override; optional group-level default image.
- Selling variants through the existing Sales grid, cart and receipt preview; stock enforcement
  and void returns per variant.
- Displaying the group and variant label in Products, Inventory, Sales History, Receipts and Reports.
- Forward-only migration adding `product_groups` and nullable `products.group_id` /
  `products.variant_label` / `products.variant_position`.

**Out:** modifiers and add-ons, multi-axis option matrices, shared-stock pooling (pending OQ-44),
bulk CSV import, per-variant tax classes, time-based pricing, bundles/combos, decimal or weighed
quantities, barcode/QR or scanner input, receipt printing, and any change to the three-column Sales
layout or the constitution permission matrix.

## 3. Actors and permissions

Unchanged from `constitution.md` Art. 4 and `04-product-management.md §3` — this feature adds no
new role or permission:

| Action | Cashier | Manager | Admin |
|---|---|:--:|:--:|
| Sell variants (select/add to cart) | ✅ | ✅ | ✅ |
| Create / edit / archive / restore groups and variants | ❌ | ✅ | ✅ |
| Permanently delete an unused archived group or variant | ❌ | ❌ | ✅ |
| Adjust variant stock | ❌ | ✅ | ✅ |
| View inventory, history and reports for variants | own day only (history) | ✅ | ✅ |

All group/variant IPC handlers re-check permissions in the main process (Art. 3.7).

## 4. Functional requirements

### 4.1 Data model

| ID | Requirement |
|---|---|
| FR-VAR-01 | A `product_groups` row holds `id`, `name`, `category_id`, `option_axis` (e.g. "Size"), optional `image_path`/`thumb_path`, `is_active`, `created_at`, `updated_at`. It is **not** directly sellable. |
| FR-VAR-02 | Each variant is a `products` row with nullable `group_id` → `product_groups(id) ON DELETE RESTRICT`, nullable `variant_label` and `variant_position`. A row with `group_id IS NULL` is an ordinary standalone product; all existing rows satisfy this. |
| FR-VAR-03 | A variant's `sku`, `price_centavos`, `cost_centavos`, `image_path`/`thumb_path`, `track_inventory`, `stock_qty`, `low_stock_threshold` and `is_active` keep the exact meaning and constraints defined in `04-product-management.md`. |
| FR-VAR-04 | All variants of a group belong to the group's category; editing a group's category moves all its variants together. A category with any active variant is subject to VR-PROD-05. |
| FR-VAR-05 | Every stock change on a variant writes an `inventory_movements` row against that variant's `products.id`; invariant I-01 (`stock_qty = SUM(quantity_delta)`) holds per variant exactly as for standalone products. |
| FR-VAR-06 | Sale lines reference the variant's `products.id` and snapshot the display name (`"<group name> (<variant label>)"`) and the variant's SKU and unit price. Existing `sale_items` columns are unchanged. |
| FR-VAR-07 | The forward-only migration (`003_product_variant_groups.sql` in the proposed DDL of §6) creates `product_groups`, adds the three nullable columns and indexes to `products`, and backfills nothing. Existing databases upgrade with no data rewrite and no change to existing receipt or ledger rows. |

### 4.2 Catalog management (Products screen)

| ID | Requirement |
|---|---|
| FR-VAR-08 | Products list shows standalone products and variant rows; a variant row displays the group name, its variant label under the configured option axis, its own SKU, price, cost, stock state and status, and uses its own image or the group's default image. |
| FR-VAR-09 | Search matches group name, variant label or SKU (case-insensitive substring). Category and status filters apply to variant rows the same way as to standalone products. |
| FR-VAR-10 | **New product group** creates a group (name, option-axis label, category, optional image) together with ≥ 2 variants, each requiring a unique SKU, price and optional initial stock/cost/threshold; one transaction writes the group, all variant rows and any `INITIAL` movements. |
| FR-VAR-11 | **Edit group** updates name, option-axis label, category and default image; **Add variant** and **Edit variant** manage an individual variant's SKU, price, cost, threshold, tracking flag and image override. Stock is adjusted only through Inventory (VR-PROD-06). |
| FR-VAR-12 | Group **Archive** archives all its variants in one transaction and removes them from the Sales grid; **Restore** restores the group and its variants only if the group's category is active (VR-PROD-07). Group and variant archive actions are audited with before/after values. |
| FR-VAR-13 | A variant can be archived individually; archiving the last active variant of a group does not automatically archive the group (pending OQ-49 on empty-group behavior). |
| FR-VAR-14 | Hard delete of an archived variant or group is allowed only for Admin and only when no variant has sale lines or inventory movements; otherwise `CONFLICT` as in FR-PROD-11. |
| FR-VAR-15 | Shared display-name rule: `<group name> (<variant label>)` for variants; standalone products keep their existing `name`. Names are stored in this form on the variant's `name` column so every existing query, receipt snapshot and CSV export renders the size without a join. |

### 4.3 Sales, receipt, inventory and reports

| ID | Requirement |
|---|---|
| FR-VAR-16 | The **three-column Sales layout in `ui-design.md §6` is unchanged**: no extra column, tab, drawer or accordion may be introduced. Per OQ-43, each variant is its own card inside the existing Product Grid column, labelled `<group> · <label>` with its own price and stock badge. |
| FR-VAR-17 | Clicking a variant card adds 1 unit of **that variant** to the cart (one click, per OQ-43); the cart line carries its `productId`, displayed name, SKU, unit price and stock availability. Cart uniqueness, quantity limits, stock checks and `CART_STALE` / `INSUFFICIENT_STOCK` behavior are unchanged. |
| FR-VAR-18 | Draft preview, final receipt, PDF/PNG export and Sales History render the stored snapshot name and SKU; no new receipt field or template is required. Store logo and letterhead behavior are unchanged (`07-digital-receipt.md`). |
| FR-VAR-19 | Per OQ-46, Inventory shows one row per variant identified by `<group name> (<variant label>)` plus its SKU, so two sizes are never confused during an adjustment; no group-level stock roll-up. |
| FR-VAR-20 | Per OQ-47, existing reports remain variant-level with no schema or SQL change: Top products ranks variants by `sale_items.product_id`, and category revenue uses the group's current category; no group-level aggregation toggle. |

## 5. User interactions

1. **Products → New product group** opens the group form.
2. Manager enters Name "Iced Latte", Option axis "Size", Category "Coffee", optional default image.
3. Adds rows: `COF-SM` / `Small` / ₱100.00 / stock 20, `COF-MD` / `Medium` / ₱120.00 / stock 20,
   `COF-LG` / `Large` / ₱140.00 / stock 15.
4. **Create group** → one transaction writes the group, three `products` rows named
   `Iced Latte (Small)`, `Iced Latte (Medium)`, `Iced Latte (Large)` and three `INITIAL` movements;
   toast "Product group created".
5. On the Sales screen, the cashier clicks the card for the desired size (one click per OQ-43);
   cart, receipt and stock behave exactly as for any other product.
6. Later, Manager edits the group name to "Iced Latte Supreme" → all three variant display names
   update; past receipts still show the name snapshotted at the time of sale.

## 6. Inputs and proposed DDL

### 6.1 Inputs

| Field | Type | Required | Constraints |
|---|---|---|---|
| `group.name` | text | yes | 1–100 chars, trimmed, no control chars |
| `group.optionAxis` | text | yes | 1–30 chars, trimmed (e.g. "Size", "Color") |
| `group.categoryId` | uuid | yes | must exist and be active (or `Uncategorized`) |
| `group.imagePath` | file | no | png/jpg/jpeg/webp, ≤ 5 MB, ≤ 6000 px; WebP + 300×300 thumb; inherited by variants without an override (OQ-48) |
| `variants[]` | array | yes | ≥ 2 on group creation (OQ-49); ≤ 20 (OQ-48) |
| `variants[].variantLabel` | text | yes | 1–40 chars, trimmed, no control chars; unique per group case-insensitively |
| `variants[].sku` | text | yes | 1–40 chars, `[A-Za-z0-9._-]`, unique across **all** products case-insensitively |
| `variants[].priceCentavos` | integer | yes | 0 – 100,000,000 |
| `variants[].costCentavos` | integer | no | 0 – 100,000,000; default 0 |
| `variants[].initialStock` | integer | on create (tracked) | 0 – 1,000,000; default 0 |
| `variants[].lowStockThreshold` | integer | no | 0 – 1,000,000; default from settings |
| `variants[].trackInventory` | boolean | no | default true |
| `variants[].imagePath` | file | no | overrides the group image for this variant |

Money input parsing, storage and IPC remain integer centavos (`architecture.md §6`, ADR-003).

### 6.2 Proposed forward-only migration (`003_product_variant_groups.sql`)

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE product_groups (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  option_axis   TEXT NOT NULL,
  category_id   TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  image_path    TEXT,
  thumb_path    TEXT,
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE UNIQUE INDEX uq_product_groups_name ON product_groups(name COLLATE NOCASE);
CREATE INDEX idx_product_groups_category ON product_groups(category_id, is_active);

ALTER TABLE products ADD COLUMN group_id        TEXT REFERENCES product_groups(id) ON DELETE RESTRICT;
ALTER TABLE products ADD COLUMN variant_label   TEXT;
ALTER TABLE products ADD COLUMN variant_position INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX uq_products_group_variant
  ON products(group_id, variant_label COLLATE NOCASE)
  WHERE group_id IS NOT NULL;
CREATE INDEX idx_products_group ON products(group_id, variant_position);

-- Defense in depth: group/variant fields must agree.
CHECK-style rules enforced in the service and asserted by integration tests:
  (group_id IS NULL) = (variant_label IS NULL)
  variant_label <> '' when present
  variant_position >= 0
```

SQLite cannot add a `CHECK` via `ALTER TABLE`, so cross-column rules are enforced by the main-process
service, Zod schemas and integration tests, or by a table rebuild in the migration if approved.
`trg_products_updated` from `001_init.sql` continues to maintain `products.updated_at`; a matching
`trg_product_groups_updated` trigger is added in the same migration.

## 7. Outputs

- `ProductGroup` DTO: `{ id, name, optionAxis, categoryId, categoryName, imagePath, thumbPath, isActive, variants: Product[], createdAt, updatedAt }`.
- Existing `Product` and `ProductCard` DTOs gain optional `groupId`, `variantLabel`, `variantPosition` fields; `name` is the full display name. Existing consumers ignore the new optional fields.
- New typed IPC channels (main-only DB access, Zod-validated in main): `groups.list`, `groups.get`, `groups.create`, `groups.update`, `groups.archive`, `groups.restore`, `groups.delete` (Admin, §3 / FR-VAR-14), `variant.create`, `variant.update`, `variant.archive`, `variant.restore` (FR-VAR-13). Receipt, cart, inventory and report IPC contracts are unchanged.
- Side effects: group row, variant rows, `INITIAL` movements, image files, audit rows (`PRODUCT_GROUP_CREATED/UPDATED/ARCHIVED/RESTORED`, plus existing `PRODUCT_*` audit entries).

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-VAR-01 | `variantLabel` is unique within a group, case-insensitively; enforced by `uq_products_group_variant` and surfaced as a field error. |
| VR-VAR-02 | SKU uniqueness is global across standalone products and variants (existing `uq_products_sku`). |
| VR-VAR-03 | `groupId` and `variantLabel` are both null or both non-null; a group has exactly one option axis (OQ-45) and ≥ 2 variants on creation, ≤ 20 variants in total (OQ-48, OQ-49). |
| VR-VAR-04 | A variant cannot be created or restored if its group is archived; a group cannot be restored if its category is archived. |
| VR-VAR-05 | Group category edits apply to all variants atomically; direct per-variant category edits are rejected. |
| VR-VAR-06 | Initial stock and all price/cost/threshold/image rules from `04-product-management.md §8` apply unchanged to each variant. With independent stock (OQ-44), each variant has its own balance and `inventory_movements` ledger. |
| VR-VAR-07 | All inputs are validated in the renderer for responsiveness and re-validated in main with Zod; nothing is trusted from the renderer. |

## 9. Error handling

| Condition | Code | Message / behavior |
|---|---|---|
| Duplicate variant label in group | `CONFLICT` | "Size 'Large' already exists in Iced Latte." |
| Duplicate SKU (variant or standalone) | `CONFLICT` | "SKU COF-LG is already used by Iced Latte (Large)." |
| Create group with fewer than two variants | `VALIDATION_ERROR` | "Add at least two variants." (OQ-49) |
| More than 20 variants in a group | `VALIDATION_ERROR` | "A group can have at most 20 variants." (OQ-48) |
| Archive category with active variants | `CONFLICT` | Lists affected count (VR-PROD-05) |
| Delete referenced variant/group | `CONFLICT` | "This product appears in sales or stock history. Archive it instead." |
| Restore group with archived category | `CONFLICT` | "Restore the category first." |
| DB/IO failure inside create/update | `DB_ERROR` / `IO_ERROR` | Whole transaction rolls back; "Product group was not saved." + retry; form retains values |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-VAR-01 | A Manager creates a group with three differently priced variants; each has a unique SKU, its own `INITIAL` movement and stock balance, and appears in the Products list. |
| AC-VAR-02 | A duplicate SKU or duplicate variant label is rejected with the specified inline message and writes nothing. |
| AC-VAR-03 | Selling two sizes in one sale decrements each variant's stock independently, writes two sale lines with `<group> (<label>)` names and variant SKUs, and produces a receipt matching the stored snapshots. |
| AC-VAR-04 | Voiding that sale restores each variant's exact sold quantity once and creates one `VOID_RETURN` movement per variant. |
| AC-VAR-05 | Editing a group's name or price of one variant does not alter any existing sale line or receipt. |
| AC-VAR-06 | Archiving a group hides all its variants from the Sales grid while past receipts and reports remain intact; restoring it requires an active category. |
| AC-VAR-07 | The approved three-column Sales layout, permission matrix and money-in-centavos invariants are unchanged. |
| AC-VAR-08 | Invariant I-01 holds for every variant and standalone product after creation, sales, adjustments and voids. |
| AC-VAR-09 | Upgrading a v1 database with the migration preserves all existing products, sales, movements and receipts; existing installs continue to work unchanged. |
| AC-VAR-10 | All group/variant create, edit, archive and restore operations are audited and rejected with `FORBIDDEN` for Cashiers when invoked directly over IPC. |
| AC-VAR-11 | No hardware API, POS network call or additional runtime dependency is introduced. |

## 11. Out of scope

Modifiers/add-ons, multi-axis option matrices, shared-stock pooling, group-level inventory or report
roll-ups, bulk CSV import, per-variant tax classes, bundles, decimal/weighed quantities, barcode/QR
input, printing, multi-terminal sync, and any change to the locked Sales layout or permission matrix.

## 12. Open questions (all resolved 2026-12-25)

- **OQ-42** *(Resolved 2026-12-25)* How should a product sold in different sizes be handled?
  **Named variant groups** as specified in this module (R-13), superseding the v1 "separate
  unrelated products" fallback.
- **OQ-43** *(Resolved 2026-12-25)* **Sales grid presentation.** **One card per variant** in the
  existing Product Grid column, labelled `<group> · <label>` with its own price and stock badge;
  one-click add (FR-SALES-09) and the locked three-column layout are preserved.
- **OQ-44** *(Resolved 2026-12-25)* **Stock model.** **Independent per-variant stock balance and
  ledger**; invariant I-01 holds per `products.id` and no ledger or sale logic changes.
- **OQ-45** *(Resolved 2026-12-25)* **Option axes.** **Exactly one named axis per group**
  (e.g. Size, Color, Flavor); no two-axis matrices.
- **OQ-46** *(Resolved 2026-12-25)* **Inventory view.** **One row per variant** labelled with
  group + option plus SKU; no group-level stock roll-up.
- **OQ-47** *(Resolved 2026-12-25)* **Reports.** **Variant-level** Top products and category
  reports; no SQL change and no group-level aggregation toggle.
- **OQ-48** *(Resolved 2026-12-25)* **Limits and images.** **≤ 20 variants per group**; group-level
  default image inherited by variants unless a variant supplies an image override.
- **OQ-49** *(Resolved 2026-12-25)* **Group lifecycle.** **≥ 2 variants on group creation**;
  variants may be archived individually, and a group with zero active variants remains
  archived/empty until restored or deleted by an Admin.

## 13. Test notes

- Migration: fresh DB runs `001` → `003`; upgraded v1 DB with products/sales/movements keeps every row and passes `PRAGMA integrity_check`; `products.group_id` nullable.
- Unit: Zod schemas for group/variant input, `<group> (<label>)` name rule, option-axis/label checks, money validation.
- Integration: group + variant create/edit/archive/restore/delete matrix; permission denials for Cashiers; SKU/label uniqueness; category and group archive guards; audit rows; single transaction rollback on failure.
- Sales/ledger: two sizes in one sale, independent stock decrement and void return, receipt snapshot immutability after group rename/reprice, I-01 reconciliation.
- E2E: create group → sell two sizes → verify receipt preview and exported PNG/PDF show both size labels → void → verify stock restored; 1180×720 layout unchanged; no POS network requests.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-24 | Initial proposal (OQ-42…OQ-49). Pending owner approval; no behavior change. |
| 1.1 | 2026-12-25 | Approved with all OQ-42…OQ-49 resolved: one card per variant, independent per-variant stock/ledger, one named option axis, variant-level Inventory and Reports, ≤ 20 variants with group image + override, ≥ 2 on create and empty groups allowed. ADR-015 and the Art. 9 amendment approved; no change to locked layout, permissions or constitution text. |
| 1.2 | 2026-12-25 | §7 channel list aligned with §3/FR-VAR-13/FR-VAR-14: added `groups.delete` and `variant.restore`. No behavior or permission change. |
