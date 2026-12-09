# Database

Versioned SQL migrations and seed data. **Implementation begins in M0; this folder is intentionally
empty of SQL until the specification is approved.**

## Files (planned)

| File | Purpose |
|---|---|
| `migrations/001_init.sql` | Full schema from `specs/database-design.md §3` |
| `migrations/002_seed_defaults.sql` | Settings defaults + `Uncategorized` category |
| `migrations/003_….sql` | Any later forward-only change |
| `seeds/demo.sql` | Optional training/demo catalog (never auto-applied) |

## Rules

- Forward-only, numeric prefixes, never edit an applied migration.
- Each migration runs inside a transaction and is recorded in `schema_migrations`.
- Do **not** enable `PRAGMA recursive_triggers` (the `updated_at` triggers rely on it being off).
- Money columns are INTEGER centavos; timestamps are TEXT ISO-8601 UTC.
- The database lives at `{userData}/pos.sqlite`, never in the repository. Local copies are gitignored.
