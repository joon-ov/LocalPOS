-- ============================================================
-- 002_seed_defaults.sql — settings defaults + Uncategorized category
-- Source of truth: specs/database-design.md §5, specs/architecture.md §10
--
-- Idempotent: INSERT … ON CONFLICT DO NOTHING, so re-running never
-- overwrites an operator's stored value.
-- No user rows: the first Admin is created through onboarding.
-- ============================================================

INSERT INTO settings (key, value, updated_at) VALUES
  ('store.name',                     'My Store',                        strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('store.address',                  '',                                strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('store.contact',                  '',                                strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('store.tin',                      '',                                strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('store.logoPath',                 '',                                strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('store.receiptFooter',            'Thank you for your purchase!',    strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('tax.enabled',                    'true',                            strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('tax.rateBp',                     '1200',                            strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('tax.inclusive',                  'false',                           strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('pos.maxCashierDiscountPercent',  '10',                              strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('pos.lowStockThresholdDefault',   '5',                               strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('security.lockoutAttempts',       '5',                               strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('security.lockoutSeconds',        '60',                              strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('security.minPasswordLength',     '8',                               strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('security.idleLockMinutes',       '15',                              strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('app.schemaVersion',              '0',                               strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('app.demoDataLoaded',             'false',                           strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT(key) DO NOTHING;

-- Default category so product creation never fails for lack of a category.
INSERT INTO categories (id, name, sort_order, is_active, created_at, updated_at)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Uncategorized',
  999,
  1,
  strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
)
ON CONFLICT(id) DO NOTHING;
