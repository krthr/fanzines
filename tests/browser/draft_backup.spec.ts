import { test } from '@japa/runner'
import { openPhotoBackup } from '#tests/helpers/draft_backup'
import { inspectFanzineArchive } from '#tests/helpers/fanzine_inspect'
import { addPhoto } from '#tests/helpers/mobile_design_toolbar'

test.group('New fanzine backup', () => {
  test('downloads the recovered title, text and photo from Home on a phone', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByLabel('Fanzine title', { exact: true }).fill('Morning edition')
    await page.setViewportSize({ width: 320, height: 568 })
    await addPhoto(page, '+ Photo')
    await page.assertVisible(page.getByRole('button', { name: 'Delete', exact: true }))
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
    const text = page.getByLabel('Edit the zine text', { exact: true })
    await text.fill('Sunrise at seven')
    await text.press('Control+Enter')
    await page.assertNotVisible(text)
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()

    const dialog = page.getByRole('dialog', { name: 'New fanzine', exact: true })
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: 'Download .fanzine backup', exact: true }).click(),
    ])
    assert.equal(download.suggestedFilename(), 'morning-edition.fanzine')
    const archive = inspectFanzineArchive(await download.path())
    assert.equal(archive.manifest.title, 'Morning edition')
    assert.isTrue(archive.allHashesValid)
    assert.lengthOf(archive.assetPaths, 1)
    assert.include(JSON.stringify(archive.document.pages[0]), 'Sunrise at seven')
    assert.include(JSON.stringify(archive.document.pages[0]), 'asset:')
  })

  test('keeps focus inside New fanzine after download and restores the menu on Escape', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1024, height: 768 })
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Unfinished')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    const menu = page.getByRole('button', { name: 'File', exact: true })
    await menu.press('Enter')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'New fanzine', exact: true })
    const focused = page.locator(':focus')
    await page.assertVisible(dialog.and(focused))
    await page.keyboard.press('Enter')
    // On macOS, WebKit includes buttons in sequential navigation with Option-Tab.
    const macWebKit =
      process.platform === 'darwin' && page.context().browser()?.browserType().name() === 'webkit'
    await page.keyboard.press(macWebKit ? 'Alt+Tab' : 'Tab')
    const backup = dialog.getByRole('button', { name: 'Download .fanzine backup', exact: true })
    await page.assertVisible(backup.and(focused))
    await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')])
    await page.assertTextContains(dialog.getByRole('status'), 'Check that the .fanzine file')
    await page.assertNotExists(page.getByText('Fanzine saved', { exact: true }))
    await page.assertVisible(backup.and(focused))
    await page.keyboard.press('Shift+Tab')
    await page.assertVisible(
      dialog.getByRole('button', { name: 'Close', exact: true }).and(focused)
    )
    await page.keyboard.press('Tab')
    await page.assertVisible(backup.and(focused))
    await page.keyboard.press('Escape')
    await page.assertNotExists(dialog)
    await page.assertVisible(menu.and(focused))
    await page.reload()
    await page.assertInputValue(title, 'Unfinished')
  })

  test('blocks discard until a stalled backup times out', async (ctx) => {
    const { page, dialog, backup, photo } = await openPhotoBackup(ctx)
    const discard = dialog.getByRole('button', { name: 'Discard and start over', exact: true })
    await page.clock.install()
    const release = Promise.withResolvers<void>()
    await page.route(
      photo,
      async (request) => {
        await release.promise
        await request.abort()
      },
      { times: 1 }
    )

    try {
      await Promise.all([page.waitForRequest(photo), backup.press('Enter')])
      await page.assertDisabled(backup)
      await page.assertDisabled(discard)
      await page.keyboard.press('Enter')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Tab')
      await page.assertVisible(backup.and(page.locator(':focus')))
      await page.clock.fastForward(31_000)
      await page.assertNotDisabled(discard)
      await page.assertNotDisabled(backup)
      await page.assertTextContains(dialog.getByRole('status'), 'Could not create a backup')
    } finally {
      release.resolve()
    }
  })

  test('retries a failed backup in place without duplicate notifications', async (ctx) => {
    const { page, dialog, backup, photo } = await openPhotoBackup(ctx)
    await page.route(photo, (request) => request.abort(), { times: 1 })
    await backup.click()
    await page.assertTextContains(dialog.getByRole('status'), 'Could not create a backup')
    await page.assertNotExists(page.getByText('Could not save .fanzine', { exact: true }))
    const [download] = await Promise.all([page.waitForEvent('download'), backup.click()])
    const archive = inspectFanzineArchive(await download.path())
    ctx.assert.isAbove(archive.assetPaths.length, 0)
    ctx.assert.isTrue(archive.allHashesValid)
    await page.assertTextContains(dialog.getByRole('status'), 'Check that the .fanzine file')
  })

  test('keeps the original pages when canceling after a failed backup', async (ctx) => {
    const { page, dialog, backup, photo } = await openPhotoBackup(ctx)
    await page.route(photo, (request) => request.abort(), { times: 1 })
    await backup.click()
    await page.assertTextContains(dialog.getByRole('status'), 'Could not create a backup')
    await dialog.getByRole('button', { name: 'Keep my zine', exact: true }).click()
    await page.assertNotExists(dialog)
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
  })

  test('refuses to download a backup whose text box is too tall to reopen', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const text = page.getByLabel('Edit the zine text', { exact: true })
    await text.fill('Line\n'.repeat(300))
    await text.press('Control+Enter')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'New fanzine', exact: true })
    const downloads: string[] = []
    page.on('download', (file) => downloads.push(file.suggestedFilename()))
    await dialog.getByRole('button', { name: 'Download .fanzine backup', exact: true }).click()
    await page.assertTextContains(dialog.getByRole('status'), 'Could not create a backup')
    await dialog.getByRole('button', { name: 'Keep my zine', exact: true }).click()
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    assert.isEmpty(downloads)
  })

  test('only discards a backed-up draft on explicit confirmation at {width}px')
    .with([{ width: 390 }, { width: 479 }, { width: 480 }, { width: 1023 }, { width: 1440 }])
    .run(async ({ visit, route }, { width }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      const title = page.getByLabel('Fanzine title', { exact: true })
      await title.fill('Last edition')
      await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
      await page.setViewportSize({ width, height: 800 })
      const menu = page.getByTestId('editor-file-menu')
      const start = page.getByRole('menuitem', { name: 'New fanzine', exact: true })
      await menu.click()
      await start.click()
      const dialog = page.getByRole('dialog', { name: 'New fanzine', exact: true })
      await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: 'Download .fanzine backup', exact: true }).click(),
      ])
      await dialog.getByRole('button', { name: 'Close', exact: true }).click()
      await menu.click()
      await start.click()
      await page.assertText(dialog.getByRole('status'), '')
      await dialog.getByRole('button', { name: 'Discard and start over', exact: true }).click()
      await page.assertNotExists(dialog)
      await page.assertVisible(page.getByRole('button', { name: 'Start blank', exact: true }))
      await page.assertNotExists(page.getByTestId('local-save-status'))
      await page.reload()
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.assertInputValue(title, '')
    })
})
