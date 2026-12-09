# Feature 01 — Login and Authentication

**Module:** R-01 · **Version:** 1.0 (proposed) · **Status:** Awaiting approval
**Depends on:** M0 scaffold · **Used by:** every screen
**Related:** `constitution.md §4, §8`, `architecture.md §9`, `ui-design.md §7.1–7.2`

---

## 1. Description

Local authentication for a single-workstation POS. Users sign in with a username and password
stored and verified on the machine. The application ships with **no default credentials**: the first
run creates the initial Admin through a guided setup. Sessions live only in the main process's
memory, so closing the app always ends the session. Repeated failures lock the account briefly, and
a configurable idle period returns the app to the login screen while the window stays open.

There is no network authentication, no "remember me", no social login, and no recovery by email.

## 2. Scope

**In:** first-run setup, login, logout, idle lock, lockout, change own password, forced password
change, session and permission derivation, audit of auth events.

**Out:** password recovery without an Admin (deferred, OQ-10), multi-factor authentication, SSO,
biometrics/OS keychain, concurrent multi-user sessions, "switch user" without logout.

## 3. Actors and permissions

| Actor | Capability |
|---|---|
| Anonymous | See login; run setup only if no user exists |
| Any authenticated user | Log out, lock, change own password |
| Admin | Reset another user's password (see `10-user-management.md`) |

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-AUTH-01 | On launch, the app checks whether any user exists. If none, it shows the first-run setup wizard instead of the login screen. |
| FR-AUTH-02 | The setup wizard creates exactly one `ADMIN` user with full name, username and password, then signs them in. It cannot run again once a user exists. |
| FR-AUTH-03 | Login accepts username (case-insensitive, trimmed) and password (case-sensitive, not trimmed). |
| FR-AUTH-04 | A successful login creates an in-memory session `{ userId, username, fullName, role, loginAt, lastActivityAt }`, resets `failed_attempts`, clears `locked_until`, records `last_login_at`, and writes a `LOGIN_SUCCESS` audit row. |
| FR-AUTH-05 | A failed login returns the same generic message whether the username exists or not, increments the failure counter for an existing active user, and writes a `LOGIN_FAILED` audit row (username as typed, never the password). |
| FR-AUTH-06 | After `security.lockoutAttempts` consecutive failures within the rolling window, the account is locked for `security.lockoutSeconds`. While locked, correct passwords are rejected with the remaining time. |
| FR-AUTH-07 | A successful login after the lock expires resets the failure counter. Locking does not deactivate the account. |
| FR-AUTH-08 | An inactive (`is_active = 0`) account cannot log in; the message tells the person to contact an administrator. |
| FR-AUTH-09 | Every IPC call except the public ones requires a live session. A cleared or expired session returns `AUTH_REQUIRED` and the renderer navigates to `/login`. |
| FR-AUTH-10 | Idle lock: if no successful IPC call occurs for `security.idleLockMinutes`, the session is cleared and the login screen is shown with "Session locked due to inactivity." The cart is discarded only after confirmation at logout/lock when it has items. |
| FR-AUTH-11 | Logout clears the session, tells the renderer to reset in-memory state (cart, filters, dialogs), and returns to `/login`. |
| FR-AUTH-12 | Any user can change their own password by supplying the current password and a new one meeting policy. This clears `must_change_password`. |
| FR-AUTH-13 | If `must_change_password = 1`, every route except the forced change-password screen is blocked until the password is changed. |
| FR-AUTH-14 | When an Admin resets a password, the new password is marked temporary (`must_change_password = 1`). |
| FR-AUTH-15 | Passwords are stored only as `scrypt$N$r$p$saltB64$hashB64`; verification uses a timing-safe comparison. Unknown usernames still incur a dummy scrypt verification to equalise response time. |
| FR-AUTH-16 | The login screen displays the store name/logo from settings and the app version. |
| FR-AUTH-17 | All authentication events (success, failure, lockout, logout, password change) are audited with timestamp and, where known, user id. |

## 5. User interactions

### 5.1 First run

1. App starts, finds no users, opens `/setup` (wizard, 3 steps).
2. Step 1 — Welcome: purpose, offline notice, hardware notice; **Continue**.
3. Step 2 — Store: store name (required), address, contact, TIN, optional logo; **Continue**.
4. Step 3 — Admin: full name, username, password, confirm; **Create account and sign in**.
5. On success the app writes the user + store settings + `SETUP_COMPLETED` audit, opens a session,
   and routes to `/` (Dashboard). A toast confirms "Welcome, <name>".

### 5.2 Login

1. Anonymous user opens the app → `/login`, username focused.
2. Enters credentials, presses `Enter` or **Sign in**.
3. Button enters loading state; inputs disable.
4. Success → route by role: Cashier → `/sales`, Manager/Admin → `/`.
5. Failure → inline error, password cleared and refocused, card shakes once, no field-level hint
   about which value was wrong.
6. Locked → inline error with a live countdown ("Too many attempts. Try again in 0:42.") and the
   button disabled until it expires.

### 5.3 Forced password change

1. Login succeeds with `must_change_password = 1`.
2. A non-dismissible screen asks for a new password and confirmation (current password is not
   required again in this flow because the session was just established).
3. Success → normal landing screen; audit `PASSWORD_CHANGED_FORCED`.

### 5.4 Idle lock

1. No IPC activity for the configured minutes (default 15).
2. Main clears the session and notifies the renderer.
3. Renderer shows `/login` with the message "Session locked due to inactivity."
4. Re-login restores a fresh session; the previous cart is **not** restored.

### 5.5 Change own password (voluntary)

Settings/user menu → **Change password** → current, new, confirm → save → toast "Password updated."

## 6. Inputs

| Field | Type | Required | Constraints |
|---|---|---|---|
| `username` | text | yes | 3–32 chars after trim; `[A-Za-z0-9._-]`; stored lowercase in `username_norm` |
| `password` | password | yes | 1–128 chars on login; policy applies on creation/change: length ≥ `security.minPasswordLength` (default 8), ≤ 128, not equal to username, not equal to current password |
| `confirmPassword` | password | on create/change | must equal `password` |
| `fullName` | text | on create | 2–80 chars, trimmed, no control characters |
| `currentPassword` | password | on voluntary change | must verify |
| store fields | see `11-system-settings.md` | name required | — |

Password policy deliberately does **not** require symbols/uppercase (usability on a shared
workstation, NIST-style length-first). It rejects the username and a small denylist
(`password`, `12345678`, `qwerty123`, store name) — proposed, see OQ-08.

## 7. Outputs

- Session object (to renderer): `{ user: { id, username, fullName, role }, permissions: string[],
  mustChangePassword: boolean }`. No hash, no salt, no timestamps beyond `loginAt`.
- Side effects: `users.failed_attempts`, `users.locked_until`, `users.last_login_at`,
  `audit_log` rows, in-memory session.
- Renderer navigation to the role landing route.

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-AUTH-01 | Username is trimmed and lowercased before lookup; display keeps the original casing. |
| VR-AUTH-02 | Password is never trimmed, truncated or normalised. |
| VR-AUTH-03 | Empty username or password → field error, no IPC call. |
| VR-AUTH-04 | Password change: new ≠ current, new = confirm, policy met. |
| VR-AUTH-05 | Setup requires at least one store name and a valid Admin username/password. |
| VR-AUTH-06 | A locked account cannot be unlocked by a successful password check; only time expiry or an Admin action changes `locked_until`. |
| VR-AUTH-07 | Setup is rejected with `CONFLICT` if any user already exists. |

## 9. Error handling

| Condition | Code | Message shown | State after |
|---|---|---|---|
| No user exists | — | Setup wizard | unchanged |
| Wrong username/password | `AUTH_INVALID_CREDENTIALS` | "Incorrect username or password." | attempts +1, password cleared |
| Account locked | `AUTH_LOCKED` | "Too many attempts. Try again in m:ss." | button disabled until expiry |
| Account inactive | `FORBIDDEN` | "This account is deactivated. Ask an administrator." | no session |
| No/expired session | `AUTH_REQUIRED` | "Please sign in again." | route to `/login` |
| Setup attempted twice | `CONFLICT` | "This store is already set up." | route to `/login` |
| Password policy failure | `VALIDATION_ERROR` | Inline per field | form stays |
| Current password wrong | `VALIDATION_ERROR` (field `currentPassword`) | "Current password is incorrect." | form stays |
| Database failure | `DB_ERROR` | "Sign-in is unavailable right now. See the app log." | no session; log reference |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-AUTH-01 | On a fresh database, launching the app shows setup, never a login form with default credentials. |
| AC-AUTH-02 | Completing setup creates one Admin, signs in, and lands on the Dashboard; relaunching shows login only. |
| AC-AUTH-03 | Setup cannot be re-run once a user exists (direct IPC attempt returns `CONFLICT`). |
| AC-AUTH-04 | Valid credentials sign in and route by role (Cashier → Sales; Manager/Admin → Dashboard). |
| AC-AUTH-05 | Invalid credentials show one generic message; the database stores an incremented failure count and an audit row without any password value. |
| AC-AUTH-06 | After the configured number of failures the account is locked, correct credentials are refused, and a countdown is displayed. |
| AC-AUTH-07 | An inactive account cannot sign in and receives the deactivation message. |
| AC-AUTH-08 | Closing and reopening the app requires credentials again. |
| AC-AUTH-09 | After the idle period, the app returns to login with the inactivity message; no privileged call succeeds afterwards. |
| AC-AUTH-10 | Password change requires the current password, enforces the policy, and clears the must-change flag. |
| AC-AUTH-11 | An `AUTH_REQUIRED`, `FORBIDDEN` or `AUTH_LOCKED` response never reveals whether a username exists, except for the inactive-account case which is intentional. |
| AC-AUTH-12 | No password, hash or salt appears in any IPC response, log line, or renderer storage. |
| AC-AUTH-13 | All auth events listed in FR-AUTH-17 appear in `audit_log`. |

## 11. Out of scope

Password recovery without an Admin, security questions, MFA, SSO, biometric unlock, OS keychain
integration, session persistence, remote/network login.

## 12. Open questions

- **OQ-07** Should unknown usernames also be locked after N attempts (currently only the audit log
  is affected, to avoid a trivial denial-of-service on a known username)? Proposed: no.
- **OQ-08** Is a small common-password denylist acceptable, or should only length be enforced?
  Proposed: denylist of ~20 entries + username check.
- **OQ-09** Should idle lock be disableable (0 = never) or bounded 5–120 minutes? Proposed: bounded.
- **OQ-10** Admin password reset is covered in feature 10; self-service recovery is out of scope.

## 13. Test notes

- Unit: policy, normalisation, lockout math, hash verify (correct/wrong/malformed hash).
- Integration: setup-once, inactive user, lockout expiry (fake clock), `must_change_password`
  gating, audit rows, no hash leakage in DTOs.
- E2E: first run → setup → dashboard; logout → login; 5 failures → countdown; idle lock via a
  shortened setting.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification |
