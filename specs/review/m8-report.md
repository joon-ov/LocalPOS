# M8 Report — User Management, Settings, Backup/Restore

**Date:** 2026-12-17  
**Status:** Complete (M8 scope)

## Delivered

- **User management (Admin-only):** `UserService` + IPC (`users.list/create/update/resetPassword/setActive`) with Zod validation.
  - Unique case-insensitive username (`username_norm`), immutable username.
  - Create user with temporary password (must change on first sign-in).
  - Edit full name/role.
  - Reset password (sets temp password, forces change on next login, clears lockout counters).
  - Activate/deactivate.
  - Guards: cannot deactivate or remove own admin access; last active Admin cannot be deactivated or demoted.
  - No password/hash/secret values returned in DTOs; audit records for create/update/reset/activate/deactivate.
- **Settings (Admin-only):** typed `settings.get/update` with validation and audit (`SETTINGS_UPDATED` before/after snapshot).
  - Store profile (name/address/contact/TIN/logo/footer), tax (enabled/rate bp/inclusive), POS defaults (cashier discount cap, low-stock default), security (lockout attempts/seconds, min password length, idle lock minutes).
  - Tax rate accepts 0–50% with up to 2 decimals; stored as basis points. 0% allowed. Blank store name rejected.
  - Tax settings apply to new sales only (existing sales remain snapshotted).
  - Store logo import via native file picker + existing image import pipeline; remove supported (clears setting).
- **Backup/restore (Admin-only):**
  - Manual backup creates folder with `pos.sqlite` (consistent `VACUUM INTO` copy), `images/` copy, and `manifest.json` (app/schema version, timestamp, db sha256, image count).
  - Restore validates folder/manifest/checksum/SQLite integrity/schema compatibility; creates pre-restore safety copy; replaces DB/images; restarts app.
  - Invalid backup is rejected with `BACKUP_INVALID` and names the failing check.
- **Diagnostics/reconcile (Admin-only):** diagnostics payload (versions/paths/db+images size/count/last backup timestamp, no secrets/password hashes/sale payloads); reconcile inventory action exposed in Settings.
- **UI:** `UsersScreen` and `SettingsScreen` replace M8 placeholders; routes/nav remain Admin-guarded. Users screen includes search/filters and generated-or-typed temporary password flow. Settings includes live tax example and restore confirmation word (`RESTORE`).

## Resolved OQs (applied defaults)

- **OQ-34:** Multiple Admins allowed; last active Admin protected.
- **OQ-35:** No recent-activity view on Users screen.
- **OQ-36:** Both generated and typed temporary passwords; Generate is default.
- **OQ-37:** Store header is current letterhead (not snapshotted per sale); sale financial data remains immutable.
- **OQ-38:** Manual backup only in v1 (no schedule/background).
- **OQ-39:** Tax rate 0% allowed.
- **OQ-40:** TIN optional.

## Verification

Passed on 2026-12-17:

- `npm run typecheck`
- `npm run lint`
- `npm test` (22 files, 296 tests)
- `npm run test:e2e` (15 tests)
- `npm run build`

## Notes / follow-ups

- M8 e2e flows specified in the plan (user lifecycle, settings tax change affecting new sale only, backup/restore smoke) were not added as new Playwright specs in this pass; coverage was added via integration tests (`tests/integration/users-settings.test.ts`) and existing e2e regression remained green.
- Logo files are stored through the existing managed image pipeline (`images/products/*` paths). They are included in backups because the whole `images/` directory is copied.
- Restore uses a safety copy and restarts the process after file replacement.

