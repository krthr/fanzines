import { loseNextCreationResponse, openSavedDraft } from '#tests/helpers/cloud_editor'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'
import { addPhoto } from '#tests/helpers/mobile_design_toolbar'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { UserFactory } from '#database/factories/user_factory'
import { useFakeDisk } from '#tests/helpers/drive'

test.group('First edit', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(async ({ context }) => {
    await context.browserContext.initiateSession({ domain: process.env.HOST })
    await context.browserContext.route('**/sw.js*', (request) => request.abort())
    return () => limiter.clear(['memory'])
  })

  test('Home starts one private fanzine with the edits made during creation', async ({
    browserContext,
    visit,
    route,
  }) => {
    useFakeDisk()
    await browserContext.loginAs(await UserFactory.create())
    const library = route('localized.zines.index', { locale: 'en' })
    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('link', { name: 'Make my zine', exact: true }).first().click()
    await page.assertVisible(page.getByText('Save to cloud on first edit', { exact: true }))
    const before = await visit(library)
    await before.assertVisible(before.getByTestId('zines-empty'))
    const title = page.getByTestId('editor-title-input')
    const status = page.getByTestId('cloud-save-status')
    const release = Promise.withResolvers<void>()
    await page.route(
      '**/zines',
      async (request) => {
        await release.promise
        await request.continue()
      },
      { times: 1 }
    )
    try {
      await Promise.all([page.waitForRequest('**/zines'), title.fill('First title')])
      await page.assertPath(route('localized.editor', { locale: 'en' }))
      await title.fill('Last title')
      await page.getByRole('button', { name: 'Shape', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
      await page.assertText(status, 'Saving…')
    } finally {
      release.resolve()
    }
    await page.assertText(status, 'Saved')
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await before.reload()
    await before.assertElementsCount(before.getByRole('article'), 1)
    await before.assertVisible(before.getByText('Private draft', { exact: true }))
    await before.getByRole('heading', { name: 'Last title', exact: true }).getByRole('link').click()
    await before.assertInputValue(before.getByTestId('editor-title-input'), 'Last title')
    await before.assertVisible(before.getByText('1 of 8 pages', { exact: true }))
    await before.assertUrl(page.url())
  })

  test('file-only work from My fanzines stays off the network on a phone after reconnect', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const library = route('localized.zines.index', { locale: 'en' })
    const page = await visit(library)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.clock.install()
    const writes: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && /\/(zines|zine-assets)$/.test(request.url()))
        writes.push(request.url())
    })
    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await page.assertVisible(page.getByText('Save to cloud on first edit', { exact: true }))
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const menu = page.getByRole('menu', { name: 'Save', exact: true })
    await page.assertVisible(menu.getByText('Download .fanzine', { exact: true }))
    await page.assertVisible(menu.getByText('Save to cloud', { exact: true }))
    await menu.getByRole('menuitem', { name: 'Work in a file only', exact: true }).click()
    await browserContext.setOffline(true)
    await addPhoto(page)
    await page.assertVisible(page.getByRole('button', { name: 'Delete', exact: true }))
    await browserContext.setOffline(false)
    await page.clock.fastForward('01:00')
    await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
    const reopened = await visit(library)
    await reopened.assertVisible(reopened.getByTestId('zines-empty'))
    assert.isEmpty(writes)
  })

  test('a {source} stays a preview until the first print change')
    .with([{ source: 'template' }, { source: 'Remix' }])
    .run(async ({ browserContext, visit, route, assert }, { source }) => {
      useFakeDisk()
      const { publication } = await setupPublishedZine({ allowDownloadFanzine: true })
      await browserContext.loginAs(await UserFactory.create())
      const page = await visit(
        source === 'Remix'
          ? route('published_zines.show', { publicId: publication.publicId })
          : route('localized.home', { locale: 'en' })
      )
      await page.clock.install()
      const writes: string[] = []
      page.on('request', (request) => {
        if (request.method() === 'POST' && /\/(zines|zine-assets)$/.test(request.url()))
          writes.push(request.url())
      })
      if (source === 'Remix') await page.getByTestId('reader-remix-btn').click()
      else await page.getByRole('link', { name: 'Photo zine', exact: false }).click()
      await page.assertVisible(page.getByText('Save to cloud on first edit', { exact: true }))
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      const guides = page.getByRole('switch', { name: 'Cut and fold guides', exact: true })
      await page.assertChecked(guides)
      await page.clock.fastForward('01:00')
      await page.assertVisible(page.getByText('Save to cloud on first edit', { exact: true }))
      assert.isEmpty(writes)
      await guides.click()
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
      await page.reload()
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      await page.assertNotChecked(guides)
    })

  test('an online start keeps its cloud destination when the first edit happens offline', async ({
    browserContext,
    visit,
    route,
  }) => {
    useFakeDisk()
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await page.assertVisible(page.getByText('Save to cloud on first edit', { exact: true }))
    await browserContext.setOffline(true)
    const title = page.getByTestId('editor-title-input')
    await title.fill('Offline first edit')
    await page.assertVisible(page.getByText('Only in this tab', { exact: true }))
    await browserContext.setOffline(false)
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.reload()
    await page.assertInputValue(title, 'Offline first edit')
  })

  test('New after file-only work defaults to cloud again', async ({
    browserContext,
    visit,
    route,
  }) => {
    useFakeDisk()
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByTestId('editor-title-input')
    await title.press('Meta+s')
    const menu = page.getByRole('menu', { name: 'Save', exact: true })
    await menu.getByRole('menuitem', { name: 'Work in a file only', exact: true }).click()
    await title.fill('File only')
    await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
    await page.getByRole('button', { name: 'Discard and start over', exact: true }).click()
    await page.assertVisible(page.getByText('Save to cloud on first edit', { exact: true }))
    await title.fill('New cloud project')
    const status = page.getByTestId('cloud-save-status')
    await page.assertText(status, 'Saved')
    await page.reload()
    await page.assertInputValue(title, 'New cloud project')
  })

  test('the save shortcut sends cloud edits without waiting for autosave', async (ctx) => {
    const { page, title, status } = await openSavedDraft(ctx)
    const start = new Date('2026-01-01T10:00:00Z')
    await page.clock.install({ time: start })
    await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'))
    await title.fill('Second edit')
    await page.assertText(status, 'Only in this tab')
    await title.press('Meta+s')
    await page.assertNotExists(page.getByRole('menu', { name: 'Save', exact: true }))
    await page.assertText(status, 'Saved')
    await page.clock.resume()
    await page.reload()
    await page.assertInputValue(title, 'Second edit')
  })

  test('a phone can retry a lost first autosave without duplicating the private copy', async (ctx) => {
    useFakeDisk()
    await ctx.browserContext.loginAs(await UserFactory.create())
    const library = ctx.route('localized.zines.index', { locale: 'en' })
    const page = await ctx.visit(library)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await loseNextCreationResponse(page)
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
    const text = page.getByLabel('Edit the zine text', { exact: true })
    await text.fill('First edition')
    await text.press('Control+Enter')
    const status = page.getByTestId('cloud-save-status')
    await page.assertText(status, 'Save failed')
    await page.assertPath(ctx.route('localized.editor', { locale: 'en' }))
    await page.keyboard.press('Control+s')
    await page.assertVisible(page.getByRole('menuitem', { name: 'Download .fanzine', exact: true }))
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
    await page.assertText(status, 'Saved')
    const list = await ctx.visit(library)
    await list.assertElementsCount(list.getByRole('article'), 1)
    await list.assertVisible(list.getByText('Private draft', { exact: true }))
    await list.getByRole('article').getByRole('heading').getByRole('link').click()
    await list.assertUrl(page.url())
    await list.assertVisible(list.getByText('1 of 8 pages', { exact: true }))
  })
})
