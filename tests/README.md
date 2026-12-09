# Tests

| Folder | Tool | Scope |
|---|---|---|
| `unit/` | Vitest | Pure logic: pricing, money, validators, cart reducer, date ranges |
| `integration/` | Vitest + temporary SQLite | Migrations, repositories, services, transactions, permissions, reports |
| `e2e/` | Playwright `_electron` | Real window: setup, login, sale, receipt, history, void, settings, backup/restore |

## Conventions

- Integration tests create a fresh database per suite by running the real migrations; no shared state.
- A test that mutates the clock uses an injectable clock; no fixed sleeps.
- Test names mirror acceptance-criterion IDs where practical, e.g.
  `sales.finalize-is-idempotent (AC-SALES-15)`.
- Money assertions compare integer centavos, never formatted strings.
- The compliance suite asserts no network API is reachable and no print API is called during export.

Run (once scaffolded): `npm test`, `npm run test:e2e`.
