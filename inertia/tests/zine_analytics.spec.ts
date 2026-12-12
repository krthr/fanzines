import { test } from '@japa/runner'
import type { PostHog } from 'posthog-js'
import {
  captureZineException,
  initZineAnalytics,
  resetZineAnalyticsClient,
  syncZineAnalyticsUser,
} from '../utils/zine_analytics_client.js'

interface FakeBrowserPostHog {
  calls: Array<{ method: string; args: unknown[] }>
  init: (token: string, config?: Record<string, unknown>) => unknown
  get_distinct_id: () => string
  get_property: (key: string) => unknown
  identify: (id: string) => void
  reset: () => void
  capture: (event: string, properties?: Record<string, unknown>) => void
  captureException: (error: unknown, properties?: Record<string, unknown>) => void
}

function createFakeBrowserPostHog(persisted?: {
  distinctId: string
  userState: 'anonymous' | 'identified'
}): FakeBrowserPostHog {
  const calls: Array<{ method: string; args: unknown[] }> = []
  let distinctId = persisted?.distinctId ?? 'anon-initial'
  let userState: 'anonymous' | 'identified' = persisted?.userState ?? 'anonymous'

  const client: FakeBrowserPostHog = {
    calls,
    init(token, config) {
      calls.push({ method: 'init', args: [token, config] })
      return client
    },
    get_distinct_id() {
      return distinctId
    },
    get_property(key) {
      return key === '$user_state' ? userState : undefined
    },
    identify(id) {
      calls.push({ method: 'identify', args: [id] })
      distinctId = id
      userState = 'identified'
    },
    reset() {
      calls.push({ method: 'reset', args: [] })
      distinctId = 'anon-reset'
      userState = 'anonymous'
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

  test('does not bootstrap or reset an initially anonymous visitor', async ({ assert }) => {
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
    assert.isUndefined(initConfig.bootstrap)
    assert.isFalse(initConfig.autocapture)
    assert.isTrue(initConfig.disable_session_recording)
    assert.isFalse(initConfig.capture_heatmaps)
    assert.isFalse(initConfig.capture_dead_clicks)
    assert.isTrue(initConfig.disable_conversations)
    assert.isTrue(initConfig.mask_personal_data_properties)
    assert.include(initConfig.custom_personal_data_properties as string[], 'q')
    assert.equal(initConfig.persistence, 'localStorage+cookie')
    assert.deepEqual(initConfig.tracing_headers, ['fanzines.app'])
  })

  test('resets a different persisted user on init without merging accounts', async ({ assert }) => {
    const fake = createFakeBrowserPostHog({ distinctId: '10', userState: 'identified' })

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: '/ingest',
      initialUserId: '20',
      loadClient: async () => fake as unknown as PostHog,
    })
    await Promise.resolve()
    await Promise.resolve()

    assert.deepEqual(
      fake.calls.slice(1).map((call) => [call.method, ...call.args]),
      [['reset'], ['identify', '20']]
    )
  })

  test('resets a stale persisted user when a guest loads a shared browser', async ({ assert }) => {
    const fake = createFakeBrowserPostHog({ distinctId: '10', userState: 'identified' })

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: '/ingest',
      initialUserId: null,
      loadClient: async () => fake as unknown as PostHog,
    })
    await Promise.resolve()
    await Promise.resolve()

    assert.deepEqual(
      fake.calls.slice(1).map((call) => [call.method, ...call.args]),
      [['reset']]
    )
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

  test('avoids bootstrapping a logged-out user when logout occurs before posthog-js loads', async ({
    assert,
  }) => {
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
    assert.isUndefined(initConfig.bootstrap)
    assert.isTrue(initConfig.mask_personal_data_properties)
    assert.include(initConfig.custom_personal_data_properties as string[], 'q')
  })

  test('bootstraps the new user when login occurs before posthog-js loads', async ({ assert }) => {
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

    assert.lengthOf(fake.calls, 1)
    assert.equal(fake.calls[0].method, 'init')
    const initConfig = fake.calls[0].args[1] as Record<string, unknown>
    assert.deepEqual(initConfig.bootstrap, {
      distinctID: '99',
      isIdentifiedID: true,
    })
  })

  test('passes ui_host to posthog.init when uiHost is provided', async ({ assert }) => {
    const fake = createFakeBrowserPostHog()

    initZineAnalytics({
      projectToken: 'phc_test_token',
      host: '/ingest',
      uiHost: 'https://us.posthog.com',
      loadClient: async () => fake as unknown as PostHog,
    })
    await Promise.resolve()
    await Promise.resolve()

    assert.lengthOf(fake.calls, 1)
    assert.equal(fake.calls[0].method, 'init')
    const initConfig = fake.calls[0].args[1] as Record<string, unknown>
    assert.equal(initConfig.api_host, '/ingest')
    assert.equal(initConfig.ui_host, 'https://us.posthog.com')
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
