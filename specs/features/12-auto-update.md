# 12 — Application Updates

**Module:** R-12 · **Version:** 1.0 · **Status:** Approved (ADR-014 amendment, 2026-12-21)
**Governed by:** `constitution.md` Art. 2.5, 3.8, 7 · **Architecture:** `architecture.md` §4, §15

---

## 1. Description and purpose

Notify an Admin when a newer packaged build is published, let the Admin download it with visible
progress, and install it on explicit confirmation so users do not manually download installers.
This is the single approved exception to the offline rule: GitHub Releases is the only outbound
destination, and the renderer keeps its existing network block.

## 2. Scope

**In scope**
- Packaged Windows NSIS: startup check, manual check, download with progress, confirmed install/restart.
- Packaged macOS: startup check, manual check, status notice, release-page link. No in-app install.
- Admin-only IPC and UI; pushed status events; local log entries.
- GitHub Actions workflow that publishes installers, blockmaps, and update metadata on a `v*` tag.

**Out of scope**
- Telemetry, analytics, crash upload, remote assets, staged/forced rollouts.
- Periodic checks while the app remains open (OQ-UP-01).
- macOS code signing/notarization and full in-app install (OQ-UP-02).
- Any change to the locked three-column Sales layout.

## 3. Actors and permissions

| Actor | Sees update notice | Check | Download | Install | Open release page |
|---|:--:|:--:|:--:|:--:|:--:|
| Cashier | No | ❌ | ❌ | ❌ | ❌ |
| Manager | No | ❌ | ❌ | ❌ | ❌ |
| Admin | Yes | ✅ | ✅ (Windows) | ✅ (Windows) | ✅ |

Main re-checks the Admin role on every `updates.*` call; hiding UI is not authorization.

## 4. Functional requirements

- **FR-UPD-01** On a packaged launch, the main process performs exactly one update check against
  the GitHub Releases feed declared in `electron-builder.yml`. A failed check leaves the app usable.
- **FR-UPD-02** Dev builds report `unavailable` and perform no update request.
- **FR-UPD-03** `updates.status` returns the current snapshot; main pushes the same shape on every
  change via a `updates.status` event.
- **FR-UPD-04** `updates.check` re-runs the check for an Admin; concurrent checks return the current
  snapshot without starting a second request.
- **FR-UPD-05** An available update sets `state: 'available'` on Windows and `state: 'manual'` on
  macOS, with the discovered version and release URL.
- **FR-UPD-06** `updates.download` is accepted only on Windows when state is `available`; progress
  events set `state: 'downloading'` with percent/transferred/total; completion sets `downloaded`.
- **FR-UPD-07** `updates.install` is accepted only on Windows when state is `downloaded`, from an
  explicit confirmation in Settings while the cart is empty. It calls `quitAndInstall`.
- **FR-UPD-08** `updates.openRelease` opens `https://github.com/joon-ov/LocalPOS/releases/latest`
  in the user's browser via `shell.openExternal`.
- **FR-UPD-09** Admin sees a small header badge on any authenticated screen when state is
  `available`, `manual`, `downloaded`, or `error`; activating it navigates to Settings.
- **FR-UPD-10** Settings contains an *Application update* section with current version, status,
  progress, and the allowed actions for the platform.
- **FR-UPD-11** Release workflow triggers on `v*`, verifies the tag equals `package.json` version,
  builds Windows and macOS artifacts sequentially, and publishes with `GH_TOKEN`.
- **FR-UPD-12** Every update event and failure is written to the rotating local log without secrets.

## 5. User interactions

1. Admin opens the installed Windows app. Main checks once. If newer, the header badge appears.
2. Admin opens Settings → Application update, reviews the version, and chooses **Download update**.
3. Progress is shown in place. When complete, **Restart to install** becomes enabled.
4. Admin confirms; the app closes and the NSIS updater installs and relaunches.
5. On macOS, step 2 offers **Open release page** instead; the rest is manual.
6. Admin can choose **Check now** at any time. Cashier/Manager accounts never see the section.

## 6. Inputs

No user-supplied input. All `updates.*` channels take `void`. Install requires a typed confirmation
in the renderer plus an empty cart; main enforces role and downloaded state.

## 7. Outputs

```ts
type UpdateState =
  | 'unavailable' | 'checking' | 'up-to-date' | 'available'
  | 'manual' | 'downloading' | 'downloaded' | 'error'

interface UpdateProgress {
  percent: number
  transferred: number
  total: number
}

interface UpdateStatus {
  state: UpdateState
  currentVersion: string
  availableVersion: string | null
  progress: UpdateProgress | null
  message: string | null
  releaseUrl: string
  canDownload: boolean
  canInstall: boolean
  checkedAt: string | null
}
```

Side effects: download cache under the updater's normal location, one release-page open, and app
restart on install. The database, images and logs in `userData` are never touched by the updater.

## 8. Validation rules

- **VR-UPD-01** No request in dev (`app.isPackaged === false`).
- **VR-UPD-02** Role must be Admin for every channel (main-side `checkAccess`).
- **VR-UPD-03** Download only from `available`; install only from `downloaded`; no duplicate
  concurrent check/download.
- **VR-UPD-04** Install button disabled while `cartCount > 0`; no install confirmation during an
  active sale.
- **VR-UPD-05** Release URL is a constant; user input cannot change the feed.

## 9. Error handling

| Condition | Code | Message | State |
|---|---|---|---|
| Dev build calls an update action | `UPDATE_UNAVAILABLE` | Updates work only in the installed app. | `unavailable` |
| Download/install on macOS | `UPDATE_UNAVAILABLE` | Open the release page to update on macOS. | `manual` |
| No update ready for download/install | `CONFLICT` | No update is ready for that action. | unchanged |
| Check or download fails | `UPDATE_FAILED` | Could not check for updates. Try again later. | `error` |
| Release page cannot open | `UPDATE_FAILED` | Could not open the release page. | unchanged |

Errors are returned in the standard `Result` envelope and logged with a correlation id.

## 10. Acceptance criteria

- **AC-UPD-01** `npm test` proves dev builds make no updater request and report `unavailable`.
- **AC-UPD-02** A packaged startup check produces at most one GitHub Releases request.
- **AC-UPD-03** Unauthenticated, Cashier and Manager `updates.*` calls return `AUTH_REQUIRED`/`FORBIDDEN`.
- **AC-UPD-04** Windows fake-backend test covers `available → downloading → downloaded → install`.
- **AC-UPD-05** macOS fake-backend test proves `manual` and rejects download/install.
- **AC-UPD-06** Progress transitions are pushed to subscribers with percent/transferred/total.
- **AC-UPD-07** No download or install occurs while a check is in flight or cart is non-empty.
- **AC-UPD-08** GitHub Actions workflow publishes `latest.yml`, `latest-mac.yml`, blockmaps and
  installers on a matching `v*` tag, and rejects a mismatched tag.
- **AC-UPD-09** Renderer CSP and packaged `webRequest` block remain unchanged; no other module
  performs network I/O.
- **AC-UPD-10** The locked three-column Sales layout is unchanged.

## 11. Out of scope

Hardware, payment gateways, telemetry, remote configuration, staged rollout, beta channel, forced
restart while a sale is open, and macOS in-app install without signed/notarized builds.

## 12. Open questions

- **OQ-UP-01** Should a periodic check run while the app stays open? Proposed: no; startup + manual.
- **OQ-UP-02** Fund Apple Developer ID + notarization for macOS auto-install? Proposed: no for v1.
- **OQ-UP-03** Add staged/forced rollouts later? Proposed: no; latest release is always offered.

## 13. Test notes

Unit-test `UpdateService` with a fake backend; assert state transitions, error paths, event
subscription cleanup, and platform gating without importing Electron. IPC integration tests assert
role rejection. Manual release verification uses a tagged draft release with real GitHub metadata;
do not point a production install at a test feed.

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-21 | Initial approved R-12 specification following ADR-014. |
