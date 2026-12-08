import { test } from '@japa/runner'

test.group('Fanzines PWA and offline support', () => {
  test('renders PWA manifest, theme-color, and Apple icon tags in the document head', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('home'))
    const html = await page.content()

    assert.include(html, 'rel="manifest" href="/manifest.webmanifest"')
    assert.include(html, 'rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"')
    assert.include(html, 'name="theme-color" content="#0b0a09"')
    assert.include(html, 'name="apple-mobile-web-app-capable" content="yes"')
  })

  test('serves a valid installable web app manifest and all icon and screenshot assets', async ({
    browserContext,
    assert,
  }) => {
    const response = await browserContext.request.get('/manifest.webmanifest')
    assert.equal(response.status(), 200)
    assert.include(response.headers()['content-type'] ?? '', 'application/manifest+json')

    const manifest = (await response.json()) as {
      name: string
      short_name: string
      start_url: string
      scope: string
      display: string
      theme_color: string
      background_color: string
      icons: Array<{
        src: string
        sizes: string
        type: string
        purpose?: string
      }>
      screenshots?: Array<{
        src: string
        sizes: string
        type: string
        form_factor?: string
      }>
    }
    assert.equal(manifest.name, 'Fanzines')
    assert.equal(manifest.short_name, 'Fanzines')
    assert.equal(manifest.scope, '/')
    assert.equal(manifest.display, 'standalone')
    assert.equal(manifest.theme_color, '#0b0a09')
    assert.equal(manifest.background_color, '#0b0a09')
    assert.isTrue(manifest.start_url.startsWith('/editor'))

    assert.isDefined(manifest.icons.find((icon) => icon.sizes === '192x192'))
    assert.isDefined(
      manifest.icons.find((icon) => icon.sizes === '512x512' && icon.purpose === 'any')
    )
    assert.isDefined(
      manifest.icons.find((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable')
    )

    const assetUrls = [
      ...manifest.icons.map((icon) => icon.src),
      ...(manifest.screenshots ?? []).map((shot) => shot.src),
      '/apple-touch-icon.png',
      '/favicon.svg',
    ]

    for (const url of assetUrls) {
      const assetResponse = await browserContext.request.get(url)
      assert.equal(assetResponse.status(), 200, `Expected ${url} to return 200`)
      const body = await assetResponse.body()
      assert.isAbove(body.length, 0, `Expected ${url} to be non-empty`)
    }
  })

  test('serves the service worker with no-cache headers and an offline fallback page', async ({
    browserContext,
    assert,
  }) => {
    const swResponse = await browserContext.request.get('/sw.js')
    assert.equal(swResponse.status(), 200)
    assert.include(swResponse.headers()['content-type'] ?? '', 'javascript')
    assert.include(swResponse.headers()['cache-control'] ?? '', 'no-cache')
    assert.equal(swResponse.headers()['service-worker-allowed'], '/')

    const offlineResponse = await browserContext.request.get('/offline.html')
    assert.equal(offlineResponse.status(), 200)
    assert.include(offlineResponse.headers()['content-type'] ?? '', 'text/html')
    assert.include(await offlineResponse.text(), 'Fanzines')
  })

  test('shows and dismisses the offline notice when connectivity changes', async ({
    visit,
    route,
    browserContext,
    cleanup,
  }) => {
    cleanup(async () => {
      await browserContext.setOffline(false)
    })

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.assertVisible(page.getByRole('heading', { name: 'Zine editor', exact: true }))

    await browserContext.setOffline(true)
    await page.assertVisible(page.getByText("You're offline", { exact: true }))

    await browserContext.setOffline(false)
    await page.assertNotVisible(page.getByText("You're offline", { exact: true }))
  })

  test('caches visited editor pages in the service worker and falls back offline for uncached routes', async ({
    visit,
    route,
    browserContext,
    cleanup,
  }) => {
    const page = await visit(route('editor'))

    cleanup(async () => {
      await browserContext.setOffline(false)
      await page.evaluate(async () => {
        const sw = (
          globalThis.navigator as unknown as {
            serviceWorker: {
              getRegistrations: () => Promise<Array<{ unregister: () => Promise<boolean> }>>
            }
          }
        ).serviceWorker
        const cacheStorage = (
          globalThis as unknown as {
            caches: {
              keys: () => Promise<string[]>
              delete: (key: string) => Promise<boolean>
            }
          }
        ).caches
        const registrations = await sw.getRegistrations()
        await Promise.all(registrations.map((reg) => reg.unregister()))
        const keys = await cacheStorage.keys()
        await Promise.all(keys.map((key) => cacheStorage.delete(key)))
      })
    })

    await page.evaluate(async () => {
      const sw = (
        globalThis.navigator as unknown as {
          serviceWorker: {
            register: (
              url: string,
              options: { scope: string; updateViaCache: string }
            ) => Promise<unknown>
            ready: Promise<unknown>
            controller: unknown
            addEventListener: (
              event: string,
              listener: () => void,
              options: { once: boolean }
            ) => void
          }
        }
      ).serviceWorker

      await sw.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      await sw.ready
      if (!sw.controller) {
        await new Promise<void>((resolve) => {
          sw.addEventListener('controllerchange', () => resolve(), {
            once: true,
          })
        })
      }
    })

    await page.reload()
    await page.assertVisible(page.getByRole('heading', { name: 'Editor de fanzines', exact: true }))

    await browserContext.setOffline(true)

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.assertVisible(page.getByRole('heading', { name: 'Editor de fanzines', exact: true }))

    const offlinePage = await visit(route('sessions.create'))
    await offlinePage.assertVisible(
      offlinePage.getByRole('heading', { name: 'Sin conexión', exact: true })
    )
    await offlinePage.assertVisible(
      offlinePage.getByRole('button', { name: 'Reintentar', exact: true })
    )
  })
})
