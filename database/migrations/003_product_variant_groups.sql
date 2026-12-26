-- ============================================================
-- 003_product_variant_groups.sql — product variant groups (R-13)
-- Source of truth: specs/features/13-product-variants.md §6,
--                  specs/database-design.md §11
-- Forward-only. Never edit once applied. Backfills nothing.
-- ============================================================
PRAGMA foreign_keys = ON;

CREATE TABLE product_groups (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL COLLATE NOCASE,
  option_axis TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  image_path  TEXT,
  thumb_path  TEXT,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE UNIQUE INDEX uq_product_groups_name ON product_groups(name COLLATE NOCASE);
CREATE INDEX idx_product_groups_category ON product_groups(category_id, is_active);

ALTER TABLE products ADD COLUMN group_id TEXT REFERENCES product_groups(id) ON DELETE RESTRICT;
ALTER TABLE products ADD COLUMN variant_label TEXT;
ALTER TABLE products ADD COLUMN variant_position INTEGER NOT NULL DEFAULT 0 CHECK (variant_position >= 0);

CREATE UNIQUE INDEX uq_products_group_variant
  ON products(group_id, variant_label COLLATE NOCASE)
  WHERE group_id IS NOT NULL;
CREATE INDEX idx_products_group ON products(group_id, variant_position);

CREATE TRIGGER trg_product_groups_updated
AFTER UPDATE ON product_groups FOR EACH ROW
BEGIN UPDATE product_groups SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;
