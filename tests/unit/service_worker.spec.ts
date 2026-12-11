import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'

test.group('Service worker route allowlist', () => {
  test('matches public localized pages and excludes auth or system paths')
    .with([
      { path: '/', cacheable: true },
      { path: '/en', cacheable: true },
      { path: '/en/', cacheable: true },
      { path: '/fr', cacheable: true },
      { path: '/pt-br', cacheable: true },
      { path: '/editor', cacheable: true },
      { path: '/en/editor', cacheable: true },
      { path: '/templates', cacheable: true },
      { path: '/en/templates', cacheable: true },
      { path: '/guide', cacheable: true },
      { path: '/en/guide', cacheable: true },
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

  test('warms same-origin build assets into ASSETS_CACHE and images into STATIC_CACHE', async ({
    assert,
  }) => {
    const source = await readFile(app.publicPath('sw.js'), 'utf8')
    const stores = new Map<string, Map<string, unknown>>()
    const fetchedUrls: string[] = []

    const sandbox: Record<string, unknown> = {
      URL,
      Response,
      caches: {
        open: async (name: string) => {
          let store = stores.get(name)
          if (!store) {
            store = new Map<string, unknown>()
            stores.set(name, store)
          }
          return {
            match: async (key: string) => store.get(key),
            put: async (key: string, value: unknown) => {
              store.set(key, value)
            },
            keys: async () => Array.from(store.keys()),
            delete: async (key: string) => store.delete(key),
          }
        },
      },
      fetch: async (url: string) => {
        fetchedUrls.push(url)
        return {
          ok: true,
          status: 200,
          type: 'basic',
          clone() {
            return this
          },
        }
      },
      self: {
        location: { origin: 'https://fanzines.app' },
        addEventListener: () => {},
      },
    }

    const script = `${source}\n;globalThis.__testExports = { ASSETS_CACHE, STATIC_CACHE, warmAssets }`
    vm.runInNewContext(script, sandbox)

    const { ASSETS_CACHE, STATIC_CACHE, warmAssets } = sandbox.__testExports as {
      ASSETS_CACHE: string
      STATIC_CACHE: string
      warmAssets: (urls: string[]) => Promise<void>
    }

    await warmAssets([
      '/assets/home-abc.js',
      '/images/house/cover-240.webp',
      '/images/house/cover-240.webp',
      'https://cdn.example.com/images/house/cover-240.webp',
      '/login',
    ])

    assert.deepEqual(Array.from(stores.get(ASSETS_CACHE)?.keys() ?? []), [
      'https://fanzines.app/assets/home-abc.js',
    ])
    assert.deepEqual(Array.from(stores.get(STATIC_CACHE)?.keys() ?? []), [
      'https://fanzines.app/images/house/cover-240.webp',
    ])
    assert.deepEqual(fetchedUrls, [
      'https://fanzines.app/assets/home-abc.js',
      'https://fanzines.app/images/house/cover-240.webp',
    ])
  })
})
