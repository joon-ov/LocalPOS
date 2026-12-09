# Tests

| Folder | Tool | Scope |
|---|---|---|
| `unit/` | Vitest | Pure logic: money/pricing, validators, cart reducer, date ranges |
| `integration/` | Vitest + in-memory SQLite | Migrations, repositories, services, transactions, permissions, reports |
| `e2e/` | Playwright `_electron` | Real window: setup, login, sale, receipt, history, void, settings, backup/restore |

## What exists at M0

| File | Proves |
|---|---|
| `unit/money.test.ts` | Centavo parsing/formatting, single half-up rounding point, basis-point tax math |
| `integration/migrations.test.ts` | Versions 1–2 applied and recorded, tables/indexes seeded, idempotent re-run, sale/item/ledger/audit immutability triggers, `updated_at` trigger safety, sale CHECK constraints |
| `e2e/smoke.spec.ts` | The built Electron app launches, opens a fresh DB, and renders the M0 screen through the preload bridge |

## Conventions

- Integration tests create a fresh database per suite by running the real migrations; no shared state.
- A test that mutates the clock uses an injectable clock; no fixed sleeps.
- Test names mirror acceptance-criterion IDs where practical, e.g.
  `sales.finalize-is-idempotent (AC-SALES-15)`.
- Money assertions compare integer centavos, never formatted strings.
- The compliance suite asserts no network API is reachable and no print API is called during export.

Run: `npm test` (unit + integration), `npm run test:e2e` (builds first).
