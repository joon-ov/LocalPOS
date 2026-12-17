# Feature 10 — User Management

**Module:** R-10 · **Version:** 1.1 · **Status:** Implemented (M8)
**Depends on:** auth · **Related:** `constitution.md §4`, `ui-design.md §7.8`

---

## 1. Description

Admin-only administration of staff accounts. An Admin creates users with a role and a temporary
password, edits names and roles, resets passwords, and deactivates accounts when someone leaves.

Accounts are never deleted: sales, voids, adjustments and audit entries must remain attributable to
a person. Safety guards prevent locking the store out of administration.

## 2. Scope

**In:** list/search users, create, edit name and role, reset password, activate/deactivate, last-login
display, role assignment, guards.

**Out:** deleting users, editing usernames, viewing password hashes, per-user permission overrides,
staff schedules, PIN-only login, bulk import, user profile photos.

## 3. Actors and permissions

| Action | Cashier | Manager | Admin |
|---|:--:|:--:|:--:|
| View user list | ❌ | ❌ | ✅ |
| Create user | ❌ | ❌ | ✅ |
| Edit name/role | ❌ | ❌ | ✅ |
| Reset password | ❌ | ❌ | ✅ |
| Activate/deactivate | ❌ | ❌ | ✅ |

## 4. Functional requirements

| ID | Requirement |
|---|---|
| FR-USER-01 | List users with full name, username, role, active status, last login and created date; search by name/username; filter by role and status. |
| FR-USER-02 | Create a user with full name, username, role (`ADMIN`/`MANAGER`/`CASHIER`) and a temporary password; the account is created with `must_change_password = 1`. |
| FR-USER-03 | Username is unique case-insensitively, immutable after creation, 3–32 chars, `[A-Za-z0-9._-]`; it is trimmed and displayed as entered while matched lowercased. |
| FR-USER-04 | Full name is editable by an Admin at any time (2–80 chars). |
| FR-USER-05 | Role can be changed, subject to the guards in FR-USER-08/09. |
| FR-USER-06 | Reset password sets a new temporary password and forces a change at next login; the Admin must confirm the new password and is shown it once with a copy action. |
| FR-USER-07 | Deactivate sets `is_active = 0`: the user cannot log in, but their history remains. Reactivation restores access without a password change. |
| FR-USER-08 | An Admin cannot deactivate, demote or otherwise remove their own administrative access; self-deactivation and self-demotion are refused with a clear message. |
| FR-USER-09 | The **last active Admin** cannot be deactivated or demoted (`CONFLICT`). |
| FR-USER-10 | No delete action exists. The API has no delete endpoint for users. |
| FR-USER-11 | All create/edit/reset/activate actions are audited with actor and target (never the password). |
| FR-USER-12 | The list never returns password hashes, salts, or failed-attempt internals; only a summary DTO. |
| FR-USER-13 | Empty search shows an empty state; a duplicate username shows an inline field error naming the conflict. |
| FR-USER-14 | Deactivating a user does not alter their past sales, receipts or reports. |
| FR-USER-15 | The UI warns when creating a second Admin that only one is required, but allows it (proposed; see OQ-34). |

## 5. User interactions

### 5.1 Create

1. Users → **New user**.
2. Full name "Maria Santos", username "maria", role `CASHIER`, temporary password generated or typed,
   confirm.
3. Save → "User created. Maria must change this password at first login."
4. Maria signs in, is forced to change the password, then lands on Sales.

### 5.2 Change role

1. Open a user → change role Cashier → Manager → Save.
2. The change applies at that user's next login if they have no active session.
3. Attempting to demote the last active Admin shows "At least one active administrator is required."

### 5.3 Reset password

1. User row → **Reset password**.
2. Admin enters a new temporary password twice (or presses Generate).
3. Confirm → the password is displayed once with Copy, and the user must change it at next login.
4. Audit `PASSWORD_RESET` with the target user.

### 5.4 Deactivate

1. User row → **Deactivate** → confirmation explains the user will be unable to sign in.
2. Confirm → status becomes Inactive; the row remains with a muted style.
3. Reactivate reverses it.

## 6. Inputs

| Field | Type | Required | Constraints |
|---|---|---|---|
| `fullName` | text | yes | 2–80 chars, trimmed, no control chars |
| `username` | text | on create | 3–32, `[A-Za-z0-9._-]`, unique case-insensitive, immutable |
| `role` | enum | yes | `ADMIN` / `MANAGER` / `CASHIER` |
| `password` | password | on create/reset | policy: ≥ `security.minPasswordLength`, ≤ 128, not username, not denylisted |
| `confirmPassword` | password | yes | must match |
| `isActive` | boolean | no | default true |
| `query` | text | no | search, 0–80 chars |
| `roleFilter` | enum | no | `ALL` + roles |
| `statusFilter` | enum | no | `ALL` / `ACTIVE` / `INACTIVE` |

## 7. Outputs

`UserSummary`: `{ id, fullName, username, role, isActive, mustChangePassword, lastLoginAt, createdAt }`.
Mutations return the updated summary. Side effects: audit entries `USER_CREATED`,
`USER_UPDATED`, `PASSWORD_RESET`, `USER_ACTIVATED`, `USER_DEACTIVATED`.

## 8. Validation rules

| ID | Rule |
|---|---|
| VR-USER-01 | Username uniqueness is enforced by the database and surfaced as a field error. |
| VR-USER-02 | Username cannot be changed after creation (the edit form shows it read-only). |
| VR-USER-03 | Passwords follow the same policy as `01-login-authentication.md` and are never logged or returned. |
| VR-USER-04 | Self-deactivation and self-demotion are refused (`FORBIDDEN`), regardless of UI state. |
| VR-USER-05 | Demoting or deactivating the final active Admin is refused (`CONFLICT`). |
| VR-USER-06 | Role values outside the enum are rejected in main. |
| VR-USER-07 | A temporary password is marked `must_change_password = 1`; it is never returned by list/get. |
| VR-USER-08 | Activating a user does not reset their password or failure counters unless the Admin also performs a reset. |

## 9. Error handling

| Condition | Code | Message |
|---|---|---|
| Duplicate username | `CONFLICT` | "That username is already in use." |
| Invalid username characters | `VALIDATION_ERROR` | "Use letters, numbers, dots, underscores or hyphens." |
| Weak/duplicate password | `VALIDATION_ERROR` | Policy-specific inline message |
| Self-deactivate/demote | `FORBIDDEN` | "You cannot remove your own administrator access." |
| Last active Admin | `CONFLICT` | "At least one active administrator is required." |
| User not found | `NOT_FOUND` | "That user no longer exists." |
| Non-Admin caller | `FORBIDDEN` | "Only administrators can manage users." |
| DB failure | `DB_ERROR` | "The change was not saved." + retry |

## 10. Acceptance criteria

| ID | Criterion |
|---|---|
| AC-USER-01 | Only Admins can open Users; Cashier/Manager IPC calls return `FORBIDDEN`. |
| AC-USER-02 | Creating a user with a valid temporary password succeeds and forces a password change at first login. |
| AC-USER-03 | Usernames are unique case-insensitively (`Ana` vs `ana` rejected) and immutable. |
| AC-USER-04 | The Admin cannot deactivate or demote themselves. |
| AC-USER-05 | The last active Admin cannot be deactivated or demoted. |
| AC-USER-06 | A password reset forces a change at next login and appears in the audit log without the password value. |
| AC-USER-07 | Deactivated users cannot sign in; reactivated users can. |
| AC-USER-08 | Past sales and receipts remain attributed to deactivated users. |
| AC-USER-09 | No user can be deleted through the UI or IPC. |
| AC-USER-10 | All list and detail responses exclude hashes, salts and lockout internals. |
| AC-USER-11 | Search and filters return the expected subset with correct counts. |
| AC-USER-12 | An Admin can run the full staff lifecycle (create → login → reset → deactivate → reactivate) without developer help. |

## 11. Out of scope

Deleting users, editing usernames, custom per-user permissions, multi-role users, PIN login,
self-registration, invitations by email, profile photos, session management across devices,
staff scheduling.

## 12. Open questions

- **OQ-34** Should the system allow more than one Admin? Proposed: yes, with the last-admin guard.
- **OQ-35** Should an Admin be able to see a user's recent activity (sales/voids) from the user screen?
  Proposed: no in v1; use Sales History filters.
- **OQ-36** Should temporary passwords be auto-generated rather than typed? Proposed: offer both, with
  Generate as the default.

## 13. Test notes

- Integration: uniqueness matrix, self-protection, last-admin protection (including demote), temp
  password enforcement, audit rows, DTO leakage check.
- E2E: create cashier → sign in as them → forced password change → access denied to Users.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-09 | Initial specification |
| 1.1 | 2026-12-17 | Resolved OQ-34/35/36; marked implemented for M8 (last-admin guard, generated/typed temp passwords, no recent-activity view). |
