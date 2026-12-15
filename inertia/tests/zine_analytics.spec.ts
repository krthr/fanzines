import { test } from '@japa/runner'
import type { PostHog, PostHogConfig } from 'posthog-js'
import {
  captureZineException,
  initZineAnalytics,
  resetZineAnalyticsClient,
  syncZineAnalyticsUser,
  withPostHog,
} from '../utils/zine_analytics_client.js'

interface FakeBrowserPostHog {
  calls: Array<{ method: string; args: unknown[] }>
  init: (token: string, config?: Partial<PostHogConfig>) => unknown
  get_property: (name: string) => string | undefined
  get_distinct_id: () => string
  identify: (id: string) => void
  reset: () => void
  capture: (event: string, properties?: Record<string, unknown>) => void
  captureException: (error: unknown, properties?: Record<string, unknown>) => void
}

function createFakeBrowserPostHog(): FakeBrowserPostHog {
  const calls: Array<{ method: string; args: unknown[] }> = []
  let distinctId = 'anonymous'
  const client: FakeBrowserPostHog = {
    calls,
    init(token, config) {
      calls.push({ method: 'init', args: [token, config] })
      config?.loaded?.(client as unknown as PostHog)
      return client
    },
    get_property(name) {
      if (name !== '$user_state') return undefined
      return distinctId === 'anonymous' ? 'anonymous' : 'identified'
    },
    get_distinct_id() {
      return distinctId
    },
    identify(id) {
      distinctId = id
      calls.push({ method: 'identify', args: [id] })
    },
    reset() {
      distinctId = 'anonymous'
      calls.push({ method: 'reset', args: [] })
    },
    capture(event, properties) {
      calls.push({ method: 'capture', args: [event, properties] })
    },
    captureException(error, properties) {
      calls.push({ method: 'captureException', args: [error, properties] })
    },
  }
  return client
}

test.group('zineAnalyticsClient', (group) => {
  const originalWindow = globalThis.window

  group.each.setup(() => {
    resetZineAnalyticsClient()
    Object.defineProperty(globalThis, 'window', {
      value: { location: { hostname: 'fanzines.app', pathname: '/editor' } },
      configurable: true,
      writable: true,
    })

    return () => {
      resetZineAnalyticsClient()
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      })
    }
  })

  test('keeps an initially anonymous visitor anonymous', async ({ assert }) => {
    const fake = createFakeBrowserPostHog()

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: 'https://us.i.posthog.com',
      initialUserId: null,
      loadClient: async () => fake as unknown as PostHog,
    })
    await Promise.resolve()
    await Promise.resolve()

    syncZineAnalyticsUser(null)

    assert.lengthOf(fake.calls, 1)
    assert.equal(fake.calls[0].method, 'init')
    const initConfig = fake.calls[0].args[1] as Record<string, unknown>
    assert.equal(fake.get_distinct_id(), 'anonymous')
    assert.isTrue(initConfig.mask_personal_data_properties)
    assert.include(initConfig.custom_personal_data_properties as string[], 'q')
    assert.deepEqual(initConfig.tracing_headers, ['fanzines.app'])
  })

  test('does not send an admin search referrer to PostHog', async ({ assert }) => {
    Object.defineProperty(window, 'document', {
      value: { referrer: 'https://fanzines.app/admin/users?q=private%40example.org' },
    })
    Object.defineProperty(window.location, 'origin', { value: 'https://fanzines.app' })
    const fake = createFakeBrowserPostHog()
    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: 'https://us.i.posthog.com',
      loadClient: async () => fake as unknown as PostHog,
    })
    await Promise.resolve()
    syncZineAnalyticsUser('10')
    await Promise.resolve()
    assert.isEmpty(fake.calls)
  })

  test('identifies on login, deduplicates, resets on account switch, and resets on logout', async ({
    assert,
  }) => {
    const fake = createFakeBrowserPostHog()

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: 'https://us.i.posthog.com',
      initialUserId: null,
      loadClient: async () => fake as unknown as PostHog,
    })
    await Promise.resolve()
    await Promise.resolve()

    syncZineAnalyticsUser('10')
    syncZineAnalyticsUser('10')
    syncZineAnalyticsUser('20')
    syncZineAnalyticsUser(null)
    syncZineAnalyticsUser(null)

    assert.deepEqual(
      fake.calls.slice(1).map((call) => [call.method, ...call.args]),
      [['identify', '10'], ['reset'], ['identify', '20'], ['reset']]
    )
  })

  test('stays anonymous when logout occurs before posthog-js loads', async ({ assert }) => {
    const fake = createFakeBrowserPostHog()
    let resolveLoad!: (client: PostHog) => void
    const deferredLoad = new Promise<PostHog>((resolve) => {
      resolveLoad = resolve
    })

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: 'https://us.i.posthog.com',
      initialUserId: '42',
      loadClient: () => deferredLoad,
    })

    syncZineAnalyticsUser(null)
    resolveLoad(fake as unknown as PostHog)
    await Promise.resolve()
    await Promise.resolve()

    assert.lengthOf(fake.calls, 1)
    assert.equal(fake.calls[0].method, 'init')
    const initConfig = fake.calls[0].args[1] as Record<string, unknown>
    assert.equal(fake.get_distinct_id(), 'anonymous')
    assert.isTrue(initConfig.mask_personal_data_properties)
    assert.include(initConfig.custom_personal_data_properties as string[], 'q')
  })

  test('uses the new account when login occurs before posthog-js loads', async ({ assert }) => {
    const fake = createFakeBrowserPostHog()
    let resolveLoad!: (client: PostHog) => void
    const deferredLoad = new Promise<PostHog>((resolve) => {
      resolveLoad = resolve
    })

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: 'https://us.i.posthog.com',
      initialUserId: null,
      loadClient: () => deferredLoad,
    })

    syncZineAnalyticsUser('99')
    resolveLoad(fake as unknown as PostHog)
    await Promise.resolve()
    await Promise.resolve()

    assert.equal(fake.get_distinct_id(), '99')
  })

  test('a reporting failure cannot interrupt recovery or later telemetry', async ({ assert }) => {
    const fake = createFakeBrowserPostHog()
    fake.captureException = () => {
      throw new Error('SDK unavailable')
    }
    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: '/ingest',
      loadClient: async () => fake as unknown as PostHog,
    })
    captureZineException(new Error('Queued failure'))
    await Promise.resolve()
    await Promise.resolve()
    assert.doesNotThrow(() => captureZineException(new Error('Live failure')))
    withPostHog((client) => client.capture('zine_cloud_save_succeeded'))
    assert.equal(fake.calls.at(-1)?.args[0], 'zine_cloud_save_succeeded')
  })

  test('captureZineException defaults surface to client and respects overrides', async ({
    assert,
  }) => {
    const fake = createFakeBrowserPostHog()

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: '/ingest',
      loadClient: async () => fake as unknown as PostHog,
    })
    await Promise.resolve()
    await Promise.resolve()

    captureZineException(new Error('Global client failure'))
    captureZineException(new Error('Editor failure'), { surface: 'zine_editor' })

    const captureCalls = fake.calls.filter((call) => call.method === 'captureException')
    assert.lengthOf(captureCalls, 2)
    assert.equal((captureCalls[0].args[1] as Record<string, unknown>).surface, 'client')
    assert.equal((captureCalls[1].args[1] as Record<string, unknown>).surface, 'zine_editor')
  })

  test('retries initialization after a transient loadClient rejection', async ({ assert }) => {
    const fake = createFakeBrowserPostHog()

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: '/ingest',
      loadClient: async () => {
        throw new Error('ChunkLoadError')
      },
    })
    await Promise.resolve()
    await Promise.resolve()

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: '/ingest',
      loadClient: async () => fake as unknown as PostHog,
    })
    await Promise.resolve()
    await Promise.resolve()

    assert.lengthOf(fake.calls, 1)
    assert.equal(fake.calls[0].method, 'init')
  })
})
