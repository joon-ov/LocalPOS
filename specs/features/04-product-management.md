# Feature 04 — Product Management

**Module:** R-04 · **Version:** 1.3 · **Status:** Approved (M2 implemented; OQ-42 resolved by R-13)
**Depends on:** categories, image handling · **Used by:** Sales, Inventory, Reports
**Related:** `ui-design.md §7.4`, `database-design.md §3`

---

## 1. Description

Maintains the catalog the cashier sells from: products with a name, SKU, category, selling price,
optional cost, image, stock tracking flag, low-stock threshold and active status. Categories group
products for the Sales filters and category reports.

Products are **archived**, never deleted while referenced. Sale lines snapshot product data, so
editing a product never rewrites history.

## 2. Scope

**In:** product list/search/filter, create, edit, archive/restore, delete-if-unused (Admin), image
import/remove, category create/rename/archive, initial stock on creation.

**Out:** bulk import/CSV, modifiers, bundles, per-product tax, supplier and purchase-order
data, price history, barcode fields (SKU is not a barcode integration). (Single-axis product
variants are specified in R-13 / `13-product-variants.md`.)

## 3. Actors and permissions

| Action | Cashier | Manager | Admin |
|---|:--:|:--:|:--:|
| View products (read, for Sales) | ✅ | ✅ | ✅ |
| Create / edit / archive products | ❌ | ✅ | ✅ |
| Create / rename / archive categories | ❌ | ✅ | ✅ |
| Hard delete an unused archived product | ❌ | ❌ | ✅ |

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-PROD-01 | List products with thumbnail, name, SKU, category, price, cost, stock state, status; default filter **Active**, newest-edited first. |
| FR-PROD-02 | Search matches name or SKU (case-insensitive substring); filter by category and status (Active / Archived / All). |
| FR-PROD-03 | Create requires name, SKU, category, price; cost, image, threshold and tracking flag are optional with defaults. |
| FR-PROD-04 | SKU is unique case-insensitively; the form shows an inline conflict error naming the existing product. |
| FR-PROD-05 | Price and cost are entered as money, stored as centavos; price ≥ 0, cost ≥ 0. Price 0 is allowed (free/promo). |
| FR-PROD-06 | `track_inventory` defaults to true. When true, stock is managed in Inventory; when false, the product is never stock-checked and produces no movements. |
| FR-PROD-07 | On creation of a tracked product with an initial stock > 0, write an `INITIAL` movement and set the stock balance in the same transaction. |
| FR-PROD-08 | Low-stock threshold defaults to `pos.lowStockThresholdDefault` (5) and must be ≥ 0. |
| FR-PROD-09 | Image import: only png/jpg/jpeg/webp ≤ 5 MB and ≤ 6000 px per side; the file is decoded, re-encoded to WebP (longest stored side ≤ 2000 px), given a random name, copied into `userData/images/products`, and a 300×300 cover-cropped WebP thumbnail is generated. A missing file falls back to a branded placeholder. |
| FR-PROD-10 | Archiving sets `is_active = 0`; the product disappears from the Sales grid but remains in history, reports and archives. Restore reverses it. |
| FR-PROD-11 | Hard delete is allowed only when the product has no sale items and no inventory movements; otherwise the API returns `CONFLICT` and suggests archiving. |
| FR-PROD-12 | Categories: create, rename, archive; names unique case-insensitively; a category with active products cannot be archived until those products are moved or archived. `Uncategorized` cannot be archived. |
| FR-PROD-13 | Changing a product's price affects only future sales; existing sale lines are unchanged. |
| FR-PROD-14 | All create/edit/archive operations are audited with before/after values (excluding image binaries). |
| FR-PROD-15 | Every form validates in the renderer for responsiveness and re-validates in main; nothing is trusted from the renderer. |

## 5. User interactions

### 5.1 Create a product

1. **Products → New product**.
2. Modal opens with Name focused.
3. Fills name "Iced Latte", SKU "COF-001", category "Coffee" (or **+ New category** inline),
   price `120`, cost `45`, threshold `5`, tracking on, initial stock `20`.
4. Drops an image; preview appears; validation passes.
5. **Save** → button spinner → modal closes → toast "Product created" → appears at the top of the
   list with stock 20 and an `INITIAL` movement.

### 5.2 Edit

1. Click a row (or Edit) → same modal prefilled.
2. Stock is **read-only** here when tracking is on, with a link "Adjust stock in Inventory" (stock
   changes are ledger entries, not product edits).
3. Change price to `130` → Save → list updates; a prior receipt still shows ₱120.

### 5.3 Archive / restore / delete

1. Row action **Archive** → confirmation explains it will disappear from Sales.
2. Status filter "Archived" reveals it; **Restore** returns it to the grid.
3. **Delete** appears only for Admin on an archived, unreferenced product; confirmation is required.

### 5.4 Categories

Managed from a **Manage categories** dialog: list with product counts, inline rename, archive/restore.
Creating a product can create a category inline without leaving the form.

## 6. Inputs

| Field | Type | Required | Constraints |
|---|---|---|---|
| `name` | text | yes | 1–100 chars, trimmed, no control chars |
| `sku` | text | yes | 1–40 chars, `[A-Za-z0-9._-]`, unique case-insensitive |
| `categoryId` | uuid | yes | must exist and be active (or `Uncategorized`) |
| `priceCentavos` | integer | yes | 0 – 100,000,000 (₱1,000,000) |
| `costCentavos` | integer | no | 0 – 100,000,000; default 0 |
| `initialStock` | integer | on create (tracked) | 0 – 1,000,000; default 0 |
| `lowStockThreshold` | integer | no | 0 – 1,000,000; default from settings |
| `trackInventory` | boolean | no | default true |
| `imagePath` | file | no | png/jpg/jpeg/webp, ≤ 5 MB, ≤ 6000 px |
| `isActive` | boolean | no | default true |

## 7. Outputs

- `Product` DTO with `stockState: 'IN_STOCK' | 'LOW' | 'OUT' | 'UNTRACKED'`.
- `ProductCard` DTO for Sales: `{ id, name, sku, priceCentavos, categoryName, imagePath, thumbPath,
  stockQty, tracked, stockState }`.
- Side effects: product row, optional `INITIAL` movement, copied image files, audit row.

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-PROD-01 | SKU uniqueness is enforced by a unique index and surfaced as a field error. |
| VR-PROD-02 | Price and cost accept `120`, `120.5`, `1,200.50`, `₱120`; reject negative, > 2 decimals, letters. |
| VR-PROD-03 | Threshold cannot be negative; a threshold above current stock is allowed (product simply shows as low). |
| VR-PROD-04 | Image content is validated by decoding, not just by extension or MIME. |
| VR-PROD-05 | Category archive is blocked while it has active products (`CONFLICT`). |
| VR-PROD-06 | Tracked stock cannot be set directly through the product form after creation. |
| VR-PROD-07 | Restoring a product requires its category to be active; otherwise the user must restore the category first. |
| VR-PROD-08 | Name may not be only whitespace; SKU is stored trimmed and compared case-insensitively. |

## 9. Error handling

| Condition | Code | Message / behavior |
|---|---|---|
| Duplicate SKU | `CONFLICT` | "SKU COF-001 is already used by Iced Latte (Large)." |
| Invalid price | `VALIDATION_ERROR` | Inline: "Enter a price like 120.00." |
| Oversized/invalid image | `VALIDATION_ERROR` | "Use a PNG, JPG or WebP under 5 MB." |
| Delete referenced product | `CONFLICT` | "This product appears in sales or stock history. Archive it instead." |
| Archive category in use | `CONFLICT` | Lists affected product count |
| Image file missing at render | — | Placeholder image, no crash |
| DB/IO failure | `DB_ERROR` / `IO_ERROR` | "Product was not saved." + retry; form retains values |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-PROD-01 | A Manager can create a product with all fields, and it appears in the list and (if active) in Sales. |
| AC-PROD-02 | Duplicate SKUs differing only by case are rejected with an inline error. |
| AC-PROD-03 | Price/cost are stored and returned as integer centavos and display as `₱120.00`. |
| AC-PROD-04 | Creating a tracked product with initial stock 20 yields `stock_qty = 20` and exactly one `INITIAL` movement. |
| AC-PROD-05 | An imported image is copied into app data, produces a thumbnail, and renders on the product card; deleting the file shows the placeholder. |
| AC-PROD-06 | Archived products vanish from the Sales grid but remain in the archived list and on past receipts. |
| AC-PROD-07 | Editing a price does not change any existing sale line or receipt. |
| AC-PROD-08 | Delete is offered only to Admins for unreferenced products and is refused with `CONFLICT` otherwise. |
| AC-PROD-09 | Category names are unique case-insensitively and an in-use category cannot be archived. |
| AC-PROD-10 | Cashiers cannot reach Products; a direct IPC call returns `FORBIDDEN`. |
| AC-PROD-11 | All create/edit/archive actions produce audit entries. |
| AC-PROD-12 | No network request occurs when displaying or importing images. |

## 11. Out of scope

CSV/bulk import, modifiers, multi-axis option matrices, bundles, per-product tax categories,
supplier data, purchase orders, price history, barcode/QR generation or scanning, stock
reservations. (Single-axis variants are R-13.)

## 12. Open questions

- **OQ-17** Should cost be visible to Cashiers? Proposed: never (they cannot open Products anyway).
- **OQ-18** Should archived products be sellable if explicitly searched in Sales? Proposed: no.
- **OQ-19** Is an initial-stock field on creation acceptable, or must stock start at 0 and require an
  Inventory adjustment? Proposed: allow initial stock (faster onboarding), recorded as `INITIAL`.
- **OQ-42** *(Resolved 2026-12-25)* How should a product sold in different sizes (e.g. Small /
  Medium / Large) be handled? **Named product variant groups** (R-13,
  `13-product-variants.md` 1.1, ADR-015): one `product_groups` row plus one `products` row per
  variant, each with its own SKU, price and independent stock/ledger. OQ-43…OQ-49 are also
  resolved in that spec.

## 13. Test notes

- Unit: money parsing, SKU normalisation, category-name uniqueness, image validator rejects a
  renamed `.txt` and a 12 MB file.
- Integration: create/update/archive/restore/delete matrix; FK restrict on delete; `INITIAL` movement
  correctness; permission denials.
- E2E: create category → product with image → appears in Sales → edit price → archive → gone from
  Sales but present on the old receipt.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification |
| 1.1 | 2026-12-10 | M2 implementation sync: stored images are WebP with longest side ≤ 2000 px and a 300×300 WebP thumbnail; loaded through the app-private scheme |
| 1.2 | 2026-12-24 | Recorded OQ-42 on products sold in different sizes. No behavior change; separate products per size remain the v1 approach. |
| 1.3 | 2026-12-25 | OQ-42 resolved by approved R-13 variant groups; §2 and §11 wording updated to exclude only modifiers and multi-axis matrices. |
