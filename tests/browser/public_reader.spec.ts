import { test } from '@japa/runner'
import type { Locator } from 'playwright'
import testUtils from '@adonisjs/core/services/test_utils'
import { grantProAnnual } from '#tests/helpers/entitlement_fixtures'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'

test.group('Public reader', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('turns one page at a time at {width}×{height}')
    .with([
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 568, height: 320 },
      { width: 844, height: 390 },
    ])
    .run(async ({ visit, route, assert }, size) => {
      const { publication } = await setupPublishedZine()
      const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
      await page.setViewportSize(size)
      const count = page.getByText('1 / 8', { exact: true })
      await page.assertVisible(count)
      const cover = page.getByTestId('reader-page-front-cover')
      // A visible element can still be clipped by an ancestor. Hit-test its content at both ends.
      const canReachCorners = (locator: Locator) =>
        locator.evaluate((element) => {
          const rect = element.getBoundingClientRect()
          const hit = (x: number, y: number) =>
            element.contains(element.ownerDocument.elementFromPoint(x, y))
          return hit(rect.left + 1, rect.top + 1) && hit(rect.right - 1, rect.bottom - 1)
        })

      await cover.hover({ trial: true })
      assert.isTrue(await canReachCorners(cover), 'The entire cover is reachable')
      assert.isTrue(await canReachCorners(count), 'The entire count is reachable')
      await page.getByRole('button', { name: 'Next page', exact: true }).click()
      await page.assertVisible(page.getByTestId('reader-page-p1'))
      await page.assertNotExists(page.getByTestId('reader-page-p2'))
      await page.assertVisible(page.getByRole('group', { name: 'Page 2 of 8', exact: true }))
      await page.assertVisible(page.getByText('2 / 8', { exact: true }))
      await page.getByRole('button', { name: 'Previous page', exact: true }).click()
      await page.assertVisible(page.getByTestId('reader-page-front-cover'))
    })

  test('preserves the selected page across desktop spreads and phone views', async ({
    visit,
    route,
  }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.assertVisible(page.getByText('1 / 8', { exact: true }))
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await page.assertVisible(page.getByTestId('reader-page-p2'))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.assertVisible(page.getByRole('button', { name: 'Next spread', exact: true }))
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.assertVisible(page.getByTestId('reader-page-p2'))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertVisible(page.getByText('3 / 8', { exact: true }))
    await page.assertVisible(page.getByTestId('reader-page-p2'))
    await page.assertNotExists(page.getByTestId('reader-page-p1'))
  })

  test('stops at the minimum and maximum zoom levels', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true })
    const zoomOut = page.getByRole('button', { name: 'Zoom out', exact: true })
    const reset = page.getByRole('button', { name: 'Reset zoom', exact: true })
    await page.assertDisabled(zoomOut)
    await page.assertDisabled(reset)
    await zoomIn.click({ clickCount: 4 })
    await page.assertTextContains(reset, '300%')
    await page.assertDisabled(zoomIn)
    await zoomOut.click()
    await page.assertTextContains(reset, '250%')
  })

  test('resets zoom with the keyboard', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    const reset = page.getByRole('button', { name: 'Reset zoom', exact: true })
    await page.getByRole('button', { name: 'Zoom in', exact: true }).press('Enter')
    await page.assertTextContains(reset, '150%')
    await reset.press('Enter')
    await page.assertTextContains(reset, '100%')
  })

  test('double tap toggles between fitted and enlarged views', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    const reset = page.getByRole('button', { name: 'Reset zoom', exact: true })
    await page.assertVisible(reset)
    const cover = page.getByTestId('reader-page-front-cover')
    await cover.dblclick()
    await page.assertTextContains(reset, '200%')
    await cover.dblclick()
    await page.assertTextContains(reset, '100%')
  })

  test('turning a zoomed page restores the fit', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
    await page.getByRole('button', { name: 'Next page', exact: true }).click()
    await page.assertTextContains(
      page.getByRole('button', { name: 'Reset zoom', exact: true }),
      '100%'
    )
  })

  test('pans by {input} without changing the zoomed page')
    .with([{ input: 'drag' }, { input: 'keyboard' }])
    .run(async ({ visit, route, assert }, { input }) => {
      const { publication } = await setupPublishedZine()
      const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
      await page.setViewportSize({ width: 390, height: 844 })
      const cover = page.getByTestId('reader-page-front-cover')
      await page.getByRole('button', { name: 'Zoom in', exact: true }).click()

      // Verify that the clipped right edge becomes reachable, independent of the actual pan distance.
      const canReachEdge = () =>
        cover.evaluate((element) => {
          const rect = element.getBoundingClientRect()
          return element.contains(
            element.ownerDocument.elementFromPoint(rect.right - 1, rect.top + rect.height / 2)
          )
        })
      assert.isFalse(await canReachEdge())
      if (input === 'keyboard') {
        const stage = page.getByRole('group', { name: 'Page 1 of 8', exact: true })
        await stage.press('ArrowRight')
        await stage.press('ArrowRight')
      } else {
        await cover.dragTo(cover, {
          sourcePosition: { x: 265, y: 200 },
          targetPosition: { x: 140, y: 200 },
        })
      }
      await page.assertVisible(page.getByText('1 / 8', { exact: true }))
      assert.isTrue(await canReachEdge())
    })

  test('swipes turn pages after resetting gesture zoom', async ({
    visit,
    route,
    browser,
    browserContext,
  }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    const reset = page.getByRole('button', { name: 'Reset zoom', exact: true })
    await page.assertVisible(reset)
    const cover = page.getByTestId('reader-page-front-cover')
    // Playwright exposes multi-touch input through Chromium's DevTools protocol only.
    if (browser.browserType().name() === 'chromium') {
      const session = await browserContext.newCDPSession(page)
      await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          { x: 145, y: 350, id: 0 },
          { x: 245, y: 350, id: 1 },
        ],
      })
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          { x: 95, y: 350, id: 0 },
          { x: 295, y: 350, id: 1 },
        ],
      })
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await session.detach()
    } else {
      await cover.dblclick()
    }
    await page.assertTextContains(reset, '200%')
    await page.assertVisible(page.getByText('1 / 8', { exact: true }))
    await reset.click()
    await cover.dragTo(cover, {
      sourcePosition: { x: 265, y: 200 },
      targetPosition: { x: 140, y: 200 },
    })
    await page.assertVisible(page.getByTestId('reader-page-p1'))
  })

  test('can hide controls, keep reading and restore the actions', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 320, height: 568 })
    const menu = page.getByRole('button', { name: 'Print & more', exact: true })
    await page.getByRole('button', { name: 'Hide controls', exact: true }).click()
    await page.assertNotVisible(menu)
    await page.keyboard.press('ArrowRight')
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.getByRole('button', { name: 'Show controls', exact: true }).click()
    await page.assertVisible(menu)
  })

  test('only repeats reader details while the header is clipped', async ({ visit, route }) => {
    const title = 'A field guide to the neighbourhood garden'
    const { publication } = await setupPublishedZine({ title })
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 700, height: 844 })
    const menu = page.getByRole('button', { name: 'Print & more', exact: true })
    const actions = page.getByRole('group', { name: 'Print & more', exact: true })
    const fullTitle = actions.getByText(title, { exact: true })
    const byline = actions.getByText('by Ada Ink', { exact: true })
    const heading = page.getByRole('heading', { name: title, exact: true })
    const headerByline = page.getByText('by Ada Ink', { exact: true })
    await page.assertVisible(heading)
    await page.assertVisible(headerByline)
    await menu.press('Enter')
    await page.assertVisible(actions)
    await page.assertNotExists(fullTitle)
    await page.assertNotExists(byline)

    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertVisible(fullTitle)
    await page.assertVisible(byline)
    await page.setViewportSize({ width: 960, height: 520 })
    await page.assertVisible(actions)
    await page.assertNotExists(fullTitle)
    await page.assertNotExists(byline)
    await page.assertVisible(heading)
    await page.assertVisible(headerByline)

    await page.setViewportSize({ width: 961, height: 520 })
    await page.assertNotExists(menu)
    await page.assertVisible(page.getByRole('button', { name: 'Print PDF', exact: true }))
    await page.assertVisible(page.getByText(title, { exact: true }))
  })

  test('removes the duplicate title when the display font finishes loading', async ({
    browserContext,
    visit,
    route,
  }) => {
    // The display font has narrower ones than the system fallback.
    const title = '1'.repeat(40)
    const { publication } = await setupPublishedZine({ title })
    const font = Promise.withResolvers<void>()
    await browserContext.route('**/*bricolage*woff2*', async (request) => {
      await font.promise
      await request.continue()
    })
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }), {
      waitUntil: 'domcontentloaded',
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Print & more', exact: true }).press('Enter')
    const actions = page.getByRole('group', { name: 'Print & more', exact: true })
    const fullTitle = actions.getByText(title, { exact: true })
    await page.assertVisible(fullTitle)
    font.resolve()
    await page.assertNotExists(fullTitle)
    await page.assertVisible(actions)
    await page.assertVisible(page.getByRole('heading', { name: title, exact: true }))
  })

  test('a tap recovers a clipped translated byline even when the title fits', async ({
    browser,
    route,
  }) => {
    const { publication } = await setupPublishedZine({ title: 'Jardin', locale: 'fr' })
    const authorName = 'É'.repeat(120)
    await publication.merge({ authorName }).save()
    await using context = await browser.newContext({
      baseURL: `http://${process.env.HOST}:${process.env.PORT}`,
      hasTouch: true,
      viewport: { width: 320, height: 568 },
    })
    const page = await context.visit(
      route('published_zines.show', { publicId: publication.publicId })
    )
    await page.getByRole('button', { name: 'Imprimer et plus', exact: true }).tap()
    const actions = page.getByRole('group', { name: 'Imprimer et plus', exact: true })
    await page.assertVisible(actions.getByText('Jardin', { exact: true }))
    await page.assertVisible(actions.getByText(`par ${authorName}`, { exact: true }))
  })

  test('recovers a clipped title without an author', async ({ visit, route }) => {
    const title = 'A field guide to the neighbourhood garden'
    const { publication } = await setupPublishedZine({ title })
    await publication.merge({ authorName: null }).save()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.getByRole('button', { name: 'Print & more', exact: true }).press('Enter')
    const actions = page.getByRole('group', { name: 'Print & more', exact: true })
    await page.assertVisible(actions.getByText(title, { exact: true }))
    await page.assertNotExists(actions.getByText(/^by /, { exact: false }))
  })

  test('can reach the end of an unbroken title in the phone overflow', async ({
    visit,
    route,
    assert,
  }) => {
    const title = 'W'.repeat(200)
    const { publication } = await setupPublishedZine({ title })
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertVisible(page.getByRole('heading', { name: title, exact: true }))
    await page.getByRole('button', { name: 'Print & more', exact: true }).click()
    const actions = page.getByRole('group', { name: 'Print & more', exact: true })
    const fullTitle = actions.getByText(title, { exact: true })
    await fullTitle.click()
    await page.assertVisible(actions.getByText('by Ada Ink', { exact: true }))
    // A clipped title still matches its full text. Hit-test the final character.
    const canReachEnd = await fullTitle.evaluate((element) => {
      const text = element.firstChild!
      const last = element.ownerDocument.createRange()
      last.selectNodeContents(text)
      last.setStart(text, last.endOffset - 1)
      const { x, y, width, height } = last.getBoundingClientRect()
      return element.contains(element.ownerDocument.elementFromPoint(x + width / 2, y + height / 2))
    })
    assert.isTrue(canReachEnd)
  })

  test('navigates the scrollable landscape overflow with the keyboard', async ({
    browser,
    visit,
    route,
    assert,
  }) => {
    const { publication } = await setupPublishedZine({
      title: 'An illustrated field guide to all the plants growing through the pavement',
      allowDownloadFanzine: true,
    })
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 568, height: 320 })
    await page.getByRole('button', { name: 'Print & more', exact: true }).press('Enter')
    const actions = page.getByRole('group', { name: 'Print & more', exact: true })
    await page.keyboard.press('Tab')
    assert.isTrue(await actions.evaluate((element) => element.matches(':focus')))
    // macOS WebKit uses Option+Tab to include buttons in sequential navigation.
    const macWebKit = process.platform === 'darwin' && browser.browserType().name() === 'webkit'
    await page.keyboard.press(macWebKit ? 'Alt+Tab' : 'Tab')
    const fold = actions.getByRole('button', { name: 'How to fold', exact: true })
    assert.isTrue(await fold.evaluate((element) => element.matches(':focus')))
    await page.keyboard.press('Escape')
    await page.assertNotVisible(actions)
  })

  test('keeps gesture help available on demand while reading', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    const hint = page.getByText('Swipe to turn pages · Pinch or double-tap to zoom', {
      exact: true,
    })
    const menu = page.getByRole('button', { name: 'Print & more', exact: true })
    await page.assertVisible(menu)
    await page.assertNotVisible(hint)
    await menu.click()
    await page.assertVisible(hint)
    await menu.click()
    await page.getByRole('button', { name: 'Next page', exact: true }).click()
    await page.assertNotVisible(hint)
  })

  test('shows one attribution link on a free phone reader', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertVisible(page.getByRole('button', { name: 'Print & more', exact: true }))
    await page.assertNotExists(page.getByRole('link', { name: 'fanzines.app', exact: true }))
    await page.assertVisible(
      page.getByRole('link', { name: 'Made with fanzines.app', exact: true })
    )
  })

  test('keeps the Pro phone reader unbranded', async ({ visit, route }) => {
    const { author, publication } = await setupPublishedZine()
    await grantProAnnual(author)
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.assertVisible(page.getByRole('button', { name: 'Print & more', exact: true }))
    await page.assertNotExists(page.getByRole('link', { name: 'fanzines.app', exact: false }))
  })

  test('can report a publication from the phone footer', async ({ visit, route, assert }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertVisible(page.getByRole('button', { name: 'Print & more', exact: true }))
    const report = page.getByRole('link', { name: 'Report', exact: true })
    await page.assertVisible(report)
    assert.include((await report.getAttribute('href')) ?? '', publication.publicId)
  })

  test('opens print options from the phone action menu at {width}×{height}')
    .with([
      { width: 320, height: 568 },
      { width: 568, height: 320 },
    ])
    .run(async ({ visit, route }, size) => {
      const { publication } = await setupPublishedZine({
        title: 'The longest walk home through the neighbourhood after the rain',
        allowDownloadFanzine: true,
      })
      const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
      await page.setViewportSize(size)
      await page.getByRole('button', { name: 'Print & more', exact: true }).click()
      await page.getByRole('button', { name: 'Print PDF', exact: true }).click()
      await page.assertVisible(page.getByRole('dialog', { name: 'Print options', exact: true }))
    })

  test('dismisses the overflow after choosing an action', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Print & more', exact: true }).click()
    const actions = page.getByRole('group', { name: 'Print & more', exact: true })
    await actions.getByRole('button', { name: 'Print PDF', exact: true }).click()
    await page.assertNotVisible(actions)
  })

  test('shows permitted phone actions in {locale}')
    .with([
      {
        locale: 'en',
        menu: 'Print & more',
        fold: 'How to fold',
        download: 'Download .fanzine',
        remix: 'Remix',
        edit: 'Edit',
        allow: true,
        owner: false,
      },
      {
        locale: 'es',
        menu: 'Imprimir y más',
        fold: 'Cómo doblar',
        download: 'Descargar .fanzine',
        remix: 'Remezclar',
        edit: 'Editar',
        allow: false,
        owner: true,
      },
      {
        locale: 'fr',
        menu: 'Imprimer et plus',
        fold: 'Comment plier',
        download: 'Télécharger .fanzine',
        remix: 'Remixer',
        edit: 'Modifier',
        allow: false,
        owner: false,
      },
      {
        locale: 'pt-br',
        menu: 'Imprimir e mais',
        fold: 'Como dobrar',
        download: 'Baixar .fanzine',
        remix: 'Remixar',
        edit: 'Editar',
        allow: true,
        owner: true,
      },
    ])
    .run(
      async (
        { visit, route, browserContext },
        { locale, menu, fold, download, remix, edit, allow, owner }
      ) => {
        const { author, publication } = await setupPublishedZine({
          locale,
          allowDownloadFanzine: allow,
        })
        if (owner) {
          // WebKit rejects the default test cookie domain because it includes the server port.
          await browserContext.initiateSession({ domain: process.env.HOST })
          await browserContext.loginAs(author)
        }
        const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
        await page.setViewportSize({ width: 320, height: 568 })
        await page.getByRole('button', { name: menu, exact: true }).click()
        await page.assertVisible(page.getByRole('button', { name: fold, exact: true }))
        const editLink = page.getByRole('link', { name: edit, exact: true })
        if (owner) await page.assertVisible(editLink)
        else await page.assertNotExists(editLink)
        if (!allow) {
          await page.assertNotExists(page.getByTestId('reader-download-fanzine-btn'))
          await page.assertNotExists(page.getByTestId('reader-remix-btn'))
          return
        }
        await page.assertVisible(page.getByRole('button', { name: download, exact: true }))
        await page.assertVisible(page.getByRole('button', { name: remix, exact: true }))
      }
    )
})
