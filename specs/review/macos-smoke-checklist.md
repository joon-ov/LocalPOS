# macOS Smoke Checklist (M9)

**Target artifact:** `release/POS System-0.1.0-arm64.dmg` (unsigned)  
**Build status:** Built on macOS (2026-12-17). Automated packaged-app smoke passed; **human DMG/install smoke pending**.  
**Goal:** Verify macOS install/launch and core flows on a clean profile.

## Already automated (2026-12-17)

- [x] Packaged `POS System.app` (arm64, unsigned `--dir` build) launches on clean temp data.
- [x] First-run setup -> dashboard.
- [x] Login.
- [x] Category/product creation.
- [x] Cash sale completion.
- [x] Backup creation (`manifest.json` + `pos.sqlite`).
- [x] Restore + relaunch + restored settings verified.
- [x] DMG built, mounted, app copied (drag-install simulation), copied app launched, setup -> dashboard passed.

## A. Pre-flight

- [ ] Test on a clean macOS user account (or a machine/profile with no prior POS System data).
- [ ] Record macOS version and chip (arm64/x64).
- [ ] Confirm artifact is the expected build: `POS System-0.1.0-arm64.dmg`.
- [ ] (Optional) Verify checksum/hash of the DMG.

## B. DMG install (human)

- [ ] Open/mount `POS System-0.1.0-arm64.dmg`.
- [ ] Confirm DMG contains `POS System.app` (and Applications link if present).
- [ ] Drag `POS System.app` to Applications (or a test folder).
- [ ] Eject DMG.
- [ ] Launch installed app.
- [ ] If Gatekeeper warns because app is unsigned, record the exact prompt/steps used to open it.

## C. First-run / Auth (clean profile)

- [ ] App opens to first-run setup wizard.
- [x] Complete setup (store name + admin account).
- [x] Lands on Dashboard.
- [x] Quit and relaunch: login screen appears.
- [x] Sign in works.
- [x] Wrong password shows clear error; no crash.

## D. Core flow smoke

- [ ] Create category and product.
- [ ] Open Sales, add product to cart, complete Cash sale.
- [ ] Receipt preview/success shows correct total/change.
- [ ] Open History, view receipt, export PDF and PNG via save dialog; files open correctly.
- [ ] Confirm stock decreased.

## E. Backup / Restore

- [ ] Settings: create backup to a chosen folder.
- [ ] Confirm backup folder contains `manifest.json` and `pos.sqlite` (and `images/` if applicable).
- [ ] Change a visible setting after backup (e.g. store name).
- [ ] Restore backup; confirm validation/confirmation and restart.
- [ ] After restart/login, confirm restored value is back.

## F. Safety / constraints (spot check)

- [ ] No printer dialog appears during receipt export.
- [ ] App works offline (normal local flow).
- [ ] No unexpected permission prompts (camera/mic/contacts/etc.).
- [ ] App data is created under the normal macOS user data location for the app (expected for Electron).

## G. Exit criteria

- [ ] DMG mount + drag install + launch passes.
- [ ] Setup/login/sale/receipt export/backup/restore all pass.
- [ ] No P1/P2 defects.
- [ ] Record evidence (screenshots/notes) and update `specs/review/m9-report.md`.
