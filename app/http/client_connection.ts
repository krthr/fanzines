import type { HttpContext } from '@adonisjs/core/http'

const CLIENT_ABORT_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNABORTED',
  'ERR_STREAM_PREMATURE_CLOSE',
  'EPIPE',
])

export default class ClientConnection {
  readonly #ctx: HttpContext

  constructor(ctx: HttpContext) {
    this.#ctx = ctx
  }

  isDisconnected(): boolean {
    const incoming = this.#ctx.request.request
    return (
      incoming.readableAborted ||
      (incoming.destroyed && !incoming.complete && !incoming.readableEnded) ||
      this.#ctx.response.response.destroyed
    )
  }

  isAbortError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false
    }

    const { code, message, name } = error as {
      code?: unknown
      message?: unknown
      name?: unknown
    }
    if (code === 'ECONNRESET' && message === 'aborted') {
      return true
    }

    if (!this.isDisconnected()) {
      return false
    }

    if (typeof code === 'string' && CLIENT_ABORT_ERROR_CODES.has(code)) {
      return true
    }

    return message === 'aborted' || name === 'AbortError'
  }
}
