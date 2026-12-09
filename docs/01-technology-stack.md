# 01 — Technology Stack Recommendation

## Decision summary

| Layer | Choice | Version target |
|---|---|---|
| Desktop shell | **Electron** | 45.x |
| Build tool | **electron-vite** (Vite 8) | 6.x / 8.x |
| UI library | **React** | 19.3.x |
| Language | **TypeScript** (strict) | 5.9.x |
| Styling | **Tailwind CSS** + CSS variables for tokens | 4.3.x |
| Database | **SQLite** via Node's built-in **`node:sqlite`** (main process only) | built-in (Node 24 in Electron 45) |
| Validation | **Zod** (shared schemas, main-process enforcement) | 4.6.x |
| UI state | **Zustand** (cart, session, UI prefs) | 5.1.x |
| Routing | React Router (hash router) | 7.x |
| Charts | **Recharts** | 3.11.x |
| Password hashing | `node:crypto` **scrypt** (zero extra dependency) | built-in |
| Unit/integration tests | **Vitest** + in-memory SQLite | 5.1.x |
| E2E tests | **Playwright** (`_electron`) | 1.65.x |
| Packaging | **electron-builder** (dmg, nsis) | 26.18.x |
| Lint/format | ESLint (flat config) + Prettier | current |

Versions are **pinned exactly** in `package.json` and committed with `package-lock.json` (M0):
Electron 45.6.2, electron-vite 6.0.0, Vite 8.4.2, React 19.3.1, TypeScript 5.9.3, Tailwind 4.3.5,
Zustand 5.1.0, Zod 4.6.7, Recharts 3.11.3, React Router 7.18.7, Vitest 5.1.2, Playwright 1.65.2,
electron-builder 26.18.0.

TypeScript is held on the latest **stable** 5.9 line rather than the 7.x preview, so type checking,
ESLint and Vite agree on one parser/toolchain. It can be raised in a dedicated change once the
ecosystem is stable.

## Why Electron (and not a browser SPA, Tauri, or Python/Qt)

**Chosen — Electron + React + TypeScript.**
- Fits the requirement precisely: a *GUI desktop application*, single workstation, offline, with a
  local database file it owns. No web server to start, no port to expose.
- One language across UI, services and tooling; the renderer can be exercised by Playwright against
  the real packaged window, including the Electron main process.
- Mature, predictable packaging and a huge ecosystem for the mundane parts (window chrome,
  local file access, app data paths).
- Hardware access is *possible* in Electron — which is exactly why the constitution forbids it and
  a dependency allow-list is enforced in review. Electron does not force us toward hardware.

**Rejected — browser SPA + local server (Next/Vite).**
- Requires launching a backend and a browser; a POS should open like an application, full-window,
  with no URL bar and no accidental page reload losing a cart. Also complicates "the database is
  just a local file" and backup/restore.

**Rejected — Tauri.**
- Smaller binaries, but adds a Rust toolchain and a second language to the project for no functional
  gain here. The brief explicitly favors maintainability and minimal dependencies.

**Rejected — Python + PySide/Qt.**
- Viable, but the UI surface required (rich product grid, cart, live receipt preview, charts) is
  faster and more maintainable in React with the design-token approach the brief asks for, and the
  available toolchain here is Node-first.

## Why SQLite (built-in `node:sqlite`)

- The whole dataset for one store is small; a single file is trivially backed up and restored.
- Synchronous, transactional API in the main process → no race conditions between cart confirm and
  stock decrement; a sale writes in **one transaction**.
- `PRAGMA foreign_keys=ON`, `journal_mode=WAL`, explicit indexes.
- **Money stored as integer centavos** — no floating-point rounding errors.
- **No native addon.** Electron 45 bundles Node 24, which ships the stable `node:sqlite` module, and
  the Vitest runs use the same module under Node 26. This removes `node-gyp`/ABI rebuild risk entirely
  (the project path contains a space, which breaks `node-gyp`). A thin `DatabasePort` adapter isolates
  the driver if it ever needs replacing.

## Why these specific supporting libraries — and nothing else

- **Zod**: one schema definition validates renderer input *and* is re-validated in the main process.
  The main process never trusts the renderer.
- **Zustand**: the cart must update on every click without re-rendering the product grid; a 1 kB
  store avoids prop-drilling and Context churn.
- **Recharts**: declarative charts for the Reports module without a heavy dashboard framework.
- **Tailwind + CSS variables**: enforces the teal/white design system and makes the locked layout
  expressible as tokens rather than ad-hoc CSS.
- **No UI kit, no form library, no ORM, no state framework beyond Zustand.** Explicitly avoided:
  component libraries that would fight the approved visual design, ORMs that hide SQL we need to
  audit for integrity, and analytics/telemetry packages (offline requirement).

## Dependency policy

1. Every runtime dependency must be justified in this document before it is added.
2. No dependency may perform network I/O at runtime (no telemetry, no auto-update in v1).
3. No dependency may access hardware devices.
4. Dev-only tooling is kept out of the production bundle.

## Platform targets

- Primary: macOS (this workstation) — development and acceptance testing.
- Secondary: Windows 10/11 — packaging configuration included, tested when a Windows host is
  available (flagged as open question OQ-11 in the review).
- The app stores its database in Electron's `app.getPath('userData')`, never next to the executable.
