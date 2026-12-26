# Database Design — POS System

**Version:** 1.2 (R-13 extension approved 2026-12-25) · **Engine:** SQLite 3 (file `pos.sqlite`, WAL) · **Access:** main process only
**Related:** `architecture.md §5–§7`, `docs/02-decisions.md` ADR-002/003/006/011

---

## 1. Conventions

| Convention | Rule |
|---|---|
| Keys | `TEXT` UUID v4 generated in the main process (`crypto.randomUUID()`). Receipt numbers are the human key, not the PK. |
| Money | `INTEGER` centavos. Column names end in `_centavos`. |
| Rates | `INTEGER` basis points (`1200` = 12.00%). |
| Booleans | `INTEGER 0/1` with `CHECK (col IN (0,1))`. |
| Timestamps | `TEXT` ISO-8601 UTC, e.g. `2026-12-09T03:15:42.113Z`. Display conversion happens in the UI. |
| Case-insensitive uniqueness | `COLLATE NOCASE` + `UNIQUE`, with the normalised value stored for exact matching. |
| Deletion | Sales, movements, and audit rows are never deleted. Products/categories/users are deactivated. |
| Naming | `snake_case` tables and columns, plural tables, `idx_`/`uq_`/`trg_` prefixes. |
| PRAGMAs | `foreign_keys=ON`, `journal_mode=WAL`, `synchronous=FULL`, `busy_timeout=5000`, `temp_store=MEMORY`. |
| Migrations | Forward-only, `database/migrations/NNN_description.sql`, tracked in `schema_migrations`. |

## 2. Entity relationship overview

```
users ──1:N── sales ──1:N── sale_items ──N:1── products ──N:1── categories
  │             │                                   │
  │             └──1:N── inventory_movements ───────┘
  └──1:N── audit_log
  └──1:N── inventory_movements (actor)
receipt_sequences (per day)     settings (key/value)
```

- `sales` is the header; `sale_items` are immutable snapshot lines.
- `inventory_movements` is the append-only stock ledger; `products.stock_qty` is its running balance.
- `users` is referenced by sales (cashier), voids, adjustments and audit — so users are deactivated,
  never deleted.

## 3. Full DDL (migration `001_init.sql`)

```sql
-- ============================================================
-- 001_init.sql — initial schema
-- ============================================================
PRAGMA foreign_keys = ON;

CREATE TABLE schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  applied_at  TEXT NOT NULL
);

-- ------------------------------------------------------------
-- Settings (typed key/value, defaults seeded by 002_seed_defaults.sql)
-- ------------------------------------------------------------
CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- ------------------------------------------------------------
-- Users
-- ------------------------------------------------------------
CREATE TABLE users (
  id                    TEXT PRIMARY KEY,
  username              TEXT NOT NULL,
  username_norm         TEXT NOT NULL UNIQUE,          -- lower(trim(username))
  full_name             TEXT NOT NULL,
  role                  TEXT NOT NULL CHECK (role IN ('ADMIN','MANAGER','CASHIER')),
  password_hash         TEXT NOT NULL,                 -- scrypt$N$r$p$saltB64$hashB64
  must_change_password  INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1)),
  is_active             INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  failed_attempts       INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until          TEXT,
  last_login_at         TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX idx_users_role_active ON users(role, is_active);

-- ------------------------------------------------------------
-- Categories
-- ------------------------------------------------------------
CREATE TABLE categories (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL COLLATE NOCASE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE UNIQUE INDEX uq_categories_name ON categories(name COLLATE NOCASE);

-- ------------------------------------------------------------
-- Products
-- ------------------------------------------------------------
CREATE TABLE products (
  id                    TEXT PRIMARY KEY,
  sku                   TEXT NOT NULL COLLATE NOCASE,
  name                  TEXT NOT NULL,
  category_id           TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  price_centavos        INTEGER NOT NULL CHECK (price_centavos >= 0),
  cost_centavos         INTEGER NOT NULL DEFAULT 0 CHECK (cost_centavos >= 0),
  image_path            TEXT,                          -- relative to userData
  thumb_path            TEXT,                          -- relative to userData
  track_inventory       INTEGER NOT NULL DEFAULT 1 CHECK (track_inventory IN (0,1)),
  stock_qty             INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  low_stock_threshold   INTEGER NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  is_active             INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE UNIQUE INDEX uq_products_sku ON products(sku COLLATE NOCASE);
CREATE INDEX idx_products_category ON products(category_id, is_active);
CREATE INDEX idx_products_active_name ON products(is_active, name COLLATE NOCASE);
CREATE INDEX idx_products_low_stock ON products(track_inventory, is_active, stock_qty);

-- ------------------------------------------------------------
-- Receipt numbering (one row per local calendar day)
-- ------------------------------------------------------------
CREATE TABLE receipt_sequences (
  day       TEXT PRIMARY KEY,        -- 'YYYYMMDD' in workstation local time
  last_seq  INTEGER NOT NULL CHECK (last_seq >= 0)
);

-- ------------------------------------------------------------
-- Sales (completed transactions)
-- ------------------------------------------------------------
CREATE TABLE sales (
  id                        TEXT PRIMARY KEY,
  receipt_no                TEXT NOT NULL UNIQUE,      -- INV-YYYYMMDD-NNNN
  cashier_id                TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  cashier_name              TEXT NOT NULL,             -- snapshot
  subtotal_centavos         INTEGER NOT NULL CHECK (subtotal_centavos >= 0),
  discount_type             TEXT NOT NULL DEFAULT 'NONE'
                              CHECK (discount_type IN ('NONE','PERCENT','FIXED')),
  discount_value            INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
                              -- PERCENT: basis points (0..10000); FIXED: centavos
  discount_centavos         INTEGER NOT NULL DEFAULT 0 CHECK (discount_centavos >= 0),
  tax_rate_bp               INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bp BETWEEN 0 AND 10000),
  tax_inclusive             INTEGER NOT NULL DEFAULT 0 CHECK (tax_inclusive IN (0,1)),
  tax_centavos              INTEGER NOT NULL DEFAULT 0 CHECK (tax_centavos >= 0),
  total_centavos            INTEGER NOT NULL CHECK (total_centavos >= 0),
  item_count                INTEGER NOT NULL CHECK (item_count > 0),
  payment_method            TEXT NOT NULL
                              CHECK (payment_method IN ('CASH','GCASH','MAYA','CARD')),
  status                    TEXT NOT NULL DEFAULT 'COMPLETED'
                              CHECK (status IN ('COMPLETED','VOIDED')),
  amount_tendered_centavos  INTEGER CHECK (amount_tendered_centavos IS NULL OR amount_tendered_centavos >= 0),
  change_centavos           INTEGER CHECK (change_centavos IS NULL OR change_centavos >= 0),
  payment_reference         TEXT,                      -- typed by cashier, informational
  notes                     TEXT,
  voided_by                 TEXT REFERENCES users(id) ON DELETE RESTRICT,
  void_reason               TEXT,
  voided_at                 TEXT,
  created_at                TEXT NOT NULL,

  -- 12% default is seeded in settings; the sale records what was applied
  CHECK (discount_type <> 'NONE'   OR discount_value = 0),
  CHECK (discount_type <> 'PERCENT' OR discount_value BETWEEN 0 AND 10000),
  CHECK (discount_centavos <= subtotal_centavos),
  CHECK (total_centavos = subtotal_centavos - discount_centavos
           + CASE WHEN tax_inclusive = 1 THEN 0 ELSE tax_centavos END),
  CHECK (cashier_name <> ''),
  CHECK (payment_method <> 'CASH' OR
         (amount_tendered_centavos IS NOT NULL
          AND amount_tendered_centavos >= total_centavos
          AND change_centavos = amount_tendered_centavos - total_centavos)),
  CHECK (payment_method = 'CASH' OR change_centavos IS NULL),
  CHECK (status <> 'VOIDED' OR (voided_by IS NOT NULL AND void_reason <> '' AND voided_at IS NOT NULL))
);

CREATE INDEX idx_sales_created ON sales(created_at DESC);
CREATE INDEX idx_sales_cashier_created ON sales(cashier_id, created_at DESC);
CREATE INDEX idx_sales_status_created ON sales(status, created_at DESC);
CREATE INDEX idx_sales_method_created ON sales(payment_method, created_at DESC);

-- ------------------------------------------------------------
-- Sale items (immutable snapshots)
-- ------------------------------------------------------------
CREATE TABLE sale_items (
  id                   TEXT PRIMARY KEY,
  sale_id              TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id           TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name         TEXT NOT NULL,        -- snapshot
  sku                  TEXT NOT NULL,        -- snapshot
  unit_price_centavos  INTEGER NOT NULL CHECK (unit_price_centavos >= 0),
  quantity             INTEGER NOT NULL CHECK (quantity > 0),
  line_total_centavos  INTEGER NOT NULL CHECK (line_total_centavos >= 0),
  position             INTEGER NOT NULL,
  CHECK (line_total_centavos = unit_price_centavos * quantity)
);

CREATE INDEX idx_sale_items_sale ON sale_items(sale_id, position);
CREATE INDEX idx_sale_items_product ON sale_items(product_id);

-- ------------------------------------------------------------
-- Inventory ledger (append-only)
-- ------------------------------------------------------------
CREATE TABLE inventory_movements (
  id             TEXT PRIMARY KEY,
  product_id     TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  type           TEXT NOT NULL CHECK (type IN
                   ('INITIAL','SALE','VOID_RETURN','ADJUSTMENT_IN','ADJUSTMENT_OUT','CORRECTION')),
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0 OR type = 'CORRECTION'),
  stock_before   INTEGER NOT NULL CHECK (stock_before >= 0),
  stock_after    INTEGER NOT NULL CHECK (stock_after >= 0),
  reason         TEXT,
  reference_type TEXT CHECK (reference_type IS NULL OR reference_type IN ('SALE','MANUAL')),
  reference_id   TEXT,
  user_id        TEXT REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TEXT NOT NULL,
  CHECK (stock_after = stock_before + quantity_delta),
  CHECK (type <> 'SALE'         OR quantity_delta < 0),
  CHECK (type <> 'VOID_RETURN'  OR quantity_delta > 0),
  CHECK (type NOT IN ('ADJUSTMENT_IN','ADJUSTMENT_OUT') OR reason IS NOT NULL)
);

CREATE INDEX idx_movements_product_created ON inventory_movements(product_id, created_at DESC);
CREATE INDEX idx_movements_created ON inventory_movements(created_at DESC);
CREATE INDEX idx_movements_type_created ON inventory_movements(type, created_at DESC);
CREATE INDEX idx_movements_reference ON inventory_movements(reference_type, reference_id);

-- ------------------------------------------------------------
-- Audit trail (append-only)
-- ------------------------------------------------------------
CREATE TABLE audit_log (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id) ON DELETE RESTRICT,
  username    TEXT,                   -- snapshot, also for failed logins of unknown users
  action      TEXT NOT NULL,          -- LOGIN_SUCCESS, LOGIN_FAILED, SALE_CREATED, SALE_VOIDED, ...
  entity      TEXT,
  entity_id   TEXT,
  details     TEXT,                   -- JSON string, never contains passwords
  created_at  TEXT NOT NULL
);

CREATE INDEX idx_audit_created ON audit_log(created_at DESC);
CREATE INDEX idx_audit_entity ON audit_log(entity, entity_id);
CREATE INDEX idx_audit_action_created ON audit_log(action, created_at DESC);

-- ------------------------------------------------------------
-- Immutability guards (defense in depth, beyond application rules)
-- ------------------------------------------------------------
CREATE TRIGGER trg_sales_no_delete
BEFORE DELETE ON sales
BEGIN
  SELECT RAISE(ABORT, 'sales are immutable: void instead of deleting');
END;

CREATE TRIGGER trg_sales_money_immutable
BEFORE UPDATE OF receipt_no, subtotal_centavos, discount_type, discount_value,
                 discount_centavos, tax_rate_bp, tax_inclusive, tax_centavos,
                 total_centavos, payment_method, amount_tendered_centavos,
                 change_centavos, created_at
ON sales
BEGIN
  SELECT RAISE(ABORT, 'sale financial fields are immutable');
END;

CREATE TRIGGER trg_sale_items_no_update
BEFORE UPDATE ON sale_items
BEGIN
  SELECT RAISE(ABORT, 'sale items are immutable');
END;

CREATE TRIGGER trg_sale_items_no_delete
BEFORE DELETE ON sale_items
BEGIN
  SELECT RAISE(ABORT, 'sale items are immutable');
END;

CREATE TRIGGER trg_movements_no_update
BEFORE UPDATE ON inventory_movements
BEGIN
  SELECT RAISE(ABORT, 'inventory ledger is append-only');
END;

CREATE TRIGGER trg_movements_no_delete
BEFORE DELETE ON inventory_movements
BEGIN
  SELECT RAISE(ABORT, 'inventory ledger is append-only');
END;

CREATE TRIGGER trg_audit_no_update
BEFORE UPDATE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit log is append-only');
END;

CREATE TRIGGER trg_audit_no_delete
BEFORE DELETE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit log is append-only');
END;

-- ------------------------------------------------------------
-- updated_at maintenance
-- ------------------------------------------------------------
CREATE TRIGGER trg_products_updated
AFTER UPDATE ON products FOR EACH ROW
BEGIN UPDATE products SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;

CREATE TRIGGER trg_users_updated
AFTER UPDATE ON users FOR EACH ROW
BEGIN UPDATE users SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;

CREATE TRIGGER trg_categories_updated
AFTER UPDATE ON categories FOR EACH ROW
BEGIN UPDATE categories SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;
```

> **Trigger caveat:** the `updated_at` triggers fire on any update, including the one they perform,
> which would recurse. SQLite's default `recursive_triggers` is OFF, so the inner `UPDATE` does not
> re-fire the trigger. The migration runner must **not** enable `recursive_triggers`. This is asserted
> by a migration test.

## 4. Table notes

### `users`
`username_norm` is the authorization key (`lower(trim(username))`), so `Admin` and `admin` cannot
coexist. `password_hash` is never selected by list queries — a dedicated column projection excludes it.
`must_change_password` is set for onboarding-created Admins and Admin-reset passwords, and cleared
when the user changes it.

### `products`
`track_inventory = 0` marks a non-stock item (e.g. a service). Such products never generate
movements and are never blocked by stock checks. `stock_qty` is a cached running balance kept equal
to `SUM(quantity_delta)` by transactional updates; an Admin reconcile check verifies it.

`price_centavos` may be `0` (free/promo item). Price is *not* negative; a discount is applied at the
sale level, never by editing the price below zero.

### `sales`
The applied tax rate and inclusivity are **stored per sale**, so changing settings later never
rewrites history. `total_centavos` CHECK enforces the arithmetic identity at the database level.
`payment_status` is derived: `COMPLETED → PAID`, `VOIDED → VOIDED`. v1 has no separate payment state.

`item_count` is the number of units (`Σ quantity`), not the number of distinct lines; reports use both
(`item_count` for units, `COUNT(sale_items.id)` for lines).

### `sale_items`
Snapshots (`product_name`, `sku`, `unit_price_centavos`) make receipts and reports immune to later
product edits. `product_id` remains for product-level reporting; products with references cannot be
hard-deleted.

### `inventory_movements`
`stock_before` + `quantity_delta` = `stock_after` is a CHECK. `SALE` must be negative, `VOID_RETURN`
positive, manual adjustments require a reason. `CORRECTION` sets an absolute count and may carry a
zero delta (a counted-but-unchanged product still produces an audit entry).

### `receipt_sequences`
Allocation inside the sale transaction:

```sql
INSERT INTO receipt_sequences(day, last_seq) VALUES (:day, 0)
  ON CONFLICT(day) DO NOTHING;
UPDATE receipt_sequences SET last_seq = last_seq + 1 WHERE day = :day
  RETURNING last_seq;
-- receipt_no = 'INV-' || :day || '-' || printf('%04d', last_seq)
```

This is atomic under `BEGIN IMMEDIATE`. Because the increment is part of the sale transaction, a
failed sale rolls the sequence back with it: no number is consumed and no gap is created. A **void**
keeps the original number permanently and never frees it for reuse. The unique index on
`sales.receipt_no` is the final guard against duplicates.

### `settings`
Values are stored as text and parsed by the typed accessor. Unknown keys are preserved but ignored.
`tax.rateBp` and `pos.maxCashierDiscountPercent` are validated on write.

## 5. Seed data (`002_seed_defaults.sql`)

- All settings from `architecture.md §10` inserted with defaults if absent.
- One category `Uncategorized` (id fixed, `sort_order = 999`) so product creation never fails for
  lack of a category.
- **No user rows.** The first Admin is created through the onboarding screen.
- Demo data (optional, developer/training only) lives in `database/seeds/demo.sql` and is applied
  only when the operator explicitly chooses "Load demo data" on first run; it uses a
  `DEMO-` SKU prefix and a marker setting `app.demoDataLoaded = true` so it can be removed.

## 6. Report queries (shape, not final SQL)

| Report | Source | Notes |
|---|---|---|
| Sales summary | `sales` where `status='COMPLETED'` and `created_at` in range | Sum subtotal/discount/tax/total, count, avg |
| Payment breakdown | `sales` grouped by `payment_method` | Count + total + share |
| Top products | `sale_items` join `sales` | Group by `product_id`, sum quantity and line total; exclude voided |
| By category | `sale_items → products → categories` | Product's *current* category (documented limitation) |
| Time series | `sales` grouped by hour (single day) or day | Empty buckets filled in the service |
| Cashier performance | `sales` grouped by `cashier_id` | Count, total, avg, voids |
| Inventory snapshot | `products` | Low stock, out of stock, stock value at cost |
| Voids | `sales` where `status='VOIDED'` | Reason, actor, original total |

**Range semantics:** `from` inclusive at local 00:00:00.000, `to` exclusive at local next-day
00:00:00.000, converted to UTC before querying. This avoids off-by-one-day errors.

## 7. Integrity invariants (each has a test)

| # | Invariant | Verified by |
|---|---|---|
| I-01 | `products.stock_qty = SUM(inventory_movements.quantity_delta)` per product | `inventory.reconcile` + integration test |
| I-02 | `sales.total = subtotal - discount + (tax if exclusive)` | DB CHECK + test |
| I-03 | `SUM(sale_items.line_total) = sales.subtotal` | Integration test on finalize |
| I-04 | `SUM(sale_items.quantity) = sales.item_count` | Integration test |
| I-05 | Receipt numbers are unique and monotonically increasing per day | Unique index + concurrency test |
| I-06 | A void restores exactly the quantities sold, once | Void test + idempotency test |
| I-07 | No sale exists without at least one line item | Service test |
| I-08 | Sales, items, movements and audit rows cannot be deleted or financially edited | Trigger tests |
| I-09 | A product with sale/movement references cannot be deleted | FK RESTRICT + service test |
| I-10 | The last active Admin cannot be removed/demoted | Service test |

## 8. Migrations and upgrades

- Runner: read `database/migrations/*.sql` in numeric order, skip versions present in
  `schema_migrations`, execute each file inside a transaction, record it.
- On launch: take a backup copy first if any migration is pending, then migrate, then verify
  `PRAGMA integrity_check` is `ok`; on failure show a blocking error and offer restore.
- `app.schemaVersion` setting is written from the highest applied migration.
- Never edit an applied migration; add a new one. Destructive changes use table-rebuild recipes
  (`CREATE TABLE new → INSERT SELECT → DROP old → RENAME`) inside one transaction with FKs off and
  a post-check.

## 9. Backup and restore

**Backup folder** `POS-Backup-YYYYMMDD-HHmmss/` containing:
- `pos.sqlite` — produced with `db.backup()` (online, consistent, includes WAL state)
- `images/` — product images and branding
- `manifest.json` — app version, schema version, created_at, row counts, checksum of the db file

**Restore:**
1. Verify the folder, manifest and SQLite header; open a read-only integrity check.
2. Require schema version ≤ app's supported version (forward-only migrations run on next launch).
3. Copy the current database to `backups/pre-restore-<timestamp>/` automatically.
4. Replace the database and images, then restart the app.
5. Refuse with `BACKUP_INVALID` and a specific reason when any check fails.

## 10. Data volume estimates (v1)

| Table | Rows/year (est.) | Bytes/row | Notes |
|---|---|---|---|
| sales | 60,000 | ~350 | 200 sales/day |
| sale_items | 240,000 | ~180 | 4 lines average |
| inventory_movements | 300,000 | ~200 | Sales + adjustments |
| audit_log | 100,000 | ~220 | Login + sensitive actions |
| products | 2,000 | ~400 | |

Projected database after a year: well under 250 MB including indexes; SQLite handles this trivially.
Retention is indefinite; the UI provides filters and pagination, and reports use date ranges.

## 11. Approved extension — product variant groups (R-13, M11)

See `specs/features/13-product-variants.md §6`, ADR-015 and
`specs/review/variants-amendment-proposal.md`. Approved 2026-12-25:

- New `product_groups` table (`id`, `name`, `option_axis`, `category_id`, `image_path`,
  `thumb_path`, `is_active`, `created_at`, `updated_at`) with
  `uq_product_groups_name (name COLLATE NOCASE)`.
- Three nullable columns on `products`: `group_id REFERENCES product_groups(id) ON DELETE RESTRICT`,
  `variant_label`, `variant_position`, with
  `uq_products_group_variant (group_id, variant_label COLLATE NOCASE) WHERE group_id IS NOT NULL`.
- Forward-only migration `003_product_variant_groups.sql` backfills nothing; existing products have
  `group_id IS NULL`, and all `sale_items`, `inventory_movements` and `audit_log` rows are untouched.
- Invariant I-01 continues to hold per `products.id` (each variant is a product row);
  `sale_items.product_id` and `inventory_movements.product_id` need no schema change.

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial database design for Phase 3 review |
| 1.1 | 2026-12-24 | Recorded proposed R-13 variant-group extension (§11). Pending approval; approved DDL unchanged. |
| 1.2 | 2026-12-25 | R-13 variant-group extension approved (§11); forward-only migration `003_product_variant_groups.sql` authorized. |
