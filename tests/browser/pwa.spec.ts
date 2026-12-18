import { chromium } from 'playwright'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { createDraftZineForUser } from '#tests/helpers/zine_fixtures'
import { UserFactory } from '#database/factories/user_factory'
import { createMinimalFanzineArchiveBytes } from '#tests/helpers/fanzine_inspect'
import { waitForAppServiceWorker } from '#tests/helpers/pwa'

test.group('Fanzines PWA and offline support', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('keeps a page-cache restoration masked offline until the owner is verified', async (ctx) => {
    await ctx.browserContext.initiateSession({ domain: process.env.HOST })
    await ctx.browserContext.loginAs(await UserFactory.create())
    // The default headless shell disables bfcache. Use a disposable full Chromium
    // profile and block the service worker so only a live document can return offline.
    const session = await chromium.launchPersistentContext('', {
      baseURL: `http://${process.env.HOST}:${process.env.PORT}`,
      channel: 'chromium',
      args: ['--enable-features=BackForwardCache'],
      ignoreDefaultArgs: ['--disable-back-forward-cache'],
      serviceWorkers: 'block',
    })
    ctx.cleanup(() => session.close())
    await session.addCookies(await ctx.browserContext.cookies())
    const page = await session.newPage()
    // A live development server socket prevents browser page caching.
    await page.routeWebSocket(/.*/, () => {})
    // flow-allow testing.md: visit uses the default browser. Navigate in the bfcache-enabled profile.
    await page.goto(ctx.route('localized.editor', { locale: 'en' }))
    const title = page.getByTestId('editor-title-input')
    await title.fill('Private in memory')
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.getByText('Saved', { exact: true }).waitFor()
    // flow-allow testing.md: a full navigation in this tab is required to exercise bfcache.
    await page.goto('/offline.html')
    await session.setOffline(true)
    await page.goBack({ waitUntil: 'commit' })
    await page.getByText('Private tab locked', { exact: true }).waitFor()
    ctx.assert.isFalse(await title.isVisible())
    await session.setOffline(false)
    await title.waitFor()
    ctx.assert.equal(await title.inputValue(), 'Private in memory')
  })

  test('cannot reopen a visited cloud fanzine or library offline', async ({
    visit,
    route,
    browserContext,
  }) => {
    const owner = await UserFactory.create()
    const draft = await createDraftZineForUser(owner, 'Private cover')
    await browserContext.loginAs(owner)
    const library = route('localized.zines.index', { locale: 'en' })
    const editor = route('localized.zines.edit', { locale: 'en', id: draft.id })
    const page = await visit(library)
    await waitForAppServiceWorker(page)
    await page.reload()
    await page.assertVisible(page.getByRole('heading', { name: 'Private cover', exact: true }))
    const cloud = await visit(editor)
    await cloud.assertText(cloud.getByTestId('cloud-save-status'), 'Saved')
    await browserContext.setOffline(true)
    await cloud.reload({ waitUntil: 'domcontentloaded' })
    await cloud.assertVisible(cloud.getByRole('heading', { name: "You're offline", exact: true }))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.assertVisible(page.getByRole('heading', { name: "You're offline", exact: true }))
  })

  test('defers an app update while only the title is edited', async ({
    browserContext,
    visit,
    route,
  }) => {
    // The browser reports an installed update waiting for the current tab.
    await browserContext.addInitScript(() => {
      const registration = Object.assign(new EventTarget(), { waiting: new EventTarget() })
      Object.defineProperty(navigator, 'serviceWorker', {
        value: Object.assign(new EventTarget(), {
          controller: new EventTarget(),
          register: async () => registration,
        }),
      })
    })
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const reload = page.getByRole('button', { name: 'Reload', exact: true })
    await page.assertVisible(reload)
    await page.getByLabel('Fanzine title', { exact: true }).fill('Not yet downloaded')
    await page.assertNotVisible(reload)
  })

  test('applies a waiting app update to a {state} editor')
    .with([{ state: 'clean' }, { state: 'newly edited' }])
    .run(async ({ browserContext, visit, route, assert }, { state }) => {
      const activate = Promise.withResolvers<void>()
      const activated = Promise.withResolvers<void>()
      await browserContext.exposeFunction('allowActivation', () => activate.promise)
      await browserContext.exposeFunction('workerActivated', () => activated.resolve())
      // The browser can take time to switch controllers after SKIP_WAITING.
      await browserContext.addInitScript(`
        const container = new EventTarget()
        const waiting = {
          async postMessage() {
            await globalThis.allowActivation()
            container.dispatchEvent(new Event('controllerchange'))
            await globalThis.workerActivated()
          }
        }
        Object.defineProperty(navigator, 'serviceWorker', {
          value: Object.assign(container, {
            controller: new EventTarget(),
            register: async () => Object.assign(new EventTarget(), {waiting}),
          })
        })
      `)
      const page = await visit(route('localized.editor', { locale: 'en' }))
      const title = page.getByLabel('Fanzine title', { exact: true })
      await page.assertVisible(title)
      await page.getByRole('button', { name: 'Reload', exact: true }).click()
      if (state === 'clean') {
        const reload = page.waitForEvent('load', { timeout: 10000 })
        activate.resolve()
        await reload
        await page.assertVisible(title)
        return
      }
      const warnings: string[] = []
      page.on('dialog', (warning) => {
        warnings.push(warning.type())
        return warning.dismiss()
      })
      await title.fill('After the update request')
      activate.resolve()
      await activated.promise
      await page.assertInputValue(title, 'After the update request')
      assert.isEmpty(warnings)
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

  test('caches visited public routes and images offline without caching visited login pages', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const page = await visit(route('localized.privacy', { locale: 'en' }))
    await waitForAppServiceWorker(page)

    await page.reload()
    await page.assertVisible(page.getByRole('heading', { level: 1 }))

    await page.goto(route('localized.sessions.create', { locale: 'en' }))
    await page.assertVisible(
      page.getByRole('button', { name: 'Continue with Google', exact: true })
    )

    await page.goto(route('localized.editor', { locale: 'en' }))
    await page.assertVisible(page.getByRole('heading', { name: 'Zine editor', exact: true }))

    await browserContext.setOffline(true)

    const guideImageStatus = await page.evaluate(async () => {
      const response = await fetch('/images/fold-guide-en.webp')
      return response.status
    })
    assert.equal(guideImageStatus, 200)

    await page.goto(route('localized.editor', { locale: 'en' }), {
      waitUntil: 'domcontentloaded',
    })
    await page.assertVisible(page.getByRole('heading', { name: 'Zine editor', exact: true }))

    await page.goto(route('localized.privacy', { locale: 'en' }), {
      waitUntil: 'domcontentloaded',
    })
    await page.assertVisible(page.getByRole('heading', { level: 1 }))

    await page.goto(route('localized.sessions.create', { locale: 'en' }), {
      waitUntil: 'domcontentloaded',
    })
    await page.assertVisible(page.getByRole('heading', { name: "You're offline", exact: true }))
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
