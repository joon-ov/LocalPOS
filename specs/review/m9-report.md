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

## Not completed / release blockers

- **Windows installer smoke test on a clean Windows profile not run** (dev machine is macOS; R-09). `nsis` x64 config is present but unverified on Windows.
- **macOS installer smoke test** (clean-profile install/open/setup/backup-restore) not formally executed as packaged DMG in this pass; build config is prepared.
- **Formal screen-reader/manual accessibility audit** not performed; only targeted code-level a11y hardening and existing automated/e2e checks were run.
- **`traceability.md` not fully re-audited/marked verified** in this pass.
- **NFR performance on reference hardware** not measured; only synthetic automated query check was added.

## Recommended next steps

1. Run packaged installer smoke tests on clean macOS and Windows profiles (first-run setup, login, sale, backup/restore, reopen).
2. Perform manual keyboard/screen-reader pass across all screens and fix any P1/P2 findings.
3. Update `specs/review/traceability.md` with M7/M8/M9 verification evidence.
4. If clean, mark M9 complete and tag RC.
