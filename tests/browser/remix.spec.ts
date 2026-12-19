import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { useFakeDisk } from '#tests/helpers/drive'
import { UserFactory } from '#database/factories/user_factory'
import { seedLegacyHandoff } from '#tests/helpers/local_drafts'
import {
  createMinimalFanzineArchiveBytes,
  inspectFanzineArchive,
} from '#tests/helpers/fanzine_inspect'
import { library } from '#tests/helpers/image_quota'
import { readAsGuest } from '#tests/helpers/publication'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'

test.group('Reader Remix', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(async ({ context }) => {
    await context.browserContext.initiateSession({ domain: process.env.HOST })
    await context.browserContext.route('**/sw.js*', (request) => request.abort())
    return () => limiter.clear(['memory'])
  })

  test('a guest can edit a Remix when browser storage is unavailable', async ({
    browserContext,
    visit,
    route,
  }) => {
    const { publication } = await setupPublishedZine({ allowDownloadFanzine: true })
    await browserContext.addInitScript(() => {
      Object.defineProperty(globalThis, 'indexedDB', { value: undefined })
    })
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.assertVisible(page.getByTestId('reader-page-front-cover'))
    await page.getByRole('button', { name: 'Remix', exact: true }).click()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await page.assertInputValue(title, publication.title)
    await title.fill('My new edition')
    await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
  })

  test('an app update during Remix offers a way to reopen a permitted download', async ({
    visit,
    route,
  }) => {
    const { publication } = await setupPublishedZine({ allowDownloadFanzine: true })
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.assertVisible(page.getByTestId('reader-page-front-cover'))
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      page.getByRole('button', { name: 'Download .fanzine', exact: true }).click(),
    ])
    // Send an older asset version so Inertia requires a full document navigation.
    await page.route(
      '**/editor*',
      (request) =>
        request.continue({
          headers: { ...request.request().headers(), 'X-Inertia-Version': 'previous-release' },
        }),
      { times: 1 }
    )
    await page.getByRole('button', { name: 'Remix', exact: true }).click()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    const recovery = page.getByRole('alert').filter({ hasText: 'Remix' })
    await page.assertVisible(recovery)
    await page.assertTextContains(recovery, 'Download .fanzine')
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      recovery.getByRole('button', { name: 'Open .fanzine…', exact: true }).click(),
    ])
    await picker.setFiles(await download.path())
    await page.assertInputValue(page.getByTestId('editor-title-input'), publication.title)
  })

  test('a reader keeps the original photo in a Remix after unpublishing', async ({
    visit,
    route,
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id, hash } = await owner.createImageDraft()
    const form = new FormData()
    form.set('allowDownloadFanzine', 'true')
    const result = await owner.publish(id, form)
    const { data } = (await result.json()) as { data: { publicId: string } }
    const page = await visit(route('published_zines.show', { publicId: data.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Print & more', exact: true }).click()
    await page.getByRole('button', { name: 'Remix', exact: true }).click()
    await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
    const databases = await page.evaluate<string[]>(
      'indexedDB.databases().then(list => list.map(db => db.name))'
    )
    assert.notInclude(databases, 'fanzines-cloud-handoff')
    const withdrawn = await owner.unpublish(id)
    assert.isTrue(withdrawn.ok)
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      page.keyboard.press('Control+s'),
    ])
    const archive = inspectFanzineArchive(await download.path())
    assert.deepEqual(archive.assetPaths, [`assets/${hash}.png`])
    assert.isTrue(archive.allHashesValid)
    assert.equal(archive.document.pages[0].elements[0].text, 'Hello Zine')
  })

  test('an owner saves a private Remix without changing either source version', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    useFakeDisk()
    const { author, zine, publication } = await setupPublishedZine({ allowDownloadFanzine: true })
    await browserContext.loginAs(author)
    const reader = route('published_zines.show', { publicId: publication.publicId })
    const original = route('localized.zines.edit', { locale: 'en', id: zine.id })
    const draft = await visit(original)
    await draft.getByTestId('editor-title-input').fill('Private revisions')
    await draft.keyboard.press('Control+s')
    await draft.assertText(draft.getByTestId('cloud-save-status'), 'Saved')

    const page = await visit(reader)
    await page.assertVisible(page.getByTestId('reader-page-front-cover'))
    await page.assertVisible(page.getByRole('link', { name: 'Edit', exact: true }))
    await page.getByRole('button', { name: 'Remix', exact: true }).click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), publication.title)
    await page.assertDisabled(page.getByRole('button', { name: 'Undo', exact: true }))
    await page.assertNotExists(page.getByTestId('cloud-save-status'))
    await page.getByTestId('editor-title-input').fill('New edition')
    await page.getByTestId('page-tile-p1').click()
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('New second page')
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.reload()
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'New edition')
    await page.assertVisible(page.getByText('2 of 8 pages', { exact: true }))
    await page.getByTestId('editor-share-btn').click()
    await page.assertVisible(page.getByRole('button', { name: 'Publish link', exact: true }))
    const source = await visit(original)
    await source.assertInputValue(source.getByTestId('editor-title-input'), 'Private revisions')
    await source.assertVisible(source.getByText('1 of 8 pages', { exact: true }))
    const published = await readAsGuest(reader)
    assert.equal(published.title, publication.title)
    assert.isTrue(published.allowDownloadFanzine)
    assert.deepEqual(published.document, publication.document)
  })

  test('a legacy Remix opens only in the initiating tab, once', async ({ visit, route }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))
    const bytes = createMinimalFanzineArchiveBytes({
      title: 'Earlier edition',
      coverText: 'Issue 1',
    })
    await seedLegacyHandoff(page, { intent: 'remix', bytes })
    const other = await visit(route('localized.editor', { locale: 'en' }))
    await other.assertInputValue(other.getByTestId('editor-title-input'), '')
    await page.getByRole('link', { name: 'Make my zine', exact: true }).click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Earlier edition')
    await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
    page.once('dialog', (dialog) => dialog.accept())
    await page.reload()
    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
  })

  test('another account cannot claim an owner’s legacy Remix', async ({
    browserContext,
    visit,
    route,
  }) => {
    const [owner, other] = await UserFactory.createMany(2)
    await browserContext.loginAs(other)
    const page = await visit(route('localized.home', { locale: 'en' }))
    const bytes = createMinimalFanzineArchiveBytes({
      title: 'Private preview',
      coverText: 'Issue 2',
    })
    await seedLegacyHandoff(page, { intent: 'owner_remix', userId: owner.id, bytes })
    await page.getByRole('link', { name: 'Make my zine', exact: true }).click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
  })

  test('{decision} a Remix keeps the browser draft and never replays the transfer')
    .with([{ decision: 'canceling' }, { decision: 'editing' }])
    .run(async ({ visit, route, assert }, { decision }) => {
      const { publication } = await setupPublishedZine({ allowDownloadFanzine: true })
      const editor = await visit(route('localized.editor', { locale: 'en' }))
      await editor.getByTestId('editor-title-input').fill('Still working')
      await editor.assertText(editor.getByTestId('local-save-status'), 'Saved in this browser')
      await editor.close()
      const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
      await page.assertVisible(page.getByTestId('reader-page-front-cover'))
      const cancel = decision === 'canceling'
      const prompts: string[] = []
      page.on('dialog', (dialog) => {
        if (dialog.type() === 'beforeunload') return dialog.accept()
        prompts.push(dialog.message())
        return cancel ? dialog.dismiss() : dialog.accept()
      })
      await page.getByRole('button', { name: 'Remix', exact: true }).click()
      const title = page.getByTestId('editor-title-input')
      await page.assertInputValue(title, cancel ? 'Still working' : publication.title)
      if (!cancel) {
        await title.fill('Edited copy')
        await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
      }
      await page.reload()
      await page.assertInputValue(title, 'Still working')
      assert.lengthOf(prompts, 1)
    })

  test('a Remix leaves a failed Google save available for manual retry', async ({
    browserContext,
    visit,
    route,
  }) => {
    const { publication } = await setupPublishedZine({ allowDownloadFanzine: true })
    const reader = await UserFactory.create()
    await browserContext.loginAs(reader)
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    const bytes = createMinimalFanzineArchiveBytes({
      title: 'Unfinished save',
      coverText: 'Issue 3',
    })
    await seedLegacyHandoff(page, { intent: 'save', userId: reader.id, status: 'failed', bytes })
    await page.getByRole('button', { name: 'Remix', exact: true }).click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), publication.title)
    page.once('dialog', (dialog) => dialog.accept())
    await page.reload()
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Unfinished save')
    await page.assertVisible(page.getByRole('button', { name: 'Retry cloud save', exact: true }))
  })

  test('a failed navigation offers the reader a download and leaves no pending Remix', async ({
    visit,
    route,
    assert,
  }) => {
    const { publication } = await setupPublishedZine({ allowDownloadFanzine: true })
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.assertVisible(page.getByTestId('reader-page-front-cover'))
    await page.route('**/editor*', (request) => request.abort('connectionfailed'), { times: 1 })
    await page.getByRole('button', { name: 'Remix', exact: true }).click()
    const alert = page.getByRole('alert')
    await page.assertVisible(alert)
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      alert.getByRole('button', { name: 'Download .fanzine', exact: true }).click(),
    ])
    assert.equal(inspectFanzineArchive(await download.path()).manifest.title, publication.title)
    await page.getByTestId('reader-branding-badge').click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
  })

  test('a change of account during the visit cannot deliver the Remix', async ({
    browserContext,
    visit,
    route,
  }) => {
    const { publication, author } = await setupPublishedZine({ allowDownloadFanzine: true })
    await browserContext.loginAs(author)
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.assertVisible(page.getByTestId('reader-page-front-cover'))
    await page.assertVisible(page.getByRole('link', { name: 'Edit', exact: true }))
    await browserContext.clearCookies()
    await page.getByRole('button', { name: 'Remix', exact: true }).click()
    await page.assertVisible(page.getByText('Remix couldn’t open', { exact: true }))
    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
  })
})
