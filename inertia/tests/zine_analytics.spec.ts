import { test } from '@japa/runner'
import type { PostHog } from 'posthog-js'
import {
  initZineAnalytics,
  resetZineAnalyticsClient,
  syncZineAnalyticsUser,
} from '../utils/zine_analytics_client.js'

interface FakeBrowserPostHog {
  calls: Array<{ method: string; args: unknown[] }>
  init: (token: string, config?: Record<string, unknown>) => unknown
  identify: (id: string) => void
  reset: () => void
  capture: (event: string, properties?: Record<string, unknown>) => void
  captureException: (error: unknown, properties?: Record<string, unknown>) => void
}

function createFakeBrowserPostHog(): FakeBrowserPostHog {
  const calls: Array<{ method: string; args: unknown[] }> = []
  const client: FakeBrowserPostHog = {
    calls,
    init(token, config) {
      calls.push({ method: 'init', args: [token, config] })
      return client
    },
    identify(id) {
      calls.push({ method: 'identify', args: [id] })
    },
    reset() {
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
    assert.equal(initConfig.persistence, 'memory')
    assert.deepEqual(initConfig.tracing_headers, ['fanzines.app'])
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
})
