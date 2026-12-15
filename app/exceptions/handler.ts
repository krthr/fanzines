import { STATUS_CODES } from 'node:http'
import app from '@adonisjs/core/services/app'
import { type HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'
import { getCurrentSpan } from '@adonisjs/otel/helpers'

const CLIENT_ABORT_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNABORTED',
  'ERR_STREAM_PREMATURE_CLOSE',
  'EPIPE',
])

export default class HttpExceptionHandler extends ExceptionHandler {
  /**
   * In debug mode, the exception handler will display verbose errors
   * with pretty printed stack traces.
   */
  protected debug = !app.inProduction

  /**
   * Status pages are used to display a custom HTML pages for certain error
   * codes. You might want to enable them in production only, but feel
   * free to enable them in development as well.
   */
  protected renderStatusPages = app.inProduction

  /**
   * Expected client errors should not be reported to logs or PostHog.
   */
  protected ignoreStatuses = [400, 401, 403, 404, 409, 410, 422, 429]

  /**
   * Status pages is a collection of error code range and a callback
   * to return the HTML contents to send as a response.
   */
  protected statusPages: Record<StatusPageRange, StatusPageRenderer> = {
    '404': (_, ctx) => {
      ctx.response.header('X-Robots-Tag', 'noindex, nofollow')
      const { inertia } = ctx as Partial<HttpContext>
      if (!inertia) {
        return '<p>Not Found</p>'
      }
      return inertia.render('errors/not_found', {})
    },
    '500..599': (error, ctx) => {
      ctx.response.header('X-Robots-Tag', 'noindex, nofollow')
      const status =
        typeof (error as { status?: unknown })?.status === 'number'
          ? (error as { status: number }).status
          : 500
      const { inertia } = ctx as Partial<HttpContext>
      if (!inertia) {
        return `<p>${STATUS_CODES[status] ?? 'Internal Server Error'}</p>`
      }
      return inertia.render('errors/server_error', { status })
    },
  }

  /**
   * The method is used for handling errors and returning
   * response to the client
   */
  async handle(error: unknown, ctx: HttpContext) {
    if (this.#isClientAbortedError(error, ctx)) {
      // flow-allow response.md: Aborted client connections cannot receive an Inertia page or redirect
      ctx.response.status(499)
      return
    }

    return super.handle(error, ctx)
  }

  /**
   * The method is used to report error to the logging service or
   * the a third party error monitoring service.
   *
   * @note You should not attempt to send a response from this method.
   */
  async report(error: unknown, ctx: HttpContext) {
    if (this.#isClientAbortedError(error, ctx)) {
      return
    }

    await super.report(error, ctx)

    const httpError = this.toHttpError(error)
    if (!this.shouldReport(httpError)) {
      return
    }

    const posthog = await app.container.make('posthog')
    if (!posthog) {
      return
    }

    const userId = ctx.auth?.user ? String(ctx.auth.user.id) : undefined
    const headerDistinctId = ctx.request.header('x-posthog-distinct-id')?.trim() || undefined
    const headerSessionId = ctx.request.header('x-posthog-session-id')?.trim() || undefined
    const distinctId = userId ?? headerDistinctId
    const spanContext = getCurrentSpan()?.spanContext()
    const hasValidSpanContext = Boolean(
      spanContext &&
      spanContext.traceId &&
      spanContext.spanId &&
      !/^0+$/.test(spanContext.traceId) &&
      !/^0+$/.test(spanContext.spanId)
    )

    posthog.captureException(error, {
      ...(distinctId ? { distinctId } : {}),
      ...(!userId ? { options: { process_person_profile: false } } : {}),
      properties: {
        app: 'fanzines',
        surface: 'server',
        route_name: ctx.route?.name,
        http_method: ctx.request.method(),
        route_path: ctx.request.url(false),
        status_code: httpError.status,
        ...(headerSessionId ? { $session_id: headerSessionId } : {}),
        ...(hasValidSpanContext
          ? { $trace_id: spanContext!.traceId, $span_id: spanContext!.spanId }
          : {}),
      },
    })
  }

  #isClientAbortedError(error: unknown, ctx: HttpContext): boolean {
    if (!error || typeof error !== 'object') {
      return false
    }

    const { code, message } = error as { code?: unknown; message?: unknown }
    if (code === 'ECONNRESET' && message === 'aborted') {
      return true
    }

    const incoming = ctx.request.request
    const clientDisconnected =
      incoming.readableAborted ||
      (incoming.destroyed && !incoming.complete && !incoming.readableEnded) ||
      ctx.response.response.destroyed

    if (!clientDisconnected) {
      return false
    }

    if (typeof code === 'string' && CLIENT_ABORT_ERROR_CODES.has(code)) {
      return true
    }

    return message === 'aborted'
  }
}
