# M9 Report — Hardening, Accessibility, Packaging, Release Candidate Prep

**Date:** 2026-12-17  
**Status:** Partial (macOS RC prep complete; Windows installer smoke test pending)

## Delivered

- **Accessibility hardening (targeted):**
  - Added modal focus trap (Tab/Shift+Tab cycle) and focus fallback for dialogs (`src/renderer/components/ui/Modal.tsx`).
  - Existing global `:focus-visible` outline and input focus-ring styles retained/verified.
- **Packaging config hardened:**
  - `electron-builder.yml` explicitly targets macOS `dmg` (`arm64`, `x64`) and Windows `nsis` (`x64`).
  - Added note: no `asarUnpack` needed because the app uses Node built-in `node:sqlite` (no native addon).
- **Performance/scale evidence (synthetic):**
  - Added `tests/integration/perf-scale.test.ts` (100k completed sales + 100k sale items) validating core report queries return correct aggregates within a generous bound on dev machine.
- **Docs/release metadata:**
  - Added `CHANGELOG.md` (0.1.0 RC summary).
  - Added known limitations/release notes to `README.md` (Windows smoke-test blocker noted).
- **Regression confidence:** full unit/integration + full Playwright E2E suite green after M9 changes.

## Verification

Passed on 2026-12-17:

- `npm run typecheck`
- `npm run lint`
- `npm test` (23 files, 297 tests) — includes new 100k synthetic perf/scale test
- `npm run test:e2e` (18 tests)
- `npm run build`

## Constitution Article 8 quick audit (M9)

- No new dependency added.
- No network/device integration code paths added (`fetch/axios/net/serialport/printer` search: comments only).
- Payment methods remain manual records; receipt export remains file save (no print dialog/printer API).
- Sales remain immutable/void-based in existing implementation.
- Money remains integer centavos; no float currency math introduced.
- Permission checks remain in main-process guarded IPC/services.
- Sales three-column layout unchanged.

## macOS packaged smoke (2026-12-17)

- Built unsigned packaged macOS arm64 app via `electron-builder --mac --dir --arm64` (code signing skipped; no Developer ID cert in environment).
- Automated Playwright smoke against packaged `POS System.app` (clean temp `POS_DB_PATH`/`POS_USER_DATA`) passed:
  - first-run setup -> dashboard
  - login
  - create category/product
  - complete cash sale
  - backup creation (manifest + db present)
  - restore (relaunch suppressed) + relaunch + restored settings verified

## macOS DMG smoke (2026-12-17)

- Built unsigned arm64 DMG: `release/POS System-0.1.0-arm64.dmg` (`electron-builder --mac dmg --arm64`; signing skipped).
- Mounted DMG, copied `POS System.app` to a temp install directory (drag-install simulation), removed quarantine attribute, launched the copied app with clean temp `POS_DB_PATH`/`POS_USER_DATA`.
- Smoke passed: first-run setup -> dashboard.
- Caveats: not a human Finder drag-install on a clean macOS user account; no code signing/notarization; only arm64 DMG built/smoked (x64 not built on this run).

## Windows build prep (2026-12-17)

- Built unsigned Windows NSIS x64 installer on macOS: `release/POS System-0.1.0-x64.exe` (and blockmap) via `electron-builder --win nsis --x64`.
- Prepared Windows smoke checklist: `specs/review/windows-smoke-checklist.md`.
- Execution still required on a real clean Windows profile (R-09).

## Not completed / release blockers

- **Windows installer smoke test on a clean Windows profile not run** (dev machine is macOS; R-09). Unsigned NSIS x64 artifact built; checklist prepared; execution pending.
- **macOS DMG human smoke** on a clean user account (Finder drag-install, launch without env overrides) not performed; automated drag-copy + launch smoke passed.
- **Code signing/notarization** not configured/verified (macOS/Windows builds unsigned).
- **macOS x64 DMG** not built/smoked in this pass (config includes x64; arm64 only verified).
- **Formal screen-reader/manual accessibility audit** not performed; only targeted code-level a11y hardening and existing automated/e2e checks were run.
- **`traceability.md` not fully re-audited/marked verified** in this pass.
- **NFR performance on reference hardware** not measured; only synthetic automated query check was added.

## Recommended next steps

1. Run packaged installer smoke tests on clean macOS and Windows profiles (first-run setup, login, sale, backup/restore, reopen).
2. Perform manual keyboard/screen-reader pass across all screens and fix any P1/P2 findings.
3. Update `specs/review/traceability.md` with M7/M8/M9 verification evidence.
4. If clean, mark M9 complete and tag RC.
