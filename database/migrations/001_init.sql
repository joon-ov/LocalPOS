-- ============================================================
-- 001_init.sql — initial schema
-- Source of truth: specs/database-design.md §3
-- Forward-only. Never edit once applied.
-- ============================================================
PRAGMA foreign_keys = ON;

-- Owned here (IF NOT EXISTS) so the migration runner and a fresh
-- database created from this file agree on the same table.
CREATE TABLE IF NOT EXISTS schema_migrations (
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
-- NOTE: SQLite's recursive_triggers must stay OFF (default), otherwise
-- the inner UPDATE re-fires this trigger forever. Asserted by a test.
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
