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
})
