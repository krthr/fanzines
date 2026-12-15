import app from '@adonisjs/core/services/app'
import string from '@adonisjs/core/helpers/string'
import { setAttributes } from '@adonisjs/otel/helpers'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

export default class PosthogContextMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const posthog = await app.container.make('posthog')
    if (!posthog) {
      return next()
    }

    const headerDistinctId = ctx.request.header('x-posthog-distinct-id')?.trim()
    const headerSessionId = ctx.request.header('x-posthog-session-id')?.trim()
    const userId = ctx.auth.user ? String(ctx.auth.user.id) : undefined
    const distinctId = userId || headerDistinctId || string.uuid()

    const requestId = ctx.request.id()
    setAttributes({
      ...(requestId && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)
        ? { request_id: requestId }
        : {}),
      posthogDistinctId: distinctId,
      ...(headerSessionId ? { sessionId: headerSessionId } : {}),
    })

    return posthog.withContext(
      {
        distinctId,
        ...(headerSessionId ? { sessionId: headerSessionId } : {}),
        ...(!userId ? { options: { process_person_profile: false } } : {}),
      },
      () => next()
    )
  }
}
