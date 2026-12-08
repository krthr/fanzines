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

  test('serves the versioned service worker with no-cache headers and an offline fallback page', async ({
    browserContext,
    assert,
  }) => {
    const swResponse = await browserContext.request.get('/sw.js')
    const swBody = await swResponse.text()
    assert.equal(swResponse.status(), 200)
    assert.include(swResponse.headers()['content-type'] ?? '', 'javascript')
    assert.include(swResponse.headers()['cache-control'] ?? '', 'no-cache')
    assert.equal(swResponse.headers()['service-worker-allowed'], '/')
    assert.notInclude(swBody, '__SW_CACHE_VERSION__')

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

  test('shows the iOS Safari install guide modal when clicking Install app on iOS Safari', async ({
    browser,
    route,
    cleanup,
    assert,
  }) => {
    const iosContext = await browser.newContext({
      baseURL: `http://${process.env.HOST}:${process.env.PORT}`,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    })
    cleanup(() => iosContext.close())

    const warnings: string[] = []
    iosContext.on('page', (newPage) => {
      newPage.on('console', (msg) => {
        const text = msg.text()
        if (text.includes('Hydration') || text.includes('[Vue warn]') || msg.type() === 'error') {
          warnings.push(`(${msg.type()}) ${text}`)
        }
      })
      newPage.on('pageerror', (err) => {
        warnings.push(`(pageerror) ${err.message}`)
      })
    })

    const page = await iosContext.visit(route('localized.home', { locale: 'en' }))
    await page.waitForLoadState('networkidle')

    const installButton = page.getByRole('button', { name: 'Install app', exact: true })
    await page.assertVisible(installButton)
    await installButton.click()

    const dialog = page.getByRole('dialog', {
      name: 'Add Fanzines to your Home Screen',
      exact: true,
    })
    await page.assertVisible(dialog)
    await page.assertVisible(
      dialog.getByText('Tap the Share button in the Safari toolbar.', { exact: true })
    )

    await dialog.getByRole('button', { name: 'Got it', exact: true }).click()
    await page.assertNotVisible(dialog)
    assert.deepEqual(warnings, [])
  })

  test('shows the macOS Safari Dock install guide modal from the editor topbar', async ({
    browser,
    route,
    cleanup,
  }) => {
    const macContext = await browser.newContext({
      baseURL: `http://${process.env.HOST}:${process.env.PORT}`,
      viewport: { width: 1440, height: 900 },
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    })
    cleanup(() => macContext.close())

    const page = await macContext.visit(route('editor'))

    const installButton = page.getByRole('button', { name: 'Instalar app', exact: true })
    await page.assertVisible(installButton)
    await installButton.click()

    const dialog = page.getByRole('dialog', {
      name: 'Instala Fanzines en el Dock',
      exact: true,
    })
    await page.assertVisible(dialog)
    await page.assertVisible(
      dialog.getByText('Elige "Agregar al Dock" y haz clic en Agregar.', { exact: true })
    )

    await dialog.getByRole('button', { name: 'Entendido', exact: true }).click()
    await page.assertNotVisible(dialog)
  })

  test('caches visited localized pages in the service worker and falls back offline for uncached routes', async ({
    visit,
    route,
    browserContext,
    cleanup,
    assert,
  }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))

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
    await page.assertVisible(page.getByRole('link', { name: 'Make my zine', exact: true }))

    await browserContext.setOffline(true)

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.assertVisible(page.getByRole('link', { name: 'Make my zine', exact: true }))

    const offlinePage = await visit(route('localized.sessions.create', { locale: 'en' }))
    await offlinePage.assertVisible(
      offlinePage.getByRole('heading', { name: "You're offline", exact: true })
    )
    await offlinePage.assertVisible(
      offlinePage.getByRole('button', { name: 'Try again', exact: true })
    )

    const cachedFoldGuideStatuses = await page.evaluate(async () => {
      const results = await Promise.all([
        fetch('/images/fold-guide.webp'),
        fetch('/images/fold-guide-en.webp'),
      ])
      return results.map((res) => res.status)
    })
    assert.deepEqual(cachedFoldGuideStatuses, [200, 200])
  })
})
