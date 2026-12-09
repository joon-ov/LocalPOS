# 00 — Environment Report (Phase 1)

**Date:** 2026-12-09
**Directory:** `/Users/jmpulido/Desktop/Git/TEST_ONLY/POS v2` (the `POS` project directory referenced
in the brief; it was **completely empty** at start — no files, no git repository).
**Host:** macOS (darwin), Apple Silicon-class workstation.

## Verified toolchain

| Tool | Version found | Status |
|---|---|---|
| Node.js | v26.5.0 | ✅ Modern LTS line; ESM, fetch, `node:crypto.scrypt` available |
| npm | 11.17.0 | ✅ |
| Git | 2.55.0 | ✅ |
| SQLite | 3.54.0 CLI / 3.54.1 library | ✅ Native `node:sqlite` verified in Electron 45 and Node 26 |
| Python | 3.14.6 | Present but **not required** by the proposed stack |

No package manager files, lockfiles, or existing source were present. No conflicting global
configuration was detected in the directory.

## Implication for stack choice

- Node 26 comfortably runs the current stable releases of Electron, Vite, React and Vitest.
- The host is fully offline-capable for the app's runtime (no network calls in the design).
- Because the target is a **single-workstation, GUI-only, offline POS**, a browser-only SPA is a
  weaker fit than a packaged desktop shell: a desktop window can be kiosk-sized, owns its local
  database file, and does not depend on a web server being started. **Electron** gives us that
  while keeping a single TypeScript/React codebase.

## Verified current package versions (registry check, 2026-12-09)

| Package | Latest stable | Planned role |
|---|---|---|
| electron | 45.6.2 | Desktop shell / main process |
| electron-vite | 6.0.0 | Build tooling for main + preload + renderer |
| react | 19.3.1 | UI |
| vite | 8.4.2 | Bundler (driven by electron-vite) |
| tailwindcss | 4.3.5 | Design tokens / styling |
| node:sqlite | built-in (Node 24/26) | Synchronous SQLite driver in the main process |
| zustand | 5.1.0 | Cart & session UI state |
| recharts | 3.11.3 | Reports charts |
| zod | 4.6.7 | Runtime validation (shared schemas) |
| vitest | 5.1.2 | Unit + integration tests |
| @playwright/test | 1.65.2 | Electron end-to-end tests |
| electron-builder | 26.18.0 | Packaging (dmg / nsis) |
| typescript | 7.0.2 | Type checking (strict) |

These versions are **targets**; they will be pinned exactly in `package.json` when implementation
starts, so the approved numbers here are reviewable now.

## Native-module note — **resolved at M0**

`node:sqlite` (built into Node 24 / Electron 45) is used instead of a native SQLite addon. Verified in
this environment: the Electron main process opens an in-memory database and executes SQL successfully,
and Node 26 runs the same API for Vitest. Consequences: no `node-gyp`, no ABI rebuild, and the space in
the project path is no longer a problem. All SQLite access remains behind `src/main/db/DatabasePort`,
so a different driver could be swapped in without touching services.

Fallback if a future Electron version ever removes the module: pin `better-sqlite3` and build in a
space-free path, or run the database in a utility process. Neither is expected.

## Verification the environment can execute later

- `npm test` (Vitest, in-memory SQLite) — pure logic + services.
- `npm run test:e2e` (Playwright `_electron`) — real window, real database, real flows.
- `npm run build` + `electron-builder` — packaged app for the host OS.

## Conclusion

Environment is sufficient. No blockers. Proceed with **Electron + React + TypeScript + SQLite**.
