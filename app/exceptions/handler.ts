import app from '@adonisjs/core/services/app'
import { type HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'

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
    '404': (_, { inertia, response }) => {
      response.header('X-Robots-Tag', 'noindex, nofollow')
      return inertia.render('errors/not_found', {})
    },
    '500..599': (error, { inertia, response }) => {
      response.header('X-Robots-Tag', 'noindex, nofollow')
      const status =
        typeof (error as { status?: unknown })?.status === 'number'
          ? (error as { status: number }).status
          : 500
      return inertia.render('errors/server_error', { status })
    },
  }

  /**
   * The method is used for handling errors and returning
   * response to the client
   */
  async handle(error: unknown, ctx: HttpContext) {
    return super.handle(error, ctx)
  }

  /**
   * The method is used to report error to the logging service or
   * the a third party error monitoring service.
   *
   * @note You should not attempt to send a response from this method.
   */
  async report(error: unknown, ctx: HttpContext) {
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
    posthog.captureException(error, {
      ...(userId ? { distinctId: userId } : {}),
      properties: {
        app: 'fanzines',
        surface: 'server',
        route_name: ctx.route?.name,
        http_method: ctx.request.method(),
        route_path: ctx.request.url(false),
        status_code: httpError.status,
      },
    })
  }
}
