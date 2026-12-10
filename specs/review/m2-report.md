# M2 — Product and category management: verification report

**Date:** 2026-12-10 · **Status:** Complete · **Next:** M3 (inventory management)

Scope per `specs/implementation-plan.md §2 M2` and `specs/features/04-product-management.md`.
A Manager can now maintain the full catalog through the GUI: categories, products, prices, stock
thresholds and imported images. Cashiers cannot reach the module.

## Deliverables

| Deliverable | Where |
|---|---|
| Product/category Zod contracts, shared sku/name rules, stock-state derivation, image path helpers | `src/shared/products.ts`, `src/shared/schemas.ts` |
| Category service: list (active/archived/all), create, rename, archive/restore, product counts | `src/main/services/category.service.ts` |
| Product service: list/search/filter, get, create, update, archive/restore, guarded hard delete | `src/main/services/product.service.ts` |
| Content-based image validation (magic bytes + dimensions, PNG/JPEG/WebP) | `src/main/services/image.validation.ts` |
| Image import: size/type validation → hidden-Chromium re-encode → WebP full (≤2000 px) + 300×300 cover thumbnail | `src/main/services/image.service.ts`, `src/main/services/image.transcoder.ts` |
| `INITIAL` inventory movement for a tracked product created with stock > 0 | `src/main/services/product.service.ts` |
| Privileged `pos-image://` scheme serving only generated product/thumb files | `src/main/index.ts` |
| Channels `categories.*`, `products.*`, `images.pickAndImport` behind role + Zod guards | `src/main/ipc/catalog.ts`, `src/main/ipc/index.ts` |
| Frozen preload API for the catalog | `src/preload/index.ts` |
| Products screen: search (name/SKU), category + status filters, table, empty/error/loading states | `src/renderer/screens/ProductsScreen.tsx` |
| Product form modal: create/edit, money validation, tracking/active switches, image picker, inline category creation | `src/renderer/screens/products/ProductFormModal.tsx` |
| Manage categories dialog: list with counts, inline rename, archive/restore | `src/renderer/screens/products/CategoriesDialog.tsx` |
| Reusable `Modal`, `Select`, `Switch`, `ConfirmDialog`, `ProductImage` primitives and new icons | `src/renderer/components/` |
| `img-src` allows `pos-image:` with no remote origin | `electron.vite.config.ts` |

## Verification (all green)

| Command | Result |
|---|---|
| `npm run typecheck` | Pass (strict, main + renderer) |
| `npm run lint` | Pass, 0 errors / 0 warnings |
| `npm test` | **102 tests pass** (50 unit, 52 integration) across 10 files |
| `npm run build` | Pass — `out/main`, `out/preload`, `out/renderer` |
| `npm run test:e2e` | **7 Playwright tests pass** (4 auth, 2 products, 1 smoke) |

Exit criteria check:

- **A Manager can fully maintain the catalog** — E2E creates a category, creates a product with an
  imported image, edits its price, archives, restores, and observes the missing-file placeholder;
  integration covers duplicate SKU, archive restrictions, delete guards and audit rows.
- **A Cashier sees only active products** — `products.list` defaults to active rows and is readable
  by any signed-in role (Sales needs it in M4); Cashiers have no Products nav entry, deep links fall
  back to `/sales`, and mutations return `FORBIDDEN`.

## Acceptance criteria → proving tests

M2 proves the catalog list and active-only API clauses of AC-PROD-01/06 now; the visual Sales-grid
clause is deferred to M4 with the locked Sales screen (see “Intentionally deferred”).

| AC | Proving test(s) | Layer | Status |
|---|---|---|---|
| AC-PROD-01 | `catalog.test.ts` “creates a tracked product with one INITIAL movement…” + list/filter test; `products.spec.ts` “manages categories and the full product lifecycle” | I, E | Pass (Sales-grid clause deferred to M4) |
| AC-PROD-02 | `catalog.test.ts` “rejects a duplicate SKU that differs only by case” | I | Pass |
| AC-PROD-03 | `catalog.test.ts` create/update assertions; `products.test.ts` “rejects negatives, floats…” ; `products.spec.ts` sees `₱120.00`/`₱130.00` | U, I, E | Pass |
| AC-PROD-04 | `catalog.test.ts` “creates a tracked product with one INITIAL movement…” | I | Pass |
| AC-PROD-05 | `products.spec.ts` image preview loads from `pos-image://thumb/`, then deleted files show the `IL` placeholder; `catalog.test.ts` “requires the image and thumbnail files to exist…” + “keeps referenced image files and removes them on delete”; `products.test.ts` “detects PNG, JPEG and WebP from content” | U, I, E | Pass |
| AC-PROD-06 | `catalog.test.ts` “filters active by default… and restores archived products”; ×2 archive tests; `products.spec.ts` archive hides from Active and restore returns it | I, E | Pass (Sales-grid clause deferred to M4) |
| AC-PROD-07 | `catalog.test.ts` “updates price without touching stock, movements or history” | I | Pass |
| AC-PROD-08 | `catalog.test.ts` “blocks hard delete while referenced and allows it for an archived, unused product”; Admin-only role wiring in `catalog.ts` | I | Pass |
| AC-PROD-09 | `catalog.test.ts` category create/rename uniqueness + archive-in-use/system-bucket tests | I | Pass |
| AC-PROD-10 | `catalog.test.ts` “lets any signed-in user read products but blocks Cashiers from managing them”; `products.spec.ts` cashier nav + deep link | I, E | Pass |
| AC-PROD-11 | `catalog.test.ts` “audits create/update/archive with before/after values and no secrets” | I | Pass |
| AC-PROD-12 | `products.spec.ts` image preview through `pos-image://`; static scan: no `fetch`/`https`/network client in the import path; CSP `img-src 'self' pos-image: data:` | E, M | Pass |

## Decisions and contract extensions recorded during M2

- **Images are re-encoded to WebP in a hidden Chromium window.** Electron 45's `nativeImage` cannot
  decode WebP, and the project ships no native add-ons, so `ChromiumImageTranscoder` lazily creates a
  sandboxed, never-shown `BrowserWindow` and uses `createImageBitmap` + `OffscreenCanvas`. Main
  validates magic bytes and dimensions first, and re-validates the produced WebP before writing.
- **Stored image paths are application-owned and relative.** Products store
  `images/products/<uuid>.webp` and `images/products/thumbs/<uuid>.webp`; arbitrary renderer paths
  are rejected. Files live under `{userData}` and are served by the privileged
  `pos-image://product|thumb/<file>.webp` scheme with `Cache-Control: no-store`. No remote URL is
  ever loaded.
- **Old files are deleted only after a successful update/delete.** Replacing an image writes the new
  files first; the product row keeps the previous references on failure.
- **Thumbnail is a 300×300 centered cover crop; the full image keeps its aspect ratio** with the
  longest side capped at 2000 px. The 6000 px source cap and 5 MB limit match the spec.
- **`POS_E2E_IMAGE_PATH` is a test-only import hook.** Playwright cannot drive a native file dialog,
  so main substitutes this path for the dialog. It is read only in the main process and never
  exposed to the renderer.
- **`POS_USER_DATA` isolates end-to-end app data.** The E2E launcher points `userData` at the temp
  database directory so imported images and logs never touch the developer profile.
- **Stock is read-only in the product form after creation.** Edits show “adjust in Inventory”; the
  service also ignores stock fields on update (VR-PROD-06).
- **Hard delete is Admin-only and narrow.** It requires an archived product with no `sale_items` and
  no `inventory_movements`; otherwise `CONFLICT` names archive as the intended action.
- **Category archive is blocked while any active product references it**, and the seeded
  `Uncategorized` bucket can never be archived.
- **Image rendering never breaks the list.** `ProductImage` falls back to product initials when the
  source is invalid or the `pos-image://` request 404s.

## Intentionally deferred (not defects)

| Item | Milestone |
|---|---|
| Product grid on the locked Sales screen, including “archived products vanish from Sales” visually | M4 (Sales screen is locked and not built yet) |
| Stock adjustments and the movement history UI | M3 |
| Product cards for Sales (`ProductCard` DTO consumption) | M4 |
| User Management screens for creating Managers/Cashiers | M8 (roles seeded in tests) |
| CSV import, variants, barcode generation | Out of scope (feature 04 §11) |

## Manual spot checks

- Create a category in the dialog, then create a product in that category with an image; the
  thumbnail appears in both the form preview and the table.
- Enter `1,200.50` and `₱120` as prices; both are accepted and stored as centavos; letters and three
  decimals show inline errors and do not submit.
- Duplicate a SKU with different casing; the form names the existing product and stays open.
- Edit a price; stock, movements and the prior value remain untouched.
- Archive then restore; the row moves between Active and Archived views and the Sales placeholder is
  unaffected.
- Delete is offered only on an archived, unreferenced product and is refused with a clear conflict
  when history exists.
- Remove the image files from `{userData}/images/products` and reopen the list; rows fall back to
  initials without errors.
- As a Cashier, the rail has no Products item and `#/products` redirects to Sales.
- No network, device, printer or payment-terminal API is referenced anywhere in `src/`.
