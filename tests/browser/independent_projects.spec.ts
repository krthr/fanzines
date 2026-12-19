import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { UserFactory } from '#database/factories/user_factory'
import { openSavedDraft } from '#tests/helpers/cloud_editor'
import { useFakeDisk } from '#tests/helpers/drive'
import {
  createMinimalFanzineArchiveBytes,
  inspectFanzineArchive,
} from '#tests/helpers/fanzine_inspect'
import { readAsGuest } from '#tests/helpers/publication'
import {
  createPhotoFanzine,
  createSolidPngBytes,
  setupPublishedZine,
} from '#tests/helpers/zine_fixtures'

test.group('Independent editor projects', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(async ({ context }) => {
    await context.browserContext.initiateSession({ domain: process.env.HOST })
    // Keep requests in the browser so Playwright can control connectivity.
    await context.browserContext.route('**/sw.js*', (request) => request.abort())
    return () => limiter.clear(['memory'])
  })

  test('opening a same-title file by {$self} leaves the cloud fanzine and reader intact')
    .with(['file picker', 'canvas drop', 'thumbnail drop', 'device launch'])
    .run(async ({ browserContext, visit, route, assert }, entry) => {
      const { author, zine, publication } = await setupPublishedZine({ coverText: 'For readers' })
      await browserContext.loginAs(author)
      const editor = route('localized.zines.edit', { locale: 'en', id: zine.id })
      const bytes = createMinimalFanzineArchiveBytes({ title: zine.title, coverText: 'From disk' })
      const file = {
        name: 'other.fanzine',
        mimeType: 'application/vnd.fanzines+zip',
        buffer: Buffer.from(bytes),
      }
      const launch = Promise.withResolvers<void>()
      if (entry === 'device launch') {
        // The installed app receives file handles from the browser's Launch Queue API.
        let delivered = false
        await browserContext.exposeFunction('waitForLaunch', async () => {
          await launch.promise
          if (delivered) return false
          delivered = true
          return true
        })
        await browserContext.addInitScript(`
          Object.defineProperty(globalThis, 'launchQueue', {
            value: {
              async setConsumer(consumer) {
                if (!await globalThis.waitForLaunch()) return
                consumer({ files: [{ getFile: async () => new File(
                  [new Uint8Array(${JSON.stringify(bytes)})], 'other.fanzine',
                  { type: 'application/vnd.fanzines+zip' }
                ) }] })
              }
            }
          })
        `)
      }

      const page = await visit(editor)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
      if (entry === 'file picker') {
        await page.getByTestId('editor-file-menu').click()
        const [picker] = await Promise.all([
          page.waitForEvent('filechooser'),
          page.getByRole('menuitem', { name: 'Open .fanzine…', exact: true }).click(),
        ])
        await picker.setFiles(file)
      } else if (entry === 'device launch') {
        launch.resolve()
      } else {
        const target = entry === 'canvas drop' ? 'active-page' : 'page-tile-p1'
        await page.getByTestId(target).drop({ files: file })
      }

      await page.getByRole('button', { name: 'Open in this tab', exact: true }).click()
      await page.assertPath(route('localized.editor', { locale: 'en' }))
      await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
      await page.getByTestId('editor-title-input').fill('Edited on this device')
      await page.keyboard.press('Escape')
      await page.assertDisabled(page.getByRole('button', { name: 'Undo', exact: true }))
      const [copy] = await Promise.all([
        page.waitForEvent('download'),
        page.keyboard.press('Control+s'),
      ])
      const opened = inspectFanzineArchive(await copy.path())
      assert.equal(opened.manifest.title, 'Edited on this device')
      assert.equal(opened.document.pages[0].elements[0].text, 'From disk')

      const library = await visit(route('localized.zines.index', { locale: 'en' }))
      await library.assertElementsCount(library.getByRole('article'), 1)
      const original = await visit(editor)
      await original.assertInputValue(original.getByTestId('editor-title-input'), zine.title)
      await original.getByTestId('editor-file-menu').click()
      const [saved] = await Promise.all([
        original.waitForEvent('download'),
        original.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click(),
      ])
      assert.equal(
        inspectFanzineArchive(await saved.path()).document.pages[0].elements[0].text,
        'For readers'
      )
      const reader = await readAsGuest(
        route('published_zines.show', { publicId: publication.publicId })
      )
      assert.include(reader.document.pages[0].elements[0], { text: 'For readers' })
    })

  test('starts a separate template with fresh print settings and a private copy only on Save', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    useFakeDisk()
    const { author, zine } = await setupPublishedZine({ guides: false })
    await browserContext.loginAs(author)
    const editor = route('localized.zines.edit', { locale: 'en', id: zine.id })
    const page = await visit(editor)
    await page.getByRole('button', { name: 'Templates', exact: true }).click()
    await page.getByRole('button', { name: 'Start with Photo zine', exact: true }).click()
    await page.getByRole('button', { name: 'Start new fanzine', exact: true }).click()
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.assertTitleContains('Online Zine Editor')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertChecked(page.getByRole('switch', { name: 'Cut and fold guides', exact: true }))
    const library = await visit(route('localized.zines.index', { locale: 'en' }))
    await library.assertElementsCount(library.getByRole('article'), 1)
    await page.getByRole('button', { name: 'Back to editing', exact: true }).click()
    await page.getByTestId('editor-title-input').fill('Photo book')
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    assert.notEqual(new URL(page.url()).pathname, editor)
    const original = await visit(editor)
    await original.assertInputValue(original.getByTestId('editor-title-input'), zine.title)
    await original.assertVisible(original.getByText('1 of 8 pages', { exact: true }))
  })

  test('a starter link after leaving a cloud fanzine previews a separate project', async (ctx) => {
    const { page, editorPath, title } = await openSavedDraft(ctx)
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.getByRole('link', { name: 'Photo zine', exact: false }).first().click()
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.assertDisabled(page.getByRole('button', { name: 'Undo', exact: true }))
    const library = await ctx.visit(ctx.route('localized.zines.index', { locale: 'en' }))
    await library.assertElementsCount(library.getByRole('article'), 1)
    await title.fill('From a starter link')
    await page.assertNotExists(page.getByTestId('cloud-save-status'))
    const original = await ctx.visit(editorPath)
    await original.assertInputValue(original.getByTestId('editor-title-input'), 'Saved draft')
  })

  test('opening a file from a blank cloud fanzine makes Share target a separate copy', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    useFakeDisk()
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    const blank = new URL(page.url()).pathname
    await page.getByTestId('fanzine-file-input').setInputFiles({
      name: 'archive.fanzine',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        createMinimalFanzineArchiveBytes({ title: 'For print', coverText: 'Hello' })
      ),
    })
    await page.getByRole('button', { name: 'Open in this tab', exact: true }).click()
    await page.getByTestId('editor-title-input').fill('A new project')
    await page.getByTestId('editor-share-btn').click()
    await page.assertVisible(page.getByRole('button', { name: 'Publish link', exact: true }))
    assert.notEqual(new URL(page.url()).pathname, blank)
    const original = await visit(blank)
    await original.assertInputValue(original.getByTestId('editor-title-input'), '')
    await original.assertVisible(original.getByText('0 of 8 pages', { exact: true }))
  })

  test('keeps unsent edits, history and the cloud destination after {$self}')
    .with(['canceling Open', 'an undecodable embedded image'])
    .run(async (ctx, reason) => {
      const { page, title, editorPath, status } = await openSavedDraft(ctx)
      await ctx.browserContext.setOffline(true)
      await title.fill('Unsent title')
      await page.getByTestId('page-tile-p1').click()
      await page.getByRole('button', { name: 'Text', exact: true }).click()
      const text = page.getByLabel('Edit the zine text', { exact: true })
      await text.fill('Unsent text')
      await text.press('Control+Enter')
      await page.assertVisible(page.getByText('2 of 8 pages', { exact: true }))
      const png = createSolidPngBytes(25, 150, 95)
      const cancel = reason === 'canceling Open'
      await page
        .getByTestId('fanzine-file-input')
        .setInputFiles(createPhotoFanzine(cancel ? png : png.subarray(0, 20)))
      if (cancel) {
        const dialog = page.getByRole('dialog', { name: 'Open Photos in this tab?', exact: true })
        const [backup] = await Promise.all([
          page.waitForEvent('download'),
          dialog.getByRole('button', { name: 'Download .fanzine backup', exact: true }).click(),
        ])
        const archive = inspectFanzineArchive(await backup.path())
        ctx.assert.equal(archive.manifest.title, 'Unsent title')
        ctx.assert.equal(archive.document.pages[1].elements[0].text, 'Unsent text')
        await dialog.getByRole('button', { name: 'Keep my zine', exact: true }).click()
      } else {
        await page.assertVisible(
          page.getByText('One or more embedded images in this file are missing or corrupted.', {
            exact: true,
          })
        )
        await page.assertNotExists(page.getByRole('dialog'))
      }
      await page.assertPath(editorPath)
      await page.assertInputValue(title, 'Unsent title')
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await page.assertNotDisabled(page.getByRole('button', { name: 'Redo', exact: true }))
      await ctx.browserContext.setOffline(false)
      await page.assertText(status, 'Saved')
      const original = await ctx.visit(editorPath)
      await original.assertInputValue(original.getByTestId('editor-title-input'), 'Unsent title')
    })

  test('opens a valid archive with an image over the cloud limit in the tab', async (ctx) => {
    const { page } = await openSavedDraft(ctx)
    const photo = Buffer.alloc(15 * 1024 * 1024 + 1)
    createSolidPngBytes(30, 42, 81).copy(photo)
    await page.getByTestId('fanzine-file-input').setInputFiles(createPhotoFanzine(photo))
    await page.getByRole('button', { name: 'Open in this tab', exact: true }).click()
    await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.keyboard.press('Control+s'),
    ])
    const archive = inspectFanzineArchive(await download.path())
    ctx.assert.equal(Object.values(archive.document.assets)[0].bytes, photo.length)
    ctx.assert.isTrue(archive.allHashesValid)
  })

  test('a late cloud update cannot attach to an opened file', async (ctx) => {
    const { page, editorPath, title, status } = await openSavedDraft(ctx)
    const release = Promise.withResolvers<void>()
    ctx.cleanup(() => release.resolve())
    await page.route(
      '**/zines/*',
      async (request) => {
        const response = await request.fetch()
        await release.promise
        await request.fulfill({ response })
      },
      { times: 1 }
    )
    await title.fill('Last saved title')
    await title.press('Control+s')
    await page.assertText(status, 'Saving…')
    await page.getByTestId('fanzine-file-input').setInputFiles({
      name: 'separate.fanzine',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        createMinimalFanzineArchiveBytes({ title: 'Separate', coverText: 'New pages' })
      ),
    })
    await page.getByRole('button', { name: 'Discard changes and open', exact: true }).click()
    await title.fill('Only on this device')
    const delayed = page.waitForResponse('**/zines/*')
    release.resolve()
    const response = await delayed
    await response.finished()
    await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
    await page.assertNotExists(status)
    await page.assertInputValue(title, 'Only on this device')
    const original = await ctx.visit(editorPath)
    await original.assertInputValue(original.getByTestId('editor-title-input'), 'Last saved title')
  })
})
