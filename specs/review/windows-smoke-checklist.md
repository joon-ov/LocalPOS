# Windows Installer Smoke Checklist (M9 / R-09)

**Target artifact:** `release/POS System-0.1.0-x64.exe` (NSIS, x64, unsigned)  
**Build status:** Built on macOS (2026-12-17); **not smoke-tested on Windows**.  
**Goal:** Verify installer and core flows on a clean Windows user profile.

## A. Pre-flight

- [ ] Test on a clean Windows 10/11 x64 user profile (no prior POS System install/data).
- [ ] Confirm machine has no required dev tools (Node/Electron) installed for the test.
- [ ] Record Windows version, build, and machine notes.
- [ ] Verify artifact checksum/hash matches the build output.

## B. Install

- [ ] Run `POS System-0.1.0-x64.exe`.
- [ ] If SmartScreen/unsigned warning appears, record the exact prompt and proceed only on test machine.
- [ ] Confirm install directory selection works (NSIS allows custom dir).
- [ ] Confirm Start Menu/Desktop shortcut created (per installer options).
- [ ] Launch app from shortcut.

## C. First-run / Auth (clean profile)

- [ ] App opens to first-run setup wizard (no existing DB).
- [ ] Complete setup (store name + admin account).
- [ ] Lands on Dashboard.
- [ ] Log out / close app / relaunch: login screen appears (no auto-login).
- [ ] Sign in with created admin works.
- [ ] Wrong password shows clear error; no crash.

## D. Core flow smoke

- [ ] Create category and product.
- [ ] Open Sales, add product to cart, complete Cash sale.
- [ ] Receipt preview/success shows correct total/change.
- [ ] Open History, view receipt, export PDF and PNG (save dialog), files open.
- [ ] Check stock decreased (Inventory/Products).

## E. Backup / Restore

- [ ] Settings: create backup to a user-selected folder.
- [ ] Confirm backup folder contains `manifest.json` and `pos.sqlite`.
- [ ] Change a visible setting (e.g., store name) after backup.
- [ ] Restore the backup folder; confirm restore validation + restart.
- [ ] After restart/login, confirm restored value is back.

## F. Safety / constraints (spot check)

- [ ] No printer dialog appears during receipt export.
- [ ] No external network required for normal operation (if feasible, observe with firewall/net monitor).
- [ ] App data stored under expected Windows userData path (`%APPDATA%`/Electron app data).
- [ ] Uninstall leaves/no-unexpected behavior documented (optional; decide policy).

## G. Exit criteria

- [ ] Install + launch passes on clean profile.
- [ ] Setup/login/sale/receipt export/backup/restore all pass.
- [ ] No P1/P2 defects.
- [ ] Record evidence (screenshots/log path/notes) in `specs/review/m9-report.md` or a Windows smoke note.
