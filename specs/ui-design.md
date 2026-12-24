# UI Design — POS System

**Version:** 1.4 · **Status:** Approved (Sales layout locked; receipt panel actions M5; update UI M10; store logo display 2026-12-23; export zoom isolation 2026-12-24) · **Governed by:** `constitution.md` Art. 2.1, 3.9
**Locked:** The Sales screen layout in §6 is approved and may not be replaced. Changes require a major spec revision.

---

## 1. Design intent

A calm, high-contrast retail interface in **teal-green and white**. The cashier works left to right:
choose a product, confirm the cart, check the receipt. Everything important is visible without
scrolling at the supported window size. Typography is clean and generously sized; controls are
rounded and obviously clickable; totals are the largest numbers on the screen.

Explicit non-goals: dark mode (v1), animations beyond 150 ms transitions, icon-only navigation
without labels on hover, and any layout that removes or reorders the three Sales columns.

## 2. Design tokens

### 2.1 Color

| Token | Hex | Usage |
|---|---|---|
| `brand-950` | `#062F2B` | Sidebar background top, headings on light |
| `brand-900` | `#0B3B36` | Sidebar background |
| `brand-800` | `#115E56` | Sidebar hover, dark accents |
| `brand-700` | `#0F766E` | Primary buttons, links, active nav |
| `brand-600` | `#0D9488` | Primary hover, focus glow |
| `brand-500` | `#14B8A6` | Accent, selected chips, chart primary |
| `brand-100` | `#CCFBF1` | Selected chip background, subtle highlight |
| `brand-50` | `#F0FDFA` | Section tint, receipt background |
| `surface` | `#FFFFFF` | Cards, panels, inputs |
| `canvas` | `#F6F9F8` | App background |
| `line` | `#E2E8E6` | Borders, dividers |
| `ink-900` | `#0F172A` | Primary text |
| `ink-600` | `#475569` | Secondary text |
| `ink-400` | `#94A3B8` | Placeholders, disabled text |
| `success` | `#15803D` | Paid status, positive deltas |
| `warning` | `#B45309` | Low stock |
| `danger` | `#B91C1C` | Voids, destructive actions, errors |
| `info` | `#0E7490` | Informational toast |

Semantic rules: status is **never conveyed by color alone** — every badge pairs color with text
(`PAID`, `VOIDED`, `LOW STOCK`, `OUT OF STOCK`).

### 2.2 Typography

- Family: **Inter** (variable, bundled locally in `assets/fonts`; falls back to
  `-apple-system, "Segoe UI", Roboto, sans-serif`). No remote font requests.
- Product image placeholder: local `assets/images/product-placeholder.svg` (teal-tinted neutral
  silhouette), used when a product has no image or the file is missing. No remote placeholders.
- Numerals: tabular (`font-variant-numeric: tabular-nums`) for prices, quantities and totals.

| Style | Size / line height | Weight | Usage |
|---|---|---|---|
| `display` | 34 / 40 | 700 | Grand total |
| `h1` | 24 / 32 | 700 | Screen titles |
| `h2` | 18 / 26 | 600 | Panel titles |
| `h3` | 15 / 22 | 600 | Card titles, table headers |
| `body` | 14 / 22 | 400 | Default |
| `body-strong` | 14 / 22 | 600 | Emphasis, prices in lists |
| `small` | 12 / 18 | 400 | Meta, helper text |
| `mono` | 13 / 20 | 500 | Receipt number, references |

Minimum body size is 12 px; interactive text is at least 13 px.

### 2.3 Space, radius, elevation

- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 40 px. Page padding 20 px; panel padding 16–20 px.
- Radius: `sm 8`, `md 12`, `lg 16`, `xl 20`, `pill 999`. Buttons use `md`; cards use `lg`;
  product cards use `lg` with a 16 px image radius.
- Shadow: `card` = `0 1px 2px rgba(15,23,42,.05), 0 8px 24px rgba(15,23,42,.04)`;
  `pop` = `0 12px 32px rgba(6,47,43,.18)` for modals. No heavy drop shadows.
- Borders: 1 px `line` on all cards and inputs; active input border `brand-600` + 3 px
  `brand-100` ring.
- Focus: 2 px `brand-600` outline, 2 px offset, always visible for keyboard users.

### 2.4 Motion

150 ms ease-out for hover/press/expand; 200 ms for modal fade+scale(0.98→1). No looping animations
except a 1 s skeleton shimmer on loading states.

## 3. App shell

```
┌──────┬──────────────────────────────────────────────────────────────────────────┐
│      │  Top bar (64px): store name · screen title        clock · user · lock    │
│ Rail ├──────────────────────────────────────────────────────────────────────────┤
│ 88px │                                                                          │
│      │                          Screen content                                  │
│  ▣   │                                                                          │
│  ▤   │                                                                          │
│  ▥   │                                                                          │
│      │                                                                          │
└──────┴──────────────────────────────────────────────────────────────────────────┘
```

- **Sidebar rail**, 88 px, background `brand-900`, white icons with 11 px labels beneath. Items:
  Dashboard, Sales, Products, Inventory, History, Reports, Users, Settings. Items not permitted for
  the current role are hidden entirely.
- Active item: `brand-700` rounded 12 px tile, white text, 3 px `brand-500` left indicator.
- Bottom of rail: current user's initials in a circle and a logout icon.
- **Top bar**, white, 1 px bottom border: store logo (36×36), store name (from settings) + screen
  title on the left; live clock, role badge, user name and a **Lock** icon button on the right.
  The logo shows the uploaded `images/branding/logo.webp`, or the default `₱` brand tile
  (`role="img"`, `aria-label="Default POS logo"`) when none is uploaded; saving Settings refreshes
  it immediately.
- Content area: `canvas` background, 20 px padding, max width none; screens fill the window.
- Window: 1440×900 default, minimum **1180×720**, zoom fixed at 100% (export zoom is isolated in
  a hidden in-memory session). Below the minimum the app shows a centered overlay: *"This screen
  needs at least 1180 × 720. Please enlarge the window."* — it does not reflow into a different
  layout.

## 4. Component library (built in-house, no UI kit)

| Component | Contract |
|---|---|
| `Button` | variants `primary` (brand-700), `secondary` (white + border), `ghost`, `danger`; sizes `sm 32`, `md 40`, `lg 48`; loading state disables and shows a spinner; icon-left/right |
| `IconButton` | 36×36, tooltip, `aria-label` required |
| `Input` / `MoneyInput` / `NumberInput` | 40 px height, label above, helper and error text below, error border `danger` |
| `Select`, `Combobox` | native select for short lists; searchable combobox for products/categories |
| `Card` | white, `lg` radius, 1 px line, `card` shadow, optional header/actions |
| `Modal` | centered, max-width 480/640/880 by size, focus trap, Esc closes, backdrop `rgba(6,47,43,.45)` |
| `ConfirmDialog` | title, consequence text, destructive confirm requires the verb ("Void sale") |
| `Table` | sticky header, 48 px rows, zebra-free with 1 px row divider, right-aligned numeric columns |
| `Badge` | text + tone (`success`,`warning`,`danger`,`neutral`,`info`) |
| `Toast` | top-right stack, 4 s, success/info/error, action optional |
| `EmptyState` | icon, one-line explanation, primary action |
| `Skeleton` | shimmer blocks matching final layout |
| `Tabs` | underline style, `brand-700` active |
| `DateRange` | presets (Today, Yesterday, Last 7 days, This month, Custom) + two date inputs |
| `KpiCard` | label, large value, delta or hint, optional icon |
| `QtyStepper` | `−` 32 px, value, `+` 32 px; min 1; disabled at stock limit |

Every list screen implements **loading, empty, error, and populated** states. Every form implements
`idle`, `submitting`, `field-error`, and `server-error` states.

## 5. Navigation map

| Screen | Route | Roles |
|---|---|---|
| Login | `/login` | public |
| First-run setup | `/setup` | public (once) |
| Dashboard | `/` | all |
| Sales | `/sales` | all |
| Products | `/products` | Manager, Admin |
| Inventory | `/inventory` | Manager, Admin |
| Sales history | `/history` | all (scoped) |
| Reports | `/reports` | Manager, Admin |
| Users | `/users` | Admin |
| Settings | `/settings` | Admin |

Cashiers land on **Sales** after login; Manager/Admin land on **Dashboard**. Sidebar items a role
cannot use are not rendered.

---

## 6. Sales screen — LOCKED three-column layout

This is the approved primary interface. Three columns, in this order, always visible together at
≥ 1180 px. The payment section sits **below the cart** inside the center column.

```
┌─────────────────────────────┬──────────────────────────┬────────────────────────┐
│  LEFT — PRODUCT GRID        │  CENTER — SHOPPING CART  │  RIGHT — RECEIPT       │
│  (flexible, min 0)          │  (392 px)                │  PREVIEW (360 px)      │
│                             │                          │                        │
│  [ Search products…      ]  │  Current Order      (3)  │  ┌──────────────────┐  │
│  (All)(Coffee)(Pastry)…     │  ──────────────────────  │  │      LOGO        │  │
│                             │  ┌────┬───────────┬───┐  │  │    MY STORE      │  │
│  ┌──────┐ ┌──────┐ ┌──────┐ │  │img │ Latte     │ − │  │  │ address · TIN    │  │
│  │ img  │ │ img  │ │ img  │ │  │    │ ₱120.00   │1 +│  │  ├──────────────────┤  │
│  │      │ │      │ │      │ │  │    │      ₱120 │🗑 │  │  │ Receipt INV-…    │  │
│  ├──────┤ ├──────┤ ├──────┤ │  └────┴───────────┴───┘  │  │ Date  Dec 9 2026 │  │
│  │Latte │ │Crois.│ │Muffin│ │  ┌────┬───────────┬───┐  │  │ Cashier  Ana     │  │
│  │₱120  │ │₱85   │ │₱75   │ │  │img │ Croissant │ − │  │  ├──────────────────┤  │
│  └──────┘ └──────┘ └──────┘ │  │    │ ₱85.00    │1 +│  │  │ 2 × Latte   ₱240 │  │
│                             │  └────┴───────────┴───┘  │  │ 1 × Crois.   ₱85 │  │
│                             │                          │  ├──────────────────┤  │
│                             │  Subtotal        ₱325.00 │  │ Subtotal   ₱325  │  │
│                             │  Discount   −    ₱0.00   │  │ Discount    ₱0   │  │
│                             │  VAT (12%)       ₱39.00  │  │ VAT (12%)   ₱39  │  │
│                             │  ──────────────────────  │  │ TOTAL      ₱364  │  │
│                             │  TOTAL          ₱364.00  │  ├──────────────────┤  │
│                             │                          │  │ CASH · PAID      │  │
│                             │  PAYMENT                 │  │ Tendered ₱400    │  │
│                             │  (Cash)(GCash)(Maya)     │  │ Change    ₱36    │  │
│                             │  (Credit/Debit Card)     │  ├──────────────────┤  │
│                             │  [ Amount tendered    ]  │  │ Thank you for    │  │
│                             │  Change  ₱36.00          │  │ your purchase!   │  │
│                             │  [ COMPLETE SALE ₱364 ]  │  └──────────────────┘  │
└─────────────────────────────┴──────────────────────────┴────────────────────────┘
```

### 6.1 Layout mechanics

- Grid: `grid-template-columns: minmax(0, 1fr) 392px 360px; gap: 16px;`
  Height: `calc(100vh - 64px - 40px)` inside the content area; each column scrolls independently
  (`overflow-y: auto` on the product grid and cart; receipt scrolls its item list only).
- Order is fixed: products, cart, receipt. No swapping, no collapsing into tabs, no drawers at the
  supported minimum width.
- Product grid: `grid-template-columns: repeat(auto-fill, minmax(154px, 1fr)); gap: 12px;`
  At 1440 px this yields 3 columns; at 1920 px, 5–6.

### 6.2 Left panel — Product grid

| Element | Spec |
|---|---|
| Search input | Full width, 44 px, placeholder "Search products or scan-free SKU…", `F2` focuses; searches name and SKU, case-insensitive, debounced 150 ms |
| Category chips | Horizontal row, `All` first, then active categories by `sort_order`; selected chip `brand-100` bg, `brand-700` text, `brand-500` border |
| Product card | 154–220 px wide; white; `lg` radius; 4:3 image (`object-fit: cover`) with a 6 px inner radius; name 2 lines max; price `body-strong` in `brand-700`; category as `small` in `ink-600` |
| Card states | hover: border `brand-500`, shadow lift 2 px; active/press: scale .99; out of stock: grayscale image, 55% opacity, `OUT OF STOCK` badge, not clickable; low stock: `LOW STOCK · 3` warning badge |
| Card action | Clicking anywhere adds 1 to the cart; if the product is already in the cart the quantity increments. A small `+` circle appears on hover as an affordance. |
| Empty states | No products: "No products yet. Add products in Products." (Manager/Admin) / "No products available." (Cashier). No search results: "No products match 'x'." + Clear search |
| Loading | 6 skeleton cards |

### 6.3 Center panel — Shopping cart

| Element | Spec |
|---|---|
| Header | "Current Order", item-count pill, "Clear" ghost button (confirm if > 0) |
| Cart row | 44 px thumbnail, name (1 line, ellipsis), unit price under it, `QtyStepper`, line total right-aligned, trash icon at far right |
| Stepper behavior | `+` capped at available stock; attempt beyond stock shows toast "Only N of *name* in stock." `−` at 1 does nothing (use trash to remove) |
| Remove | Trash icon removes the line immediately; toast with "Undo" (5 s) is allowed and restores it |
| Empty cart | Centered illustration + "Cart is empty" + "Select a product to begin." |
| Totals block | Rows: Subtotal, Discount (with an "Add" / "Edit" link), Tax (label reflects rate and inclusivity, e.g. "VAT (12%)" or "VAT included (12%)"), then a divider and `TOTAL` in `display` size |
| Discount control | Opens a small modal: type (Percent / Fixed), value, live preview of the new total, Apply/Remove. Cashier sees a hint of their cap; exceeding it disables Apply with "Manager approval required above X%." |
| Clear | Confirm dialog "Clear this order? This cannot be undone." |
| Persistence | Cart lives in memory only; logging out or locking clears it after confirmation ("You have items in the cart. Signing out will clear them.") |

### 6.4 Center panel — Payment section (below the cart)

| Element | Spec |
|---|---|
| Method selector | Four tiles in a 2×2 grid (392 px column), each 72 px tall with icon and label: **Cash · GCash · Maya · Credit/Debit Card**. Cash selected by default. Selected: `brand-50` bg, `brand-600` border, `brand-700` text, check icon. |
| Cash fields | "Amount tendered" `MoneyInput` (autofocus on selection). Quick chips: `Exact`, `+₱100`, `+₱500`, `+₱1,000` rounded up to the next hundred/500/1000. Large "Change" readout in `success`, "—" until valid. |
| E-wallet / card fields | "Reference number (optional)" text input, up to 40 characters (over-long input is rejected on submit, never truncated), helper "e.g. GCash ref. 1234 5678 9012". No validation of format. A note: "Recorded manually — not processed." |
| Complete button | Full width, 52 px, `brand-700`, label `Complete Sale · ₱364.00`; disabled when cart empty, when tendered < total for cash, or while submitting. Shows a spinner and "Saving…" while the transaction runs. |
| Post-sale | Success dialog with the receipt number, change due (cash), and actions **New Sale** (primary) and **Close**. Keyboard: `Enter` = New Sale. The **View Receipt** action is deferred to M6 (Sales History); the right-column receipt is already final. |

### 6.5 Right panel — Receipt preview

Live preview that mirrors exactly what will be stored. Before finalize it is a **draft** watermark;
after finalize it is the immutable receipt.

| Section | Content |
|---|---|
| Panel header | Title "Receipt" only. The receipt's own status row carries `DRAFT`, `PAID` or `VOIDED`. |
| Header | Store logo (48 px, centered), store name (`h2`), address, contact, TIN — all from settings, wrapping centered. The logo uses the same `StoreLogo` component as the top bar and Settings preview: uploaded WebP, or the default `₱` brand tile when absent/unreadable (no broken-image marker). |
| Meta | Receipt number (`mono`), Date/time (local, `MMM d, yyyy · h:mm AM`), Cashier full name, Status pill |
| Items | `qty × name` on the left, line total right; unit price in `small` under the name when qty > 1; up to the full cart, list scrolls |
| Totals | Subtotal, Discount (with label, e.g. "Discount (5%)"), Tax (rate + inclusive note), **TOTAL** bold 18 px |
| Payment | Method name, tendered and change for cash, reference for e-wallet/card when present |
| Footer | Configurable footer text (`small`, centered) + "This is a digital receipt." |
| Style | White card, `brand-50` header band, 1 px `line` dividers, dashed separators between sections, 13 px receipt font, max content width 320 px centered |
| Empty | Shows store header and "No items yet" placeholder with a light dashed border |
| After a sale | Two secondary actions pinned below the scroll area: **Save PDF** and **Save PNG**. They open a native save dialog, then a toast reports the full path with a **Show in folder** action. While one export runs both are disabled with a spinner. There is no print action. |

### 6.6 Keyboard (Sales screen)

| Key | Action |
|---|---|
| `F2` | Focus product search |
| `F4` | Focus the payment section |
| `Ctrl/Cmd + Backspace` | Clear cart (confirm) |
| `Enter` in search | Add the first visible result to the cart |
| `Esc` | Close the top-most dialog |

## 7. Screen specifications

### 7.1 Login

Centered 420 px card on a `brand-900 → brand-700` diagonal gradient; white card, `xl` radius.
Store logo and name at top, "Sign in to continue" subtitle, username and password fields (password
with show/hide), `Sign in` primary button full width, inline error area. Footer: app name + version.
Failed login shakes the card once (150 ms) and announces the error for screen readers. Lockout shows
a countdown. `Enter` submits.

### 7.2 First-run setup

Three-step wizard inside a 640 px card: (1) Welcome + what the app does + hardware notice
("This POS does not connect to scanners, printers, or payment terminals."), (2) Store profile
(name required; address, contact, TIN optional; logo optional), (3) Admin account (full name,
username, password, confirm) → creates the account and signs in. Progress dots; Back/Next.

### 7.3 Dashboard

- Row of four `KpiCard`s: **Gross Sales**, **Transactions**, **Average Sale**, **Items Sold** —
  with a "Today" label and role scope note.
- Secondary row: **Low stock (n)** and **Out of stock (n)** compact cards that link to Inventory
  (hidden for Cashiers).
- Main grid: **Recent sales** table (receipt, time, cashier, items, total, method, status; row opens
  the receipt) spanning two thirds; **Low stock list** (name, stock, threshold, Restock action)
  in the remaining third.
- Refresh affordance and a "last updated" timestamp. No auto-polling faster than 60 s.

### 7.4 Products

Toolbar: search, category filter, status filter (Active/Archived/All), `New product` primary button.
Table columns: image (32 px), name + SKU, category, price, cost, stock (badge), status, actions
(Edit, Archive/Restore, Delete disabled unless unreferenced). Row click opens Edit.
Product form modal (640 px): image dropzone with preview and remove, name, SKU, category select +
"New category" inline, price, cost, track-inventory toggle, stock (only editable here when
tracking is off or at creation via initial stock), low-stock threshold, active toggle.
Validation appears inline; the save button shows a spinner and stays disabled until valid.

### 7.5 Inventory

Two tabs: **Stock levels** and **Movement history**.
Stock table: product, SKU, category, on hand, threshold, status badge, stock value at cost, last
movement, `Adjust` action. Filters: search, category, `Low stock` and `Out of stock` toggles.
Adjust modal: product (fixed), type (Stock in / Stock out / Correction), quantity or new count,
reason (required, 3–200 chars), live "New stock: N" preview. Corrections explain "Sets the counted
quantity; the difference is recorded."
Movements table: date/time, product, type badge, delta (+/− with sign and color plus text), before →
after, reason, actor. Filters: product, type, date range. Pagination 50.

### 7.6 Sales history

Filter bar: date range (default Today), cashier (Manager/Admin), payment method, status
(All/Completed/Voided), receipt search, `Export CSV`. Table: receipt no, date/time, cashier, items,
total, method, status pill, action (View). Detail drawer (720 px) shows the receipt on the left and
metadata/actions on the right: **Void sale** (Manager/Admin, danger, requires reason ≥ 5 chars and
confirmation typing "VOID"), **Save receipt as PDF/PNG** (any permitted viewer).

### 7.7 Reports

Range selector at the top with presets; `Export CSV` per block. Layout:
- KPI row (Net sales, Transactions, Average sale, Discounts, Tax collected, Voids).
- **Sales over time** area chart (full width).
- Two-column grid: **Payment methods** donut + list; **Sales by category** horizontal bars.
- **Top products** table (rank, product, qty, revenue, share).
- **Cashier performance** table (Manager/Admin sees all; includes voids count).
- **Inventory snapshot** cards: stock value at cost, low stock count, out of stock count.
Charts use `brand-500/600/700`, `info`, `warning`, `danger` in that order; tooltips show `₱` values;
no chart animation beyond 200 ms. Empty range shows an `EmptyState` inside the chart card, not a
blank axis.

### 7.8 Users

Table: name, username, role badge, status, last login, actions (Edit, Reset password, Deactivate).
`New user` modal: full name, username, role, temporary password, confirm; helper "The user must
change this password at first login." Guards surface as inline errors (duplicate username, last
admin, self). Deactivate confirmation explains the consequence. No delete action.

### 7.9 Settings

Left sub-navigation (200 px) + form panel:
- **Store** — name, address, contact, TIN, logo upload/remove with a 56×56 live preview (uploaded
  image or default `₱` brand tile; helper "PNG, JPG, or WebP. Max 2 MB, 4000 px per side."),
  receipt footer (with character count).
- **Tax & Discounts** — tax enabled, rate (percent input, stored as bp), prices-include-tax toggle,
  cashier discount cap (0–100%), low-stock default threshold. A live example shows a ₱100.00 item
  with the chosen tax settings.
- **Security** — lockout attempts, lockout seconds, minimum password length, idle lock minutes.
- **Data** — database path + size, `Create backup`, `Restore backup` (danger zone with typed
  confirmation), `Reconcile inventory` (Admin) with result summary.
- **About** — app version, schema version, storage used, "Copy diagnostics".
Each panel has its own Save with dirty-state indication and a sticky footer on long forms.

## 8. Global behaviors

- **Toasts** for outcomes: success (sale completed, saved, voided), error (with human message),
  info (backup created, copied path).
- **Confirmations** for: clear cart, void sale, deactivate user, delete product, restore backup,
  logout with items in cart.
- **Errors** are never raw exceptions. A generic failure shows: "Something went wrong. The action was
  not saved." plus a "Details" disclosure with a log reference id.
- **Loading**: skeletons for lists/cards, button spinners for actions; no full-screen spinners after
  initial load.
- **Currency** is always formatted `₱1,234.50` with tabular numerals. Negative amounts show `−₱`.
- **Dates** display `Dec 9, 2026 · 2:35 PM`; tables may use `12/09 14:35` to save space.
- **Empty tables** explain why and offer the next action.
- **Focus management**: modals trap focus, return focus to the trigger on close, first field focused.
- **Print is never invoked.** Export writes a file and shows its path.

## 9. Accessibility checklist

- [ ] Contrast ≥ 4.5:1 for text, ≥ 3:1 for large text and UI boundaries.
- [ ] All interactive controls reachable by keyboard, with visible focus.
- [ ] Every icon-only button has an `aria-label`; every input has a `<label>`.
- [ ] Status conveyed by text, not color alone.
- [ ] No information available only on hover.
- [ ] Dialogs have `role="dialog"`, `aria-modal`, labelled title, Esc close.
- [ ] Errors announced via `aria-live="polite"`; totals read as "three hundred sixty-four pesos".
- [ ] Tap targets ≥ 40×40 px (stepper and icon buttons ≥ 32 px with ≥ 8 px separation).

## 10. What would violate this spec

- Moving the receipt out of the right column, or hiding it behind a tab.
- Moving payment options above the cart or into a separate screen.
- Changing to a blue/purple palette, remove-the-sidebar layout, or dark theme.
- Replacing product cards with a plain text list.
- Adding a print button that opens the OS print dialog.

## 11. Application update UI (Admin only)

- The app header may show a compact **Update available** badge for Admins in states `available`,
  `manual`, `downloaded`, or `error`. It navigates to Settings; it never covers the Sales columns.
- Settings gains an **Application update** section below Data & maintenance. It shows current and
  available versions, a plain-language state, optional download progress text, and the allowed
  actions: **Check now**, **Download update** (Windows), **Open release page** (macOS), and
  **Restart to install** (Windows, after download).
- **Restart to install** is disabled while the cart is not empty and requires a confirmation dialog
  naming the restart. Loading states use the existing `Spinner`; errors use the existing toast plus
  an inline message.
- Cashiers and Managers see neither the badge nor the section. No color-only status: every state
  has a text label.

## 12. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial UI specification; Sales layout locked |
| 1.1 | 2026-12-14 | M5 sync: status lives inside the receipt document (panel header is title-only); **Save PDF**/**Save PNG** actions below the post-sale receipt with a "Show in folder" toast; success dialog keeps New Sale/Close until **View Receipt** arrives in M6. Locked three-column layout unchanged. |
| 1.2 | 2026-12-21 | M10 sync: Admin-only update badge and Settings section added; Sales layout unchanged. |
| 1.3 | 2026-12-23 | Store logo display sync: shared `StoreLogo` with default `₱` mark in top bar, receipt header and Settings preview; export window waits for images before capture. Locked three-column Sales layout unchanged. |
| 1.4 | 2026-12-24 | Export zoom isolation: main window zoom is fixed at 100% and hidden receipt export runs in an isolated session; corrupted persisted zoom levels are reset on startup. Locked three-column Sales layout unchanged. |
