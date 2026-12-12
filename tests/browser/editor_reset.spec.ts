import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { UserFactory } from '#database/factories/user_factory'
import { openSavedDraft } from '#tests/helpers/cloud_editor'
import { discardLocalDraft } from '#tests/helpers/draft_backup'
import { inspectFanzineArchive } from '#tests/helpers/fanzine_inspect'
import { abortLocalWrites } from '#tests/helpers/local_drafts'
import { addPhoto, saveFile } from '#tests/helpers/mobile_design_toolbar'

test.group('Start a separate fanzine', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(async ({ context }) => {
    await context.browserContext.route('**/sw.js*', (request) => request.abort())
    await context.browserContext.initiateSession({ domain: process.env.HOST })
  })

  test('restores a discarded local title and photo with Undo at {width}px')
    .with([{ width: 320 }, { width: 1023 }, { width: 1024 }, { width: 1440 }])
    .run(async ({ visit, route, assert }, { width }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.getByLabel('Fanzine title', { exact: true }).fill('Morning light')
      await page.setViewportSize({ width: 390, height: 844 })
      await addPhoto(page, '+ Photo')
      await page.assertVisible(page.getByRole('button', { name: 'Delete', exact: true }))
      await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
      await page.setViewportSize({ width, height: 768 })
      await page.assertNotExists(page.getByRole('button', { name: 'Reset zine', exact: true }))
      await discardLocalDraft(page)
      await page.assertVisible(page.getByRole('button', { name: 'Start blank', exact: true }))
      await page.assertNotExists(page.getByTestId('local-save-status'))
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
      await page.reload()
      await page.setViewportSize({ width: 390, height: 844 })
      await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
      const download = await saveFile(page)
      const archive = inspectFanzineArchive(await download.path())
      assert.equal(archive.manifest.title, 'Morning light')
      assert.lengthOf(archive.assetPaths, 1)
      assert.isTrue(archive.allHashesValid)
    })

  test('does not undo into the previous draft after naming the new one', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('First edition')
    await discardLocalDraft(page)
    await page.assertInputValue(title, '')
    await title.fill('Next edition')
    await page.assertDisabled(page.getByRole('button', { name: 'Undo', exact: true }))
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'File', exact: true }).focus()
    await page.keyboard.press('Control+z')
    await page.assertInputValue(title, 'Next edition')
  })

  test('closes a stale discard prompt when the first cloud save finishes', async ({
    browserContext,
    visit,
    route,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Saved while deciding')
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
      await Promise.all([
        page.waitForRequest('**/zines'),
        page.getByTestId('editor-cloud-save-btn').click(),
      ])
      await page.getByTestId('editor-file-menu').click()
      await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
      await page.assertVisible(
        page.getByRole('button', { name: 'Discard and start over', exact: true })
      )
    } finally {
      release.resolve()
    }
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.assertNotExists(page.getByRole('dialog'))
    await page.reload()
    await page.assertInputValue(title, 'Saved while deciding')
  })

  test('keeps the cloud editor open if autosave fails during confirmation', async (ctx) => {
    const { page, title, status, editorPath } = await openSavedDraft(ctx)
    const release = Promise.withResolvers<void>()
    await page.route(
      '**/zines/*',
      async (request) => {
        await release.promise
        await request.abort('connectionfailed')
      },
      { times: 1 }
    )
    try {
      await title.fill('Still editing')
      await page.getByTestId('editor-file-menu').click()
      await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
      await page.assertVisible(page.getByRole('dialog', { name: 'New fanzine', exact: true }))
    } finally {
      release.resolve()
    }
    await page.assertText(status, 'Save failed')
    await page.assertNotExists(page.getByRole('dialog'))
    await page.assertPath(editorPath)
    await page.assertInputValue(title, 'Still editing')
    await page.assertVisible(page.getByRole('button', { name: 'Retry cloud save', exact: true }))
  })

  test('asks separately before discarding an existing browser draft', async (ctx) => {
    const { page, title } = await openSavedDraft(ctx)
    const local = await ctx.visit(ctx.route('localized.editor', { locale: 'en' }))
    await local.getByLabel('Fanzine title', { exact: true }).fill('Browser draft')
    await local.assertText(local.getByTestId('local-save-status'), 'Saved in this browser')
    await local.close()
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
    await page.getByRole('button', { name: 'Start a new draft', exact: true }).click()
    await page.assertVisible(
      page.getByRole('button', { name: 'Discard and start over', exact: true })
    )
    await page.getByRole('button', { name: 'Keep my zine', exact: true }).click()
    await page.assertInputValue(title, 'Browser draft')
    await page.assertNotExists(page.getByTestId('cloud-save-status'))
  })

  test('restores canvas guides, paper and print settings with the discarded draft', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const guides = page.getByRole('switch', { name: 'Guides', exact: true })
    const paper = page.getByRole('radiogroup', { name: 'Page paper texture', exact: true })
    const review = page.getByRole('button', { name: 'Review', exact: true })
    const cuts = page.getByRole('switch', { name: 'Cut and fold guides', exact: true })
    const margin = page.getByRole('switch', { name: '5 mm safe margin', exact: true })
    await paper.getByText('Kraft', { exact: true }).click()
    await guides.click()
    await review.click()
    await cuts.click()
    await margin.click()
    await page.getByRole('button', { name: 'Back to editing', exact: true }).click()
    await discardLocalDraft(page)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    assert.equal(await guides.getAttribute('aria-checked'), 'false')
    assert.isTrue(await paper.getByRole('radio', { name: 'Kraft', exact: true }).isChecked())
    await review.click()
    assert.equal(await cuts.getAttribute('aria-checked'), 'false')
    assert.equal(await margin.getAttribute('aria-checked'), 'false')
  })

  test('ends discard recovery after saving the blank draft via {method}')
    .with([{ method: 'File' }, { method: 'keyboard' }, { method: 'cloud' }])
    .run(async ({ browserContext, visit, route }, { method }) => {
      if (method === 'cloud') await browserContext.loginAs(await UserFactory.create())
      const page = await visit(route('localized.editor', { locale: 'en' }))
      const title = page.getByLabel('Fanzine title', { exact: true })
      await title.fill('Previous issue')
      await discardLocalDraft(page)
      const undo = page.getByRole('button', { name: 'Undo', exact: true })
      await page.assertNotDisabled(undo)
      const file = page.getByRole('button', { name: 'File', exact: true })
      if (method === 'cloud') {
        await page.getByTestId('editor-cloud-save-btn').click()
        await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
      } else {
        const download = page.waitForEvent('download')
        if (method === 'File') {
          await file.click()
          await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
        } else {
          await file.press('Control+s')
        }
        await download
      }
      await page.assertDisabled(undo)
      await file.press('Control+z')
      await page.assertInputValue(title, '')
    })

  test('keeps Undo after a blank cloud creation fails', async ({
    browserContext,
    visit,
    route,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Keep this issue')
    await discardLocalDraft(page)
    await page.route('**/zines', (request) => request.abort('connectionfailed'), { times: 1 })
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    const undo = page.getByRole('button', { name: 'Undo', exact: true })
    await page.assertNotDisabled(undo)
    await undo.click()
    await page.assertInputValue(title, 'Keep this issue')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
  })

  test('keeps the original open when canceling after a cloud backup', async (ctx) => {
    const { page, title, editorPath } = await openSavedDraft(ctx)
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'New fanzine', exact: true })
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: 'Download .fanzine backup', exact: true }).click(),
    ])
    const archive = inspectFanzineArchive(await download.path())
    ctx.assert.equal(archive.manifest.title, 'Saved draft')
    ctx.assert.include(JSON.stringify(archive.document.pages), 'Hello Zine')
    await dialog.getByRole('button', { name: 'Keep my zine', exact: true }).click()
    await page.assertPath(editorPath)
    await page.assertInputValue(title, 'Saved draft')
  })

  test('keeps the new draft and URL when Back is canceled or cannot load the original', async (ctx) => {
    await abortLocalWrites(ctx.browserContext, 'all')
    const { page, title, editorPath } = await openSavedDraft(ctx)
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
    await page.getByRole('button', { name: 'Start a new draft', exact: true }).click()
    await page.assertVisible(page.getByRole('button', { name: 'Start blank', exact: true }))
    await title.fill('Unsaved local draft')
    await page.assertText(page.getByTestId('local-save-status'), 'Couldn’t save in this browser.')
    const localPath = ctx.route('localized.editor', { locale: 'en' })
    page.once('dialog', (dialog) => dialog.dismiss())
    await page.goBack()
    await page.assertPath(localPath)
    await page.assertInputValue(title, 'Unsaved local draft')

    await page.route(
      (url) => url.pathname === editorPath,
      (request) => request.abort(),
      { times: 1 }
    )
    const prompts: string[] = []
    page.on('dialog', (dialog) => {
      prompts.push(dialog.message())
      return dialog.accept()
    })
    await page.goBack()
    await page.assertVisible(
      page.getByText('Could not open the page. Your draft is still open.', { exact: true })
    )
    ctx.assert.lengthOf(prompts, 1)
    await page.assertPath(localPath)
    await page.assertInputValue(title, 'Unsaved local draft')
    await page.goBack()
    await page.assertInputValue(title, 'Saved draft')
    await page.assertPath(editorPath)
    ctx.assert.lengthOf(prompts, 2)
  })

  test('keeps the original and its pending changes when starting a new draft at {width}px')
    .with([{ width: 390 }, { width: 1280 }])
    .run(async (ctx, { width }) => {
      const { page, title, editorPath } = await openSavedDraft(ctx)
      const release = Promise.withResolvers<void>()
      await page.route(
        '**/zines/*',
        async (request) => {
          await release.promise
          await request.continue()
        },
        { times: 1 }
      )
      const dialog = page.getByRole('dialog', { name: 'New fanzine', exact: true })
      try {
        await title.fill('Final edition')
        await page.setViewportSize({ width, height: 800 })
        await page.getByTestId('editor-file-menu').click()
        await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
        await page.assertDisabled(dialog.getByRole('button', { name: 'Saving…', exact: true }))
        await page.assertNotExists(
          dialog.getByRole('button', { name: 'Discard and start over', exact: true })
        )
        await page.assertText(page.getByTestId('cloud-save-status'), 'Saving…')
      } finally {
        release.resolve()
      }
      await dialog.getByRole('button', { name: 'Start a new draft', exact: true }).click()
      await page.assertVisible(page.getByRole('button', { name: 'Start blank', exact: true }))
      await page.assertPath(ctx.route('localized.editor', { locale: 'en' }))
      await page.assertNotExists(page.getByTestId('cloud-save-status'))
      await page.setViewportSize({ width: 1280, height: 800 })
      await title.fill('Independent issue')
      await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
      await page.goBack()
      await page.assertPath(editorPath)
      await page.assertInputValue(title, 'Final edition')
      await page.reload()
      await page.assertInputValue(title, 'Final edition')
      await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    })
})
