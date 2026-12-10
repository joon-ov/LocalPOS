# M1 — Foundation: verification report

**Date:** 2026-12-10 · **Status:** Complete · **Next:** M2 (product and category management)

Scope per `specs/implementation-plan.md §2 M1` and `specs/features/01-login-authentication.md`.
The app now opens into a real authentication flow and a role-aware shell; every module screen is an
explicitly labelled placeholder.

## Deliverables

| Deliverable | Where |
|---|---|
| Typed Zod contracts for setup, login and password change | `src/shared/schemas.ts` |
| Role/permission matrix from constitution Art. 4 (single source for UI and main) | `src/shared/permissions.ts` |
| Password policy: length-first, rejects username, store name, current password, denylist | `src/shared/password-policy.ts` |
| Idle-lock math shared by service and tests | `src/shared/session.ts` |
| scrypt hashing (`scrypt$N$r$p$salt$hash`), timing-safe verify, dummy verify for unknown users | `src/main/services/password.ts` |
| `AuthService`: setup-once, login, lockout, forced/voluntary password change | `src/main/services/auth.service.ts` |
| `SessionService`: one in-memory session, idle timer, forced-ending events | `src/main/services/session.service.ts` |
| `AuditService` rows for setup, login success/failure/lock, password change, logout, lock | `src/main/services/audit.service.ts`, `src/main/ipc/index.ts` |
| Guard pipeline: trusted sender → session → forced-password gate → role list → Zod → envelope | `src/main/ipc/guard.ts`, `src/main/ipc/policy.ts` |
| Channels `app.info`, `onboarding.status`, `onboarding.createAdmin`, `auth.login`, `auth.session`, `auth.logout`, `auth.lock`, `auth.changePassword` | `src/main/ipc/index.ts` |
| Frozen typed preload API incl. `onSessionEvent` (no raw IPC event leaks) | `src/preload/index.ts` |
| Bootstrap state machine: booting → setup → login → forced password → shell | `src/renderer/app/App.tsx` |
| App shell: 88 px `brand-900` rail, 64 px top bar, clock, role badge, lock and logout | `src/renderer/app/AppShell.tsx` |
| Pure nav metadata + icon mapping (testable without React) | `src/renderer/app/nav-config.ts`, `navigation.ts` |
| Setup wizard (3 steps), login (show/hide, shake, live lockout countdown), change password | `src/renderer/screens/` |
| UI primitives (Button, TextField, Card, Badge, Spinner, Toasts, icons) | `src/renderer/components/ui/` |
| Min-size overlay at the supported 1180 × 720 floor | `src/renderer/app/MinSizeOverlay.tsx` |
| Design tokens from `ui-design.md §2` | `src/renderer/app/index.css` |

## Verification (all green)

| Command | Result |
|---|---|
| `npm run typecheck` | Pass (strict, main + renderer) |
| `npm run lint` | Pass, 0 errors / 0 warnings |
| `npm test` | **67 tests pass** (32 unit, 35 integration) |
| `npm run build` | Pass — `out/main`, `out/preload`, `out/renderer` |
| `npm run test:e2e` | **5 Playwright tests pass** (real Electron windows, fresh and reused databases) |

Exit criteria check:

- **No route is reachable without a session** — the shell only mounts for an authenticated session;
  every non-public channel returns `AUTH_REQUIRED` without one (`ipc.test.ts`).
- **A Cashier cannot see admin nav items** — role-filtered rail, asserted in unit and E2E tests, and
  deep links to unpermitted screens redirect to the landing route.
- **A restarted app always requires login** — sessions live only in main-process memory; E2E closes
  and relaunches the same database and lands on the login screen.

## Acceptance criteria → proving tests

| AC | Proving test(s) | Layer | Status |
|---|---|---|---|
| AC-AUTH-01 | `smoke.spec.ts` “a fresh launch opens the first-run setup wizard”; `auth.test.ts` “creates exactly one Admin…” | E, I | Pass |
| AC-AUTH-02 | `auth.spec.ts` “setup signs the admin in; a relaunch requires login…” | E | Pass |
| AC-AUTH-03 | `auth.test.ts` “cannot run twice (CONFLICT)”; `ipc.test.ts` “runs setup once… refuses a second setup” | I | Pass |
| AC-AUTH-04 | `auth.spec.ts` “a cashier lands on Sales…”; setup test lands on Dashboard; `auth.test.ts` case-insensitive login | E, I | Pass |
| AC-AUTH-05 | `auth.test.ts` “returns one generic error and audits a bad password without the value” | I | Pass |
| AC-AUTH-06 | `auth.test.ts` “locks after the configured failures…”; `auth.spec.ts` “five consecutive failures lock the form with a countdown” | I, E | Pass |
| AC-AUTH-07 | `auth.test.ts` “rejects an inactive account with the deactivation message” | I | Pass |
| AC-AUTH-08 | `auth.spec.ts` relaunch half of the setup test | E | Pass |
| AC-AUTH-09 | `auth.test.ts` “expires after the configured idle period…”; `auth.spec.ts` “an idle session locks itself…”; `ipc.test.ts` `AUTH_REQUIRED` case | I, E | Pass |
| AC-AUTH-10 | `auth.test.ts` forced and voluntary change tests, username-reuse test; `ipc.test.ts` forced-gate case | I | Pass |
| AC-AUTH-11 | `auth.test.ts` generic-error tests (unknown user vs bad password) | I | Pass |
| AC-AUTH-12 | `auth.test.ts` DTO-leak test; `ipc.test.ts` “never logs a submitted password on a failed login” | I | Pass |
| AC-AUTH-13 | `auth.test.ts` setup/login/failure/lock/password audit assertions; `ipc.test.ts` logout audit test | I | Pass |

`traceability.md` records the same mapping in its per-milestone roll-up.

## Decisions and contract extensions recorded during M1

- **`AppErrorPayload.retryAfterSeconds` (architecture §8 extension).** A lockout must drive a live
  countdown in the renderer, and parsing the human message back into a number would be fragile. The
  field is optional, numeric seconds, and is shown only on the login screen. No other payload
  changed.
- **`isSetupRequired()` means “no users at all”.** Setup is blocked for good once any user exists,
  including inactive Managers/Cashiers. This matches VR-AUTH-07 (“if any user already exists”) and
  removes a path where deleting every Admin could silently reopen first-run setup. The earlier M0
  wording (“no active Admin”) is superseded by this report.
- **Sessions are memory-only.** No session token is persisted; closing the app is a logout in every
  case. One active session per workstation, as specified.
- **Test-only overrides.** `POS_DB_PATH` (M0) selects the database; `POS_IDLE_LOCK_MINUTES` accepts
  a decimal number of minutes `> 0` and is read only by `SessionService`. Both are environment-only
  and cannot be set from the renderer; production behavior is unchanged.
- **Navigation split into `nav-config.ts` + `navigation.ts`.** Permission metadata is pure TypeScript
  so the main-process test project can assert sidebar visibility without pulling React/JSX into the
  Node type-check.
- **The IPC test mocks only `electron.ipcMain`.** The real guard, envelope, policy, services and
  SQLite run unchanged, so the test proves the actual pipeline rather than a re-implementation.
- **Setup copy uses the approved sentence** “This POS does not connect to scanners, printers, or
  payment terminals.” (ui-design §7.2).

## Intentionally deferred (not defects)

| Item | Milestone |
|---|---|
| Cart-discard confirmation on logout/lock when the cart has items (FR-AUTH-10) | M4 (cart does not exist yet) |
| Store logo on login/setup (logo import and storage) | M8 settings; the store name and app version are shown |
| Bundled Inter font asset | M9 packaging (system stack, no remote fonts) |
| Dashboard content beyond the session summary | M7 |
| Password reset by an Admin | M8 (feature 10) |
| Self-service password recovery without an Admin | Out of scope (OQ-10) |

## Manual spot checks

- Fresh profile → setup welcome, store, admin; wrong confirm password blocks submission; success
  shows the “Welcome, Ana Admin” toast and the Dashboard.
- Wrong password clears and refocuses the password field and shakes the card once.
- Five failures show a live `m:ss` countdown and a disabled button; waiting restores the form.
- Lock from the top bar returns to login with “Session locked.”; relaunching the app requires
  credentials; closing during a session never restores it.
- Cashier login lands on `/sales` with only Dashboard, Sales and History in the rail.
- Enlarging/shrinking the window below 1180 × 720 shows the size overlay and blocks interaction.
- No network, device, printer or payment-terminal API is referenced anywhere in `src/`.
