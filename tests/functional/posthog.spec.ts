import { IncomingMessage } from 'node:http'
import { Socket } from 'node:net'
import { test } from '@japa/runner'
import { Exception } from '@adonisjs/core/exceptions'
import testUtils from '@adonisjs/core/services/test_utils'
import PosthogContextMiddleware from '#middleware/posthog_context_middleware'
import HttpExceptionHandler from '#exceptions/handler'
import { UserFactory } from '#database/factories/user_factory'
import { useFakePostHog } from '#tests/helpers/fake_posthog'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

test.group('PostHog server context and error reporting', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('prefers the authenticated user ID over client tracing headers', async ({ assert }) => {
    const fakePostHog = useFakePostHog()
    const user = await UserFactory.create()
    const ctx = await testUtils.createHttpContext()

    ctx.request.request.headers['x-posthog-distinct-id'] = 'spoofed-client-id'
    ctx.request.request.headers['x-posthog-session-id'] = 'session-123'
    Object.defineProperty(ctx, 'auth', {
      value: { user },
      configurable: true,
    })

    const middleware = new PosthogContextMiddleware()
    let observedContext: typeof fakePostHog.currentContext

    await middleware.handle(ctx, async () => {
      observedContext = fakePostHog.currentContext
    })

    assert.deepEqual(observedContext, {
      distinctId: String(user.id),
      sessionId: 'session-123',
    })
  })

  test('falls back to a generated UUID when x-posthog-distinct-id is blank', async ({ assert }) => {
    const fakePostHog = useFakePostHog()
    const ctx = await testUtils.createHttpContext()

    ctx.request.request.headers['x-posthog-distinct-id'] = '   '
    Object.defineProperty(ctx, 'auth', {
      value: { user: undefined },
      configurable: true,
    })

    const middleware = new PosthogContextMiddleware()
    let observedContext: typeof fakePostHog.currentContext

    await middleware.handle(ctx, async () => {
      observedContext = fakePostHog.currentContext
    })

    assert.exists(observedContext)
    assert.match(observedContext!.distinctId!, UUID_PATTERN)
    assert.deepEqual(observedContext!.options, { process_person_profile: false })
  })

  test('preserves anonymous tracing headers with personless options', async ({ assert }) => {
    const fakePostHog = useFakePostHog()
    const ctx = await testUtils.createHttpContext()

    ctx.request.request.headers['x-posthog-distinct-id'] = 'anon-browser-id'
    ctx.request.request.headers['x-posthog-session-id'] = 'anon-session-id'
    Object.defineProperty(ctx, 'auth', {
      value: { user: undefined },
      configurable: true,
    })

    const middleware = new PosthogContextMiddleware()
    let observedContext: typeof fakePostHog.currentContext

    await middleware.handle(ctx, async () => {
      observedContext = fakePostHog.currentContext
    })

    assert.deepEqual(observedContext, {
      distinctId: 'anon-browser-id',
      sessionId: 'anon-session-id',
      options: { process_person_profile: false },
    })
  })

  test('reports 500 errors to PostHog and skips ignored 404 errors', async ({ assert }) => {
    const fakePostHog = useFakePostHog()
    const user = await UserFactory.create()
    const req = new IncomingMessage(new Socket())
    req.url = '/editor?tab=pages'
    req.method = 'GET'
    const ctx = await testUtils.createHttpContext({ req })
    Object.defineProperty(ctx, 'auth', {
      value: { user },
      configurable: true,
    })

    const handler = new HttpExceptionHandler()
    const notFound = new Exception('Missing page', { status: 404 })
    await handler.report(notFound, ctx)
    assert.lengthOf(fakePostHog.exceptions, 0)

    const failure = new Error('Unexpected server failure')
    await handler.report(failure, ctx)
    assert.lengthOf(fakePostHog.exceptions, 1)
    assert.equal(fakePostHog.exceptions[0].error, failure)
    assert.equal(fakePostHog.exceptions[0].distinctId, String(user.id))
    assert.equal(fakePostHog.exceptions[0].properties?.status_code, 500)
    assert.equal(fakePostHog.exceptions[0].properties?.http_method, 'GET')
    assert.equal(fakePostHog.exceptions[0].properties?.route_path, '/editor')
  })
})
