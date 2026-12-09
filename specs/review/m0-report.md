# M0 — Scaffold: verification report

**Date:** 2026-12-09 · **Status:** Complete · **Next:** M1 (onboarding, auth, session, shell)

Scope per `specs/implementation-plan.md §2 M0`. No product behavior was implemented; the app opens
to a clearly-labelled scaffold screen.

## Deliverables

| Deliverable | Where |
|---|---|
| Pinned `package.json` + scripts (`dev`, `build`, `typecheck`, `lint`, `format`, `test`, `test:e2e`, `dist`) | `package.json` |
| electron-vite config (main/preload/renderer), strict TypeScript, ESLint flat config, Prettier | `electron.vite.config.ts`, `tsconfig.*.json`, `eslint.config.mjs`, `.prettierrc.json` |
| Tailwind 4 theme with the `ui-design.md §2` teal/white tokens | `src/renderer/app/index.css` |
| 1440×900 window (min 1180×720), single-instance lock, no production menu bar on Windows/Linux, navigation/window-open/webview denial, permission denial, offline request block | `src/main/index.ts` |
| Production CSP injected into the built `index.html` (no remote origins) | `electron.vite.config.ts` (`injectCsp`) |
| Preload exposing frozen typed `window.pos` (`app.info`, `onboarding.status`) | `src/preload/index.ts` |
| DB open at `{userData}/pos.sqlite` with pragmas, migration runner, integrity check, pre-migration backup | `src/main/db/*`, `src/main/index.ts` |
| Migrations `001_init.sql` and `002_seed_defaults.sql` | `database/migrations/` |
| Rotating `app.log` writer | `src/main/logger.ts` |
| Vitest + in-memory DB helper; Playwright Electron launcher | `tests/` |
| Placeholder screen proving the renderer → preload → IPC → SQLite chain | `src/renderer/app/App.tsx` |

## Verification (all green)

| Command | Result |
|---|---|
| `npm run typecheck` | Pass (strict, main + renderer) |
| `npm run lint` | Pass, 0 errors / 0 warnings |
| `npm test` | 19 tests pass (8 unit, 11 integration) |
| `npm run build` | Pass — `out/main`, `out/preload`, `out/renderer` |
| `npm run test:e2e` | 1 Playwright test passes (real Electron window, fresh DB) |

Exit criteria check:

- App launches to a placeholder screen — verified by `tests/e2e/smoke.spec.ts`.
- `npm run build` succeeds — verified.
- `npm test` runs migration tests — verified.
- `schema_migrations` contains versions 1 and 2 — asserted.
- No network calls at runtime — the packaged session cancels every `http(s)`/`ws(s)` request and the
  CSP forbids remote origins; no network client is installed.

## Decisions recorded during M0

- **ADR-013:** `node:sqlite` replaces `better-sqlite3`. The repository path contains a space, which
  breaks `node-gyp`, and the built-in module removes the ABI-rebuild risk. Verified in Electron 45
  (Node 24.23) and Node 26.5.0. All access stays behind `src/main/db/port.ts`.
- TypeScript is pinned to **5.9.3** (stable) rather than the 7.x preview line.
- `store.logoPath` default is stored as an empty string; the typed settings layer treats it as
  "no logo" until an asset is imported.

## Intentionally deferred (not defects)

| Item | Milestone |
|---|---|
| Session/role requirement in the IPC guard (only public channels exist) | M1 |
| Onboarding form, login, password hashing/lockout | M1 |
| Zod input schemas beyond (none yet) | M1+ per channel |
| `shared/pricing.ts`, cart store, product images | M2/M4 |
| Demo seed (`seeds/demo.sql`) | M2 (opt-in only) |
| Bundled Inter font asset | M1 shell (system stack is used meanwhile; no remote fonts) |

## Manual spot checks

- Launch with `npm run dev`: the M0 screen shows Electron/React versions, schema version 2, SQLite
  version, the store name from settings, and the database path.
- The window refuses external navigation and new windows; no menu bar exists in a packaged
  Windows/Linux build.
