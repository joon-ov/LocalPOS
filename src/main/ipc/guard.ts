import { ipcMain } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import type { ZodType } from 'zod'
import { AppError } from '../../shared/errors'
import type { Result } from '../../shared/types'
import type { IpcContext } from './context'
import { isExpectedError, fail, ok, toPublicError } from './envelope'

/**
 * Guards every call (architecture §4.3):
 * trusted sender → (session/role later) → Zod input → service → envelope.
 *
 * M0 has only public channels, so no session requirement is wired yet; the
 * `requireSession` hook lands with M1 auth.
 */
export function isTrustedSender(event: IpcMainInvokeEvent, trustedOrigins: string[]): boolean {
  const frameUrl = event.senderFrame?.url
  if (!frameUrl) return false
  return trustedOrigins.some((origin) => frameUrl.startsWith(origin))
}

export type Handler<TInput, TOutput> = (
  input: TInput,
  context: IpcContext,
) => TOutput | Promise<TOutput>

export function registerHandler<TInput = unknown, TOutput = unknown>(
  channel: string,
  context: IpcContext,
  handler: Handler<TInput, TOutput>,
  schema?: ZodType,
): void {
  ipcMain.handle(channel, async (event, rawInput): Promise<Result<TOutput>> => {
    try {
      if (!isTrustedSender(event, context.trustedOrigins)) {
        throw new AppError('FORBIDDEN', 'Untrusted sender')
      }

      const input = (schema ? schema.parse(rawInput) : rawInput) as TInput
      return ok(await handler(input, context))
    } catch (error) {
      if (isExpectedError(error)) {
        context.logger.warn('ipc.rejected', { channel, code: toPublicError(error).code })
      } else {
        context.logger.error('ipc.failed', {
          channel,
          message: error instanceof Error ? error.message : String(error),
        })
      }
      return fail(toPublicError(error))
    }
  })
}
