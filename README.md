# POS System — GUI-Based Point of Sale

An offline, single-station, desktop Point-of-Sale application for retail use. Sales, products,
inventory, payments recording, digital receipts, history, reporting, authentication and user
management — all through the graphical interface, with **no hardware integration of any kind**.

> **Status: Phase 1–3 complete (specification). M0–M7 implemented and verified (M0 scaffold, M1 auth/onboarding/shell, M2 catalog, M3 inventory, M4 sales core, M5 receipts, M6 history/void, M7 dashboard/reports).**
> Next milestone: M9 — hardening, accessibility, packaging, release candidate (M8 complete).
> See [`specs/review/phase-3-review.md`](specs/review/phase-3-review.md),
> [`specs/review/m0-report.md`](specs/review/m0-report.md),
> [`specs/review/m1-report.md`](specs/review/m1-report.md),
> [`specs/review/m2-report.md`](specs/review/m2-report.md),
> [`specs/review/m3-report.md`](specs/review/m3-report.md),
> [`specs/review/m4-report.md`](specs/review/m4-report.md),
> [`specs/review/m5-report.md`](specs/review/m5-report.md),
> [`specs/review/m6-report.md`](specs/review/m6-report.md) and
> [`specs/review/m7-report.md`](specs/review/m7-report.md).

---

## 1. What this is

| | |
|---|---|
| Type | GUI desktop application (Electron window), offline, single workstation |
| Users | Admin, Manager, Cashier (role-based) |
| Data | Local SQLite database file on the workstation |
| Network | Not required for POS operations. No cloud, no payment gateway, no telemetry; one Admin-only update check/download to public GitHub Releases (ADR-014) |
| Hardware | None. No scanners, printers, drawers, or card terminals |

## 2. Hardware & integration constraints (non-negotiable)

The following are **explicitly out of scope** and must never be added without a written
specification change: barcode scanners, receipt printers, cash drawers, physical card terminals,
payment gateways, and any automatic hardware communication.

Payment methods (Cash, GCash, Maya, Credit/Debit Card) are **recorded manually** by the cashier.
Receipts are **rendered digitally** inside the application.

## 3. Documentation map

```
specs/
  constitution.md          Governing principles, non-negotiables, definition of done
  requirements.md          Product scope, module requirements, NFRs, open questions
  architecture.md          Stack, process model, IPC contracts, security, error strategy
  database-design.md       Full logical schema, DDL, indexes, integrity rules, migrations
  ui-design.md             Design tokens, shell, and the approved three-column Sales layout
  implementation-plan.md   Milestones, build order, test gates, risks
  features/                One specification per system module
  review/                  Phase 3 review report + requirement traceability matrix
docs/
  00-environment-report.md Verified toolchain on this machine
  01-technology-stack.md   Stack recommendation and rationale
  02-decisions.md          Architecture decision records (ADRs)
  03-glossary.md           Shared vocabulary
  reference/               Reference material (screenshots, notes)
```

## 4. Stack (short form)

Electron 45 · React 19 · TypeScript 5.9 · Vite 8 (`electron-vite`) · Tailwind CSS 4 ·
SQLite (`node:sqlite`) · Zustand · Zod · Recharts · Vitest · Playwright.
Full rationale and rejected alternatives: [`docs/01-technology-stack.md`](docs/01-technology-stack.md).

## 5. Repository layout

```
src/
  main/       Electron main process
    index.ts      app lifecycle, single-instance lock, window, menu, CSP/network guards
    db/           connection + pragmas, migration runner, transactions, driver port
    ipc/          trusted-sender guard, Result envelope, channel registration
    services/     business rules (settings, auth, session, audit; sales, inventory… later)
    logger.ts     rotating app.log writer
  preload/    contextBridge surface exposed to the renderer (the only IPC entry point)
  renderer/   React UI (Tailwind tokens, auth screens, app shell, module placeholders)
  shared/     Types, constants, money helpers shared by all three
database/
  migrations/ 001_init.sql, 002_seed_defaults.sql (forward-only)
  seeds/      Optional demo data (never auto-applied)
tests/
  unit/       Pure logic, money math, validation
  integration/ Services against a temporary SQLite database
  e2e/        Playwright driving the real Electron app
assets/       App icons, logo, placeholder product images
docs/         Engineering notes and decisions
specs/        Specifications (source of truth)
```

## 6. Getting started

```bash
npm install          # no native modules are built
npm run dev          # Electron + Vite dev server
npm test             # Vitest unit + integration (in-memory SQLite)
npm run test:e2e     # builds, then drives the packaged app with Playwright
npm run typecheck    # strict TypeScript, main + renderer
npm run lint         # ESLint (flat config)
npm run build        # production bundle in out/
npm run dist         # installable package via electron-builder
npm run publish      # build + publish a tagged release (used by GitHub Actions)
```

The database is created on first launch at `{userData}/pos.sqlite`; set `POS_DB_PATH` to override it.
There is no default account: the first Admin is created by the three-step first-run setup, which then
signs in and opens the Dashboard. The suite also accepts `POS_IDLE_LOCK_MINUTES` (decimal minutes) to
shorten the idle lock for E2E timing; neither variable is reachable from the renderer.

## 7. Known limitations (v0.2.0)

- **Single workstation only.** No multi-terminal sync, no cloud, no remote admin.
- **No hardware integration.** No barcode scanner, receipt printer, cash drawer, card terminal, or payment gateway.
- **Manual payments only.** Payment method/reference are recorded by the cashier; no authorization/capture/verification.
- **Digital receipts only.** Export is PDF/PNG via save dialog; no print dialog or printer integration.
- **Manual backup/restore only.** Backups are user-initiated; restore replaces local DB/images and restarts the app.
- **Windows installer smoke test not executed on this macOS dev machine.** `electron-builder` Windows `nsis` x64 config is present (release blocker for Windows until smoke-tested on a clean Windows profile). macOS packaging config is present (`dmg` + `zip`, arm64/x64).
- **Updates are unsigned.** Windows auto-update works but SmartScreen may warn; macOS is notify-only (opens the release page) until a paid Developer ID/notarization path is approved.
- **No native SQLite addon.** Uses Node's built-in `node:sqlite`; no `asarUnpack` is required for a native module.
- **Performance dataset check is synthetic.** 100k-row/scale checks are covered by automated tests/fixtures; real-world workload validation should be performed on target hardware before production rollout.

## 8. Releases and updates

Releases are built from tags matching `package.json` version (`v0.2.0` for version `0.2.0`):

```bash
git tag v0.2.0
git push origin v0.2.0
```

`.github/workflows/release.yml` verifies the tag, builds Windows then macOS artifacts, and publishes
installers, blockmaps, `latest.yml`/`latest-mac.yml` to the public GitHub Releases feed with the
built-in `GITHUB_TOKEN`. No paid server is involved.

Installed Windows apps check once at launch and again when an Admin chooses **Check now** in
Settings. The Admin downloads with progress and restarts to install; the cart must be empty.
Installed macOS apps show the same notice but open the release page for manual installation.
Development builds make no update requests. See `specs/features/12-auto-update.md` and ADR-014.
