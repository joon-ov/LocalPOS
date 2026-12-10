import { ipcMain } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import type { ZodType } from 'zod'
import { AppError } from '../../shared/errors'
import type { Session, Result } from '../../shared/types'
import type { IpcContext } from './context'
import { fail, isExpectedError, ok, toPublicError } from './envelope'
import { checkAccess } from './policy'
import type { ChannelPolicy } from './policy'

/**
 * Guards every call (architecture §4.3):
 * trusted sender → session/role → forced-password gate → Zod → service → envelope.
 */
export function isTrustedSender(event: IpcMainInvokeEvent, trustedOrigins: string[]): boolean {
  const frameUrl = event.senderFrame?.url
  if (!frameUrl) return false
  return trustedOrigins.some((origin) => frameUrl.startsWith(origin))
}

export type Handler<TInput, TOutput> = (
  input: TInput,
  context: IpcContext,
  session: Session | null
) => TOutput | Promise<TOutput>

export interface HandlerOptions extends ChannelPolicy {
  schema?: ZodType
}

export function registerHandler<TInput = unknown, TOutput = unknown>(
  channel: string,
  context: IpcContext,
  handler: Handler<TInput, TOutput>,
  options: HandlerOptions = {}
): void {
  ipcMain.handle(channel, async (event, rawInput): Promise<Result<TOutput>> => {
    try {
      if (!isTrustedSender(event, context.trustedOrigins)) {
        throw new AppError('FORBIDDEN', 'Untrusted sender')
      }

      const session = context.sessions.get()
      const denial = checkAccess(options, session)
      if (denial) throw denial

      if (!options.public) context.sessions.touch()

      const input = (options.schema ? options.schema.parse(rawInput) : rawInput) as TInput
      return ok(await handler(input, context, session))
    } catch (error) {
      if (isExpectedError(error)) {
        const payload = toPublicError(error)
        context.logger.warn('ipc.rejected', { channel, code: payload.code })
        return fail(payload)
      }
      context.logger.error('ipc.failed', {
        channel,
        message: error instanceof Error ? error.message : String(error)
      })
      return fail(toPublicError(error))
    }
  })
}
