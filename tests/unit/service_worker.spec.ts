import { test } from '@japa/runner'
import { bootServiceWorker } from '#tests/helpers/service_worker'

test.group('Service worker', () => {
  test('caches public localized navigation pages and skips auth or system paths')
    .with([
      { path: '/', cacheable: true },
      { path: '/en/', cacheable: true },
      { path: '/editor', cacheable: true },
      { path: '/pt-br/terms', cacheable: true },
      { path: '/login', cacheable: false },
      { path: '/en/login', cacheable: false },
      { path: '/oauth/google/callback', cacheable: false },
      { path: '/health', cacheable: false },
      { path: '/es', cacheable: false },
    ])
    .run(async ({ assert }, { path, cacheable }) => {
      const sw = await bootServiceWorker()

      await sw.dispatchFetch(path)

      const cachedPages = sw.cachedKeysMatching('pages-')
      if (cacheable) {
        const expected =
          path.length > 1 && path.endsWith('/')
            ? `https://fanzines.app${path.slice(0, -1)}`
            : `https://fanzines.app${path}`
        assert.deepEqual(cachedPages, [expected])
      } else {
        assert.isEmpty(cachedPages)
      }
    })

  test('warms same-origin build assets and images into separate caches on WARM_ASSETS', async ({
    assert,
  }) => {
    const sw = await bootServiceWorker()

    await sw.dispatchMessage({
      type: 'WARM_ASSETS',
      urls: [
        '/assets/home-abc.js',
        '/images/house/cover-240.webp',
        '/images/house/cover-240.webp',
        'https://cdn.example.com/images/house/cover-240.webp',
        '/login',
      ],
    })

    assert.deepEqual(sw.cachedKeysMatching('assets-'), ['https://fanzines.app/assets/home-abc.js'])
    assert.deepEqual(sw.cachedKeysMatching('static-'), [
      'https://fanzines.app/images/house/cover-240.webp',
    ])
    assert.deepEqual(sw.fetchedUrls, [
      'https://fanzines.app/assets/home-abc.js',
      'https://fanzines.app/images/house/cover-240.webp',
    ])
  })
})
