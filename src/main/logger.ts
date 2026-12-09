import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * Minimal rotating file logger (architecture §11).
 * One line per event, JSON payload. Never log passwords or hashes.
 */
const MAX_BYTES = 1_000_000
const KEEP_FILES = 7

export type LogLevel = 'info' | 'warn' | 'error'

export interface Logger {
  info(message: string, meta?: Record<string, unknown>): void
  warn(message: string, meta?: Record<string, unknown>): void
  error(message: string, meta?: Record<string, unknown>): void
}

export function createLogger(filePath: string | null, options: { console?: boolean } = {}): Logger {
  let fileReady = false

  if (filePath) {
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      fileReady = true
    } catch {
      fileReady = false
    }
  }

  const rotate = (): void => {
    if (!filePath || !existsSync(filePath)) return
    try {
      if (statSync(filePath).size < MAX_BYTES) return
      for (let index = KEEP_FILES - 1; index >= 1; index -= 1) {
        const from = index === 1 ? filePath : `${filePath}.${index - 1}`
        const to = `${filePath}.${index}`
        if (existsSync(from)) renameSync(from, to)
      }
    } catch {
      // Rotation is best-effort; logging must never break the app.
    }
  }

  const write = (level: LogLevel, message: string, meta?: Record<string, unknown>): void => {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      message,
      ...(meta ?? {}),
    })

    if (options.console) {
      const channel =
        level === 'error' ? console.error : level === 'warn' ? console.warn : console.info
      channel(`[${level}] ${message}`)
    }

    if (!fileReady || !filePath) return
    try {
      rotate()
      appendFileSync(filePath, `${line}\n`, 'utf8')
    } catch {
      // Ignore disk errors; the app continues without a log entry.
    }
  }

  return {
    info: (message, meta) => write('info', message, meta),
    warn: (message, meta) => write('warn', message, meta),
    error: (message, meta) => write('error', message, meta),
  }
}

export function logPathFor(userDataPath: string): string {
  return join(userDataPath, 'logs', 'app.log')
}
