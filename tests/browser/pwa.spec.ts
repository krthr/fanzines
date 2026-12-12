import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { UserFactory } from '#database/factories/user_factory'
import { createMinimalFanzineArchiveBytes } from '#tests/helpers/fanzine_inspect'
import { waitForAppServiceWorker } from '#tests/helpers/pwa'

test.group('Fanzines PWA and offline support', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('renders PWA manifest, theme-color, and Apple icon tags in the document head', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('home'))
    const html = await page.content()

    assert.include(html, 'rel="manifest" href="/manifest.webmanifest"')
    assert.include(html, 'rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"')
    assert.include(html, 'name="theme-color" content="#1d3f36"')
    assert.include(html, 'name="apple-mobile-web-app-capable" content="yes"')
  })

  test('serves PWA asset {path}')
    .with([
      { path: '/manifest.webmanifest', contentType: 'application/manifest+json' },
      { path: '/offline.html', contentType: 'text/html' },
      { path: '/favicon.svg', contentType: 'image/svg+xml' },
      { path: '/apple-touch-icon.png', contentType: 'image/png' },
      { path: '/icons/icon-192.png', contentType: 'image/png' },
      { path: '/icons/icon-512.png', contentType: 'image/png' },
      { path: '/icons/icon-maskable-512.png', contentType: 'image/png' },
      { path: '/images/editor-shot-1200.webp', contentType: 'image/webp' },
      { path: '/images/fold-guide.webp', contentType: 'image/webp' },
      { path: '/images/fold-guide-en.webp', contentType: 'image/webp' },
    ])
    .run(async ({ browserContext, assert }, { path, contentType }) => {
      const response = await browserContext.request.get(path)

      assert.equal(response.status(), 200)
      assert.include(response.headers()['content-type'] ?? '', contentType)
      const body = await response.body()
      assert.isAbove(body.length, 0)
    })

  test('serves the service worker with no-cache headers and root scope', async ({
    browserContext,
    assert,
  }) => {
    const response = await browserContext.request.get('/sw.js')

    assert.equal(response.status(), 200)
    assert.include(response.headers()['content-type'] ?? '', 'javascript')
    assert.include(response.headers()['cache-control'] ?? '', 'no-cache')
    assert.equal(response.headers()['service-worker-allowed'], '/')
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

  test('reloads a visited localized page offline through the app-registered service worker', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))
    await waitForAppServiceWorker(page)

    await page.reload()
    await page.assertVisible(page.getByRole('link', { name: 'Make my zine', exact: true }))

    await browserContext.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.assertVisible(page.getByRole('link', { name: 'Make my zine', exact: true }))

    const coverCurrentSrc = await page
      .locator('.pliego-sheet .is-p1 img')
      .first()
      .evaluate((element) => (element as { currentSrc: string }).currentSrc)
    const coverStatus = await page.evaluate(async (assetUrl: string) => {
      const res = await fetch(assetUrl)
      return res.status
    }, coverCurrentSrc)
    assert.equal(coverStatus, 200)
  })

  test('serves the localized offline fallback for an uncached route when offline', async ({
    visit,
    route,
    browserContext,
  }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))
    await waitForAppServiceWorker(page)

    await browserContext.setOffline(true)

    const offlinePage = await visit(route('localized.sessions.create', { locale: 'en' }))
    await offlinePage.assertVisible(
      offlinePage.getByRole('heading', { name: "You're offline", exact: true })
    )
    await offlinePage.assertVisible(
      offlinePage.getByRole('button', { name: 'Try again', exact: true })
    )
  })

  test('serves precached fold-guide image {path} when offline')
    .with([{ path: '/images/fold-guide.webp' }, { path: '/images/fold-guide-en.webp' }])
    .run(async ({ visit, route, browserContext, assert }, { path }) => {
      const page = await visit(route('localized.home', { locale: 'en' }))
      await waitForAppServiceWorker(page)

      await browserContext.setOffline(true)

      const status = await page.evaluate(async (assetPath: string) => {
        const res = await fetch(assetPath)
        return res.status
      }, path)
      assert.equal(status, 200)
    })

  test('clears cached authenticated pages on logout so stale signed-in content does not appear offline', async ({
    visit,
    route,
    browserContext,
  }) => {
    const user = await UserFactory.create()
    await browserContext.loginAs(user)

    const page = await visit(route('localized.home', { locale: 'en' }))
    await waitForAppServiceWorker(page)

    await page.reload()
    await page.assertVisible(page.getByRole('button', { name: 'Account', exact: true }))

    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))

    await browserContext.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.assertNotVisible(page.getByRole('button', { name: 'Account', exact: true }))
    await page.assertVisible(page.getByRole('heading', { name: "You're offline", exact: true }))
  })

  test('does not replay the logout flash message on subsequent offline visits', async ({
    visit,
    route,
    browserContext,
  }) => {
    const user = await UserFactory.create()
    await browserContext.loginAs(user)

    const page = await visit(route('localized.home', { locale: 'en' }))
    await waitForAppServiceWorker(page)

    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByText('You have been logged out.', { exact: true }))

    await page.reload()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))
    await page.assertNotVisible(page.getByText('You have been logged out.', { exact: true }))

    await browserContext.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))
    await page.assertNotVisible(page.getByText('You have been logged out.', { exact: true }))
  })

  test('declares .fanzine file_handlers in the web app manifest and opens files delivered via launchQueue', async ({
    browser,
    browserContext,
    route,
    assert,
    cleanup,
  }) => {
    const manifestResponse = await browserContext.request.get('/manifest.webmanifest')
    assert.equal(manifestResponse.status(), 200)
    const manifest = (await manifestResponse.json()) as {
      file_handlers?: Array<{
        action: string
        accept: Record<string, string[]>
        icons?: Array<{ src: string; sizes: string; type: string }>
      }>
    }

    assert.isArray(manifest.file_handlers)
    assert.lengthOf(manifest.file_handlers!, 1)
    assert.equal(manifest.file_handlers![0].action, '/editor?source=pwa-file')
    assert.deepEqual(manifest.file_handlers![0].accept, {
      'application/vnd.fanzines+zip': ['.fanzine'],
    })
    assert.isArray(manifest.file_handlers![0].icons)
    assert.isAtLeast(manifest.file_handlers![0].icons!.length, 1)

    const archiveBytes = createMinimalFanzineArchiveBytes({
      title: 'OS Launch Zine',
      coverText: 'Opened from OS',
    })

    const pwaContext = await browser.newContext({
      baseURL: `http://${process.env.HOST}:${process.env.PORT}`,
      viewport: { width: 1440, height: 900 },
    })
    cleanup(() => pwaContext.close())

    await pwaContext.addInitScript(`
      Object.defineProperty(globalThis, 'launchQueue', {
        configurable: true,
        writable: true,
        value: {
          setConsumer(consumer) {
            consumer({
              files: [
                {
                  async getFile() {
                    return new File(
                      [new Uint8Array(${JSON.stringify(archiveBytes)})],
                      'launched.fanzine',
                      { type: 'application/vnd.fanzines+zip' }
                    )
                  },
                },
              ],
            })
          },
        },
      })
    `)

    const page = await pwaContext.visit(route('localized.editor', { locale: 'en' }))
    await page.assertVisible(page.getByText('Opened OS Launch Zine', { exact: true }))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })
})
