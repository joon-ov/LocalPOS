/**
 * Minimal updater port. The rest of the app depends on this interface so the
 * state machine can be unit-tested without importing Electron (ADR-014).
 */
export type UpdaterBackendEvent =
  | { type: 'checking' }
  | { type: 'available'; version: string; releaseNotes?: string }
  | { type: 'not-available'; version: string }
  | { type: 'download-progress'; percent: number; transferred: number; total: number }
  | { type: 'downloaded'; version: string }
  | { type: 'error'; message: string }

export interface UpdaterBackend {
  onEvent(handler: (event: UpdaterBackendEvent) => void): () => void
  checkForUpdates(): Promise<void>
  downloadUpdate(): Promise<void>
  quitAndInstall(): void
  openRelease(): Promise<void>
}
