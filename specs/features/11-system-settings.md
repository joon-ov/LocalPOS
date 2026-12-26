# Feature 11 — System Settings

**Module:** R-11 · **Version:** 1.2 · **Status:** Implemented (M8; logo display amendment 2026-12-23)
**Depends on:** settings store, backup, auth · **Affects:** sales, receipts, reports, security
**Related:** `ui-design.md §7.9`, `database-design.md §9`, `architecture.md §10` (typed keys)

---

## 1. Description

Admin-only configuration of the store identity, tax, discount limits, receipt footer, security
policy, and data operations (backup, restore, reconcile, diagnostics). Settings are validated,
audited, and applied consistently across the app.

Two rules keep history trustworthy:

- **Tax and discount settings apply to future sales only.** Each sale stores the rate and
  inclusivity it used.
- **The store profile is a letterhead.** Changing the store name/address/TIN changes the header shown
  on *all* receipts, including past ones, but never changes their line items, amounts, payment data
  or receipt numbers. This is deliberate and documented (see OQ-37 to change it).

## 2. Scope

**In:** store profile and logo, tax enabled/rate/inclusivity, cashier discount cap, default low-stock
threshold, receipt footer, security policy (lockout, password length, idle lock), backup, restore,
inventory reconcile, diagnostics/about.

**Out:** per-product tax, multiple tax rates, multi-currency, user management (separate module),
printer/device settings (forbidden), network/cloud settings, theme editor, language switching,
license/activation.

## 3. Actors and permissions

| Action | Cashier | Manager | Admin |
|---|:--:|:--:|:--:|
| View store name/logo (implicitly) | ✅ | ✅ | ✅ |
| Open Settings | ❌ | ❌ | ✅ |
| Edit any setting | ❌ | ❌ | ✅ |
| Create backup | ❌ | ❌ | ✅ |
| Restore backup | ❌ | ❌ | ✅ |
| Reconcile inventory | ❌ | ❌ | ✅ |

## 4. Functional requirements

### 4.1 Store

| ID | Requirement |
|---|---|
| FR-SET-01 | Store name (required, 1–80), address (≤ 200, 3 lines), contact (≤ 60), TIN (≤ 30), logo (png/jpg/webp ≤ 2 MB) and receipt footer (≤ 200, 3 lines) are editable and used immediately. |
| FR-SET-02 | Uploading a logo validates (PNG/JPG/WebP, ≤ 2 MB, ≤ 4000 px per side), re-encodes to WebP, and stores it at `userData/images/branding/logo.webp`. It is displayed in the Settings preview, the app top bar, and the receipt header (draft, final and exported). Remove deletes the file and restores the default `₱` POS mark. |
| FR-SET-03 | The receipt footer is rendered as plain text (no HTML/links) and appears on draft, final and exported receipts. |

### 4.2 Tax and discounts

| ID | Requirement |
|---|---|
| FR-SET-04 | Tax can be enabled/disabled; when enabled the rate is entered as a percentage with up to 2 decimals (0.00–50.00) and stored as basis points. |
| FR-SET-05 | A **prices include tax** toggle switches the computation between exclusive (default) and inclusive, with a live example for a ₱100.00 item showing the tax and total under the chosen settings. |
| FR-SET-06 | The cashier discount cap is 0–100% (integer or 1 decimal), default 10%; 0 disables cashier discounts entirely. |
| FR-SET-07 | The default low-stock threshold is 0–1,000,000, default 5, applied to newly created products only. |
| FR-SET-08 | Saving tax settings never modifies existing sales; a confirmation banner says "Applies to new sales only." |

### 4.3 Security

| ID | Requirement |
|---|---|
| FR-SET-09 | Lockout attempts 3–10 (default 5), lockout duration 30–600 s (default 60), minimum password length 8–32 (default 8), idle lock 5–120 min (default 15). |
| FR-SET-10 | Reducing the minimum password length does not affect existing passwords; it applies at the next password change. |
| FR-SET-11 | Security changes are audited (`SETTINGS_UPDATED`) with the changed keys and old/new values (no secrets involved). |

### 4.4 Data

| ID | Requirement |
|---|---|
| FR-SET-12 | Display the database path and size, images folder size, and schema version. |
| FR-SET-13 | **Create backup** opens a folder picker, writes `POS-Backup-YYYYMMDD-HHmmss/` with `pos.sqlite` (consistent online copy), `images/`, and `manifest.json` (app version, schema version, timestamp, row counts, SHA-256 of the database). Shows the resulting path. |
| FR-SET-14 | **Restore backup** opens a folder picker, validates the manifest, SQLite header, integrity and schema compatibility, then automatically copies the current database to `backups/pre-restore-<timestamp>/` before replacing data, and requires an app restart. |
| FR-SET-15 | Restore requires a typed confirmation of `RESTORE` and a warning that current data will be replaced. |
| FR-SET-16 | Invalid/unreadable/incompatible backups are refused with `BACKUP_INVALID` and a specific reason; nothing is replaced. |
| FR-SET-17 | **Reconcile inventory** runs the read-only check and shows the result (all match / N mismatches with details). No automatic repair. |
| FR-SET-18 | **About** shows app version, Electron/Chromium/Node versions, schema version, database location, and a **Copy diagnostics** button that copies a plain-text block (no customer data, no passwords). |
| FR-SET-19 | Backup and restore are audited (`BACKUP_CREATED`, `RESTORE_COMPLETED`, `RESTORE_FAILED`). |

## 5. User interactions

### 5.1 Change tax

1. Settings → **Tax & discounts**.
2. Sets rate `12`, exclusive, cap `10`, threshold `5`.
3. The example card shows both modes side by side:
   **Exclusive** — "₱100.00 item + VAT ₱12.00 = ₱112.00";
   **Inclusive** — "₱100.00 item includes VAT ₱10.71 (net ₱89.29)".
4. Save → toast "Settings saved. Applied to new sales only."
5. The next sale uses 12%; an earlier receipt still displays the rate it used.

### 5.2 Add or remove a logo

1. Store → **Upload logo** → chooses a PNG, JPG or WebP (≤ 2 MB, ≤ 4000 px per side).
2. The image is re-encoded to `images/branding/logo.webp` and shown immediately in the Settings
   preview; Save persists `store.logoPath = 'images/branding/logo.webp'`.
3. The app top bar and receipt header update immediately (draft, final and exported receipts, same
   letterhead rule). Old receipts show the current logo as well.
4. **Remove** clears preview immediately; Save clears `store.logoPath`, deletes
   `images/branding/logo.webp`, and restores the default `₱` POS mark in the top bar and receipts.

### 5.3 Backup

1. Data → **Create backup** → chooses `~/Documents`.
2. Progress: "Copying database… Copying images… Writing manifest…"
3. Toast "Backup created" with the folder path and a **Show in folder** action.

### 5.4 Restore

1. Data → **Restore backup** (danger zone).
2. Warning lists what will be replaced; types `RESTORE`.
3. Chooses the backup folder.
4. Validation runs; on success the app writes a pre-restore copy, replaces data, and shows
   "Restore complete. The app will restart." → restarts to login.
5. On failure, a specific message is shown and data is untouched.

### 5.5 Reconcile

1. Data → **Reconcile inventory**.
2. Runs; result "All 148 stock balances match the ledger." or a table of mismatches.
3. Copy details available for support.

## 6. Inputs

| Key | Type | Constraints | Default |
|---|---|---|---|
| `store.name` | string | 1–80, required | "My Store" |
| `store.address` | string | ≤ 200 | "" |
| `store.contact` | string | ≤ 60 | "" |
| `store.tin` | string | ≤ 30 | "" |
| `store.logoPath` | managed relative path | `images/branding/logo.webp` only; source png/jpg/webp ≤ 2 MB, ≤ 4000 px | `""` |
| `store.receiptFooter` | string | ≤ 200, ≤ 3 lines | "Thank you for your purchase!" |
| `tax.enabled` | boolean | — | true |
| `tax.rateBp` | integer | 0–5000 | 1200 |
| `tax.inclusive` | boolean | — | false |
| `pos.maxCashierDiscountPercent` | integer | 0–100 | 10 |
| `pos.lowStockThresholdDefault` | integer | 0–1,000,000 | 5 |
| `security.lockoutAttempts` | integer | 3–10 | 5 |
| `security.lockoutSeconds` | integer | 30–600 | 60 |
| `security.minPasswordLength` | integer | 8–32 | 8 |
| `security.idleLockMinutes` | integer | 5–120 | 15 |

## 7. Outputs

- Updated typed settings and an audit row per save.
- Backup folder path; restore triggers `restartRequired`.
- Reconcile result `{ checked, mismatches[] }`.
- Diagnostics text block.

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-SET-01 | All numeric fields are range-checked in the renderer and again in main. |
| VR-SET-02 | Tax rate accepts `12`, `12.5`, `12.50`; rejects `12.555`, negatives and > 50. |
| VR-SET-03 | Store name cannot be blank or whitespace-only. |
| VR-SET-04 | Footer and address are sanitized as text; HTML tags render literally or are stripped (decided: stored as plain text and rendered with `white-space: pre-wrap`). |
| VR-SET-05 | Logo files are validated by magic bytes/dimensions and decoded before re-encoding, not by extension; SVG is rejected (script risk). Renderer-supplied `store.logoPath` must equal the managed `images/branding/logo.webp` and the file must exist. |
| VR-SET-06 | Changing `security.minPasswordLength` below the current user's password length is allowed; it does not lock anyone out. |
| VR-SET-07 | Backup restore validates the manifest checksum, SQLite integrity, and schema version ≤ the app's supported maximum. |
| VR-SET-08 | Restore requires the exact confirmation word and a validated source; no partial replacement. |

## 9. Error handling

| Condition | Code | Message |
|---|---|---|
| Out-of-range value | `VALIDATION_ERROR` | Inline: e.g. "Enter a rate between 0 and 50." |
| Blank store name | `VALIDATION_ERROR` | "Store name is required." |
| Invalid logo | `VALIDATION_ERROR` | "Use a PNG, JPG or WebP under 2 MB." |
| Non-Admin caller | `FORBIDDEN` | "Only administrators can change settings." |
| Backup write failure | `IO_ERROR` | "Backup could not be created. Check the folder and free space." |
| Invalid backup folder | `BACKUP_INVALID` | Specific reason: manifest missing, checksum mismatch, unreadable DB, unsupported schema version |
| Restore DB replace failure | `DB_ERROR` | Original database preserved; "Restore failed. Your current data is unchanged." |
| Reconcile mismatch | — | Informational report; no error dialog |
| Settings save DB failure | `DB_ERROR` | "Settings were not saved." + retry |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-SET-01 | Only Admins can open Settings; other roles get `FORBIDDEN` from IPC. |
| AC-SET-02 | Store name, address, contact, TIN, logo and footer appear on the receipt exactly as configured. |
| AC-SET-03 | Changing the tax rate changes only subsequent sales; an existing sale's stored rate and totals are unchanged. |
| AC-SET-04 | The live example matches the pricing module for exclusive and inclusive modes. |
| AC-SET-05 | A cashier discount cap of 0% blocks all cashier discounts. |
| AC-SET-06 | Security ranges are enforced in both renderer and main; an out-of-range value is rejected. |
| AC-SET-07 | A backup folder is created with database, images and manifest; the manifest checksum matches the database file. |
| AC-SET-08 | Restoring a valid backup preserves all data, creates a pre-restore copy, and restarts the app. |
| AC-SET-09 | Restoring an invalid folder changes nothing and names the failed check. |
| AC-SET-10 | Reconcile reports a healthy ledger as all-matching and detects a corrupted balance. |
| AC-SET-11 | Diagnostics contain versions and paths but no passwords, hashes or sale payloads. |
| AC-SET-12 | Every settings change, backup and restore is audited. |
| AC-SET-13 | A blank or whitespace-only store name is rejected. |
| AC-SET-14 | An uploaded logo appears in the Settings preview, app top bar and receipt header; removing it deletes the branding file and restores the default `₱` POS mark in all three places. |

## 11. Out of scope

Printer/device configuration (forbidden), network, cloud, or auto-update settings, multi-currency,
multi-tax, theme/language customization, license activation, customer-facing display configuration,
user management (separate module), scheduled backups.

## 12. Open questions (resolved)

- **OQ-37** Should the store header be snapshotted per sale instead of using the current letterhead?
  **Decided (M8):** current letterhead. Store profile/logo/footer render from current settings;
  sale line/tax/total/payment/receipt-number data remains immutable.
- **OQ-38** Should backups be automatic on exit or on a schedule? **Decided (M8):** manual only in v1.
  No background/scheduled backups; no dashboard reminder implemented in M8.
- **OQ-39** Should tax rate allow 0%? **Decided (M8):** yes. 0% is allowed (equivalent to no tax).
- **OQ-40** Should the TIN be required? **Decided (M8):** optional.
- **OQ-41** What is the default POS logo when no logo is uploaded? **Decided (2026-12-23):**
  the existing `₱` brand tile used in the app rail. It renders as the default mark in the app top
  bar, Settings preview and receipt header; an uploaded logo replaces it everywhere.

## 13. Test notes

- Unit: settings schema ranges, tax example math, footer sanitization, manifest validation helper.
- Integration: partial update preserves other keys; tax change does not alter sales; backup/restore
  round-trip in a temp directory; corrupt manifest and checksum mismatch rejected; audit rows.
- E2E: change tax → new sale uses it → old receipt unchanged; backup → modify data → restore →
  original data returns after restart; upload logo → displayed in Settings preview, app top bar and
  receipt header → persists across restart → invalid file rejected → Remove restores default mark.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification |
| 1.1 | 2026-12-17 | Resolved OQ-37/38/39/40; marked implemented for M8 (manual backup/restore, letterhead settings, 0% tax allowed, optional TIN). |
| 1.2 | 2026-12-23 | Resolved OQ-41 (default `₱` POS mark); logo now stored at `images/branding/logo.webp`, displayed in app top bar, Settings preview and receipt header, and restored to default on removal; added AC-SET-14. |
