import { IncomingMessage } from 'node:http'
import { Socket } from 'node:net'
import { type Attributes, context, type Span, trace, TraceFlags } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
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

  test('preserves distinctId and $session_id for signed-in errors without forcing personless mode', async ({
    assert,
  }) => {
    const fakePostHog = useFakePostHog()
    const user = await UserFactory.create()
    const ctx = await testUtils.createHttpContext()

    ctx.request.request.headers['x-posthog-distinct-id'] = 'spoofed-client-id'
    ctx.request.request.headers['x-posthog-session-id'] = 'signed-in-session-123'
    Object.defineProperty(ctx, 'auth', {
      value: { user },
      configurable: true,
    })

    const handler = new HttpExceptionHandler()
    const failure = new Error('Signed-in failure')
    await handler.report(failure, ctx)

    assert.lengthOf(fakePostHog.exceptions, 1)
    assert.equal(fakePostHog.exceptions[0].distinctId, String(user.id))
    assert.equal(fakePostHog.exceptions[0].properties?.$session_id, 'signed-in-session-123')
    assert.isUndefined(fakePostHog.exceptions[0].options)
  })

  test('preserves anonymous headers and personless options when reporting errors', async ({
    assert,
  }) => {
    const fakePostHog = useFakePostHog()
    const ctx = await testUtils.createHttpContext()

    ctx.request.request.headers['x-posthog-distinct-id'] = 'anon-browser-id'
    ctx.request.request.headers['x-posthog-session-id'] = 'anon-session-id'
    Object.defineProperty(ctx, 'auth', {
      value: { user: undefined },
      configurable: true,
    })

    const handler = new HttpExceptionHandler()
    const failure = new Error('Anonymous failure')
    await handler.report(failure, ctx)

    assert.lengthOf(fakePostHog.exceptions, 1)
    assert.equal(fakePostHog.exceptions[0].distinctId, 'anon-browser-id')
    assert.equal(fakePostHog.exceptions[0].properties?.$session_id, 'anon-session-id')
    assert.deepEqual(fakePostHog.exceptions[0].options, { process_person_profile: false })
  })

  test('attaches active OpenTelemetry trace and span IDs to reported exceptions', async ({
    assert,
    cleanup,
  }) => {
    const fakePostHog = useFakePostHog()
    const contextManager = new AsyncLocalStorageContextManager().enable()
    context.setGlobalContextManager(contextManager)
    cleanup(() => {
      contextManager.disable()
      context.disable()
    })

    const ctx = await testUtils.createHttpContext()
    Object.defineProperty(ctx, 'auth', {
      value: { user: undefined },
      configurable: true,
    })

    const traceId = '0123456789abcdef0123456789abcdef'
    const spanId = '0123456789abcdef'
    const spanContext = trace.setSpanContext(context.active(), {
      traceId,
      spanId,
      traceFlags: TraceFlags.SAMPLED,
    })

    const handler = new HttpExceptionHandler()
    const failure = new Error('Traced failure')
    await context.with(spanContext, () => handler.report(failure, ctx))

    assert.lengthOf(fakePostHog.exceptions, 1)
    assert.equal(fakePostHog.exceptions[0].properties?.$trace_id, traceId)
    assert.equal(fakePostHog.exceptions[0].properties?.$span_id, spanId)
  })

  test('attaches posthogDistinctId and sessionId to the active OpenTelemetry span', async ({
    assert,
    cleanup,
  }) => {
    useFakePostHog()
    const contextManager = new AsyncLocalStorageContextManager().enable()
    context.setGlobalContextManager(contextManager)
    cleanup(() => {
      contextManager.disable()
      context.disable()
    })

    const recordedAttributes: Attributes = {}
    const fakeSpan = {
      setAttributes(attrs: Attributes) {
        Object.assign(recordedAttributes, attrs)
        return this
      },
      setAttribute(key: string, value: Attributes[string]) {
        recordedAttributes[key] = value
        return this
      },
    } as unknown as Span

    const user = await UserFactory.create()
    const ctx = await testUtils.createHttpContext()
    ctx.request.request.headers['x-posthog-session-id'] = 'otel-session-456'
    Object.defineProperty(ctx, 'auth', {
      value: { user },
      configurable: true,
    })

    const middleware = new PosthogContextMiddleware()
    const spanContext = trace.setSpan(context.active(), fakeSpan)
    await context.with(spanContext, () => middleware.handle(ctx, async () => {}))

    assert.deepEqual(recordedAttributes, {
      posthogDistinctId: String(user.id),
      sessionId: 'otel-session-456',
    })
  })

  test('omits sessionId on the active OpenTelemetry span when the header is absent', async ({
    assert,
    cleanup,
  }) => {
    useFakePostHog()
    const contextManager = new AsyncLocalStorageContextManager().enable()
    context.setGlobalContextManager(contextManager)
    cleanup(() => {
      contextManager.disable()
      context.disable()
    })

    const recordedAttributes: Attributes = {}
    const fakeSpan = {
      setAttributes(attrs: Attributes) {
        Object.assign(recordedAttributes, attrs)
        return this
      },
      setAttribute(key: string, value: Attributes[string]) {
        recordedAttributes[key] = value
        return this
      },
    } as unknown as Span

    const user = await UserFactory.create()
    const ctx = await testUtils.createHttpContext()
    Object.defineProperty(ctx, 'auth', {
      value: { user },
      configurable: true,
    })

    const middleware = new PosthogContextMiddleware()
    const spanContext = trace.setSpan(context.active(), fakeSpan)
    await context.with(spanContext, () => middleware.handle(ctx, async () => {}))

    assert.deepEqual(recordedAttributes, {
      posthogDistinctId: String(user.id),
    })
  })
})
