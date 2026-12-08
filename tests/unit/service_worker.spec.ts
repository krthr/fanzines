import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'

test.group('Service worker routing and cache rules', () => {
  test('matches public localized pages and excludes auth or system paths')
    .with([
      { path: '/', cacheable: true },
      { path: '/en', cacheable: true },
      { path: '/en/', cacheable: true },
      { path: '/fr', cacheable: true },
      { path: '/pt-br', cacheable: true },
      { path: '/editor', cacheable: true },
      { path: '/en/editor', cacheable: true },
      { path: '/fr/privacy', cacheable: true },
      { path: '/pt-br/terms', cacheable: true },
      { path: '/login', cacheable: false },
      { path: '/en/login', cacheable: false },
      { path: '/signup', cacheable: false },
      { path: '/logout', cacheable: false },
      { path: '/oauth/google/callback', cacheable: false },
      { path: '/health', cacheable: false },
      { path: '/es', cacheable: false },
    ])
    .run(async ({ assert }, { path, cacheable }) => {
      const source = await readFile(app.publicPath('sw.js'), 'utf8')
      const sandbox: Record<string, unknown> = {
        URL,
        Response,
        caches: { open: async () => ({}) },
        fetch: async () => new Response(''),
        self: {
          location: { origin: 'https://fanzines.app' },
          addEventListener: () => {},
        },
      }
      const script = `${source}\n;globalThis.__testExports = { CACHEABLE_PAGE_PATH }`
      vm.runInNewContext(script, sandbox)

      const exports = sandbox.__testExports as { CACHEABLE_PAGE_PATH: RegExp }
      assert.equal(
        exports.CACHEABLE_PAGE_PATH.test(path),
        cacheable,
        `Unexpected match for ${path}`
      )
    })

  test('clears dynamic page caches on logout and OAuth callback without racing', async ({
    assert,
  }) => {
    const source = await readFile(app.publicPath('sw.js'), 'utf8')
    const deletedCaches: string[] = []
    const listeners = new Map<string, (event: unknown) => void>()

    const sandbox: Record<string, unknown> = {
      URL,
      Response,
      caches: {
        delete: async (name: string) => {
          deletedCaches.push(name)
          return true
        },
      },
      fetch: async () => new Response('', { status: 302 }),
      self: {
        location: { origin: 'https://fanzines.app' },
        addEventListener: (name: string, fn: (event: unknown) => void) => {
          listeners.set(name, fn)
        },
      },
    }
    vm.runInNewContext(source.replace('__SW_CACHE_VERSION__', 'test'), sandbox)

    const onFetch = listeners.get('fetch')
    assert.isDefined(onFetch)

    for (const req of [
      { url: 'https://fanzines.app/logout', method: 'DELETE' },
      { url: 'https://fanzines.app/oauth/google/callback?code=123', method: 'GET' },
    ]) {
      deletedCaches.length = 0
      let responsePromise: Promise<Response> | null = null
      onFetch!({
        request: {
          url: req.url,
          method: req.method,
          mode: 'navigate',
          headers: new Headers(),
        },
        respondWith: (promise: Promise<Response>) => {
          responsePromise = promise
        },
        waitUntil: () => {},
      })

      assert.isNotNull(responsePromise, `Expected SW to intercept ${req.method} ${req.url}`)
      await responsePromise!
      assert.includeMembers(deletedCaches, ['fanzines-pages-test', 'fanzines-inertia-test'])
    }
  })

  test('does not cache Inertia JSON responses carrying flash messages', async ({ assert }) => {
    const source = await readFile(app.publicPath('sw.js'), 'utf8')
    const cachedKeys: string[] = []
    const listeners = new Map<string, (event: unknown) => void>()

    const createBasicResponse = (body: string) => {
      const response = new Response(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Inertia': 'true' },
      })
      Object.defineProperty(response, 'type', { value: 'basic' })
      return response
    }

    let nextBody = JSON.stringify({
      component: 'home',
      props: {},
      flash: { success: 'Signed out' },
    })

    const sandbox: Record<string, unknown> = {
      URL,
      Response,
      caches: {
        open: async () => ({
          put: async (key: string) => {
            cachedKeys.push(key)
          },
          match: async () => undefined,
        }),
      },
      fetch: async () => createBasicResponse(nextBody),
      self: {
        location: { origin: 'https://fanzines.app' },
        addEventListener: (name: string, fn: (event: unknown) => void) => {
          listeners.set(name, fn)
        },
      },
    }
    vm.runInNewContext(source.replace('__SW_CACHE_VERSION__', 'test'), sandbox)

    const onFetch = listeners.get('fetch')!
    const runVisit = async () => {
      let responsePromise: Promise<Response> | null = null
      onFetch({
        request: {
          url: 'https://fanzines.app/en',
          method: 'GET',
          mode: 'cors',
          headers: new Headers({ 'X-Inertia': 'true' }),
        },
        respondWith: (promise: Promise<Response>) => {
          responsePromise = promise
        },
        waitUntil: () => {},
      })
      await responsePromise!
    }

    await runVisit()
    assert.deepEqual(cachedKeys, [])

    nextBody = JSON.stringify({ component: 'home', props: {}, flash: {} })
    await runVisit()
    assert.deepEqual(cachedKeys, ['https://fanzines.app/en'])
  })
})
