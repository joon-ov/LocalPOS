# Database

Versioned SQL migrations and seed data. Implemented at **M0**.

## Files

| File | Purpose |
|---|---|
| `migrations/001_init.sql` | Full schema from `specs/database-design.md §3` (tables, indexes, triggers) |
| `migrations/002_seed_defaults.sql` | Settings defaults + `Uncategorized` category (idempotent) |
| `migrations/003_….sql` | Any later forward-only change |
| `seeds/demo.sql` | Optional training/demo catalog (never auto-applied) |

## Rules

- Forward-only, numeric prefixes, never edit an applied migration.
- Each migration runs inside a transaction and is recorded in `schema_migrations` by
  `src/main/db/migrate.ts`.
- Do **not** enable `PRAGMA recursive_triggers` (the `updated_at` triggers rely on it being off).
  `src/main/db/connection.ts` asserts it is OFF and a test verifies it.
- Money columns are INTEGER centavos; timestamps are TEXT ISO-8601 UTC.
- The database lives at `{userData}/pos.sqlite`, never in the repository. Local copies are gitignored.
- A pre-migration backup copy is written to `{userData}/backups/migrations/` when pending migrations
  are applied to an existing file.

## Adding a migration

1. Add `NNN_description.sql` (next number, never reuse).
2. Add it to `MIGRATIONS` in `src/main/db/migrate.ts` (the runner checks ordering).
3. Extend `tests/integration/migrations.test.ts` with the new tables/settings.
4. Bump `LATEST_SCHEMA_VERSION` implicitly (it is derived from the list) and note the change in
   `specs/database-design.md`.
