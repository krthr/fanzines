import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { openSavedDraft } from '#tests/helpers/cloud_editor'
import { useFakeDisk } from '#tests/helpers/drive'
import { readAsGuest } from '#tests/helpers/publication'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'

test.group('Reviewed publication', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(async ({ context }) => {
    await context.browserContext.initiateSession({ domain: process.env.HOST })
    return () => limiter.clear(['memory'])
  })

  test('a storage error in Share offers recovery and retries through review', async (ctx) => {
    useFakeDisk()
    await ctx.browserContext.route('**/sw.js*', (request) => request.abort())
    const { page } = await openSavedDraft(ctx)
    await page.route(
      '**/zines/*/publication',
      (request) =>
        request.fulfill({
          status: 422,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'E_INVALID_ZINE_PAYLOAD', reason: 'missingImage' }),
        }),
      { times: 1 }
    )
    await page.getByTestId('editor-share-btn').click()
    await page.getByRole('button', { name: 'Publish link', exact: true }).click()
    const confirm = page.getByRole('button', { name: 'Confirm publication', exact: true })
    await confirm.click()
    const dialog = page.getByRole('dialog', { name: 'Share digital fanzine', exact: true })
    await page.assertVisible(dialog.getByRole('link', { name: 'Manage storage', exact: true }))
    await page.assertVisible(dialog.getByRole('button', { name: 'Download .fanzine', exact: true }))
    await dialog.getByRole('button', { name: 'Retry', exact: true }).click()
    await page.assertVisible(confirm)
  })

  test('opening Share after a failed copy keeps the new edits off the original', async (ctx) => {
    useFakeDisk()
    // Keep the simulated network failure in the page, outside the service worker.
    await ctx.browserContext.route('**/sw.js*', (request) => request.abort())
    const { page, editorPath, title } = await openSavedDraft(ctx)
    await page.route('**/zines', (request) => request.abort('connectionfailed'), { times: 1 })
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'Save as new copy', exact: true }).click()
    await page.assertVisible(page.getByRole('button', { name: 'Retry copy', exact: true }))
    await title.fill('For the separate copy only')
    await page.getByTestId('editor-share-btn').click()
    await page.assertVisible(
      page.getByRole('dialog', { name: 'Share digital fanzine', exact: true })
    )
    const original = await ctx.visit(editorPath)
    await original.assertInputValue(original.getByTestId('editor-title-input'), 'Saved draft')
    await page.assertNotExists(page.getByTestId('publish-zine-btn'))
  })

  test('the creator can still withdraw a live link while a private save is failing', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    useFakeDisk()
    await browserContext.route('**/sw.js*', (request) => request.abort())
    const { author, zine, publication } = await setupPublishedZine()
    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.edit', { locale: 'en', id: zine.id }))
    await page.route('**/zines/*', (request) => request.abort('connectionfailed'))
    const title = page.getByTestId('editor-title-input')
    await title.fill('Still in this tab')
    await title.press('Control+s')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    await page.getByTestId('editor-share-btn').click()
    await page.assertVisible(page.getByRole('button', { name: 'Unpublish', exact: true }))
    await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
    await page.assertVisible(page.getByText('Fanzine unpublished', { exact: true }))
    const guest = await fetch(
      new URL(route('published_zines.show', { publicId: publication.publicId }), page.url())
    )
    assert.equal(guest.status, 404)
    await page.assertInputValue(title, 'Still in this tab')
  })

  test('{$self} while Update saves the draft cancels the pending review')
    .with(['Withdrawing', 'Closing and reopening Share'])
    .run(async ({ browserContext, visit, route, cleanup }, action) => {
      useFakeDisk()
      await browserContext.route('**/sw.js*', (request) => request.abort())
      const { author, zine } = await setupPublishedZine()
      await browserContext.loginAs(author)
      const page = await visit(route('localized.zines.edit', { locale: 'en', id: zine.id }))
      const release = Promise.withResolvers<void>()
      cleanup(() => release.resolve())
      await page.route(
        '**/zines/*',
        async (request) => {
          const response = await request.fetch()
          await release.promise
          await request.fulfill({ response })
        },
        { times: 1 }
      )
      await page.getByTestId('editor-title-input').fill('Keep this draft private')
      await page.getByTestId('editor-share-btn').click()
      await page.getByRole('button', { name: 'Update published version', exact: true }).click()
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saving…')
      const withdraw = action === 'Withdrawing'
      if (withdraw) {
        await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
        await page.assertVisible(page.getByText('Fanzine unpublished', { exact: true }))
      } else {
        await page.getByRole('button', { name: 'Close', exact: true }).click()
        await page.getByTestId('editor-file-menu').click()
        await page.getByRole('menuitem', { name: 'Share', exact: true }).click()
        await page.assertVisible(
          page.getByRole('dialog', { name: 'Share digital fanzine', exact: true })
        )
      }
      release.resolve()
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
      await page.assertVisible(
        page.getByRole('button', {
          name: withdraw ? 'Publish link' : 'Update published version',
          exact: true,
        })
      )
      await page.assertNotExists(
        page.getByRole('button', {
          name: withdraw ? 'Confirm publication' : 'Confirm update',
          exact: true,
        })
      )
    })

  test('a new review and confirmation are required when another tab saves before Publish', async (ctx) => {
    useFakeDisk()
    const { page, editorPath } = await openSavedDraft(ctx)
    await page.getByTestId('editor-share-btn').click()
    const publish = page.getByRole('button', { name: 'Publish link', exact: true })
    const confirm = page.getByRole('button', { name: 'Confirm publication', exact: true })
    await publish.click()
    await page.assertVisible(confirm)

    const other = await ctx.visit(editorPath)
    await other.getByRole('button', { name: 'Text', exact: true }).click()
    const text = other.getByLabel('Edit the zine text', { exact: true })
    await text.fill('A new line for readers')
    await text.press('Control+Enter')
    await other.getByTestId('editor-title-input').fill('Revised in another tab')
    await other.getByTestId('editor-title-input').press('Control+s')
    await other.assertText(other.getByTestId('cloud-save-status'), 'Saved')

    await confirm.click()
    await page.assertVisible(
      page.getByText('The saved pages or sharing details changed', { exact: false })
    )
    await page.getByRole('button', { name: 'Review current version', exact: true }).click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Revised in another tab')
    await page.getByTestId('editor-share-btn').click()
    await publish.click()
    await page.assertVisible(
      page.getByRole('dialog', { name: 'Publish saved version 2?', exact: true })
    )
    await confirm.click()
    const link = await page.getByLabel('Shareable fanzine link', { exact: true }).inputValue()
    const publication = await readAsGuest(link)
    ctx.assert.equal(publication.title, 'Revised in another tab')
    ctx.assert.isTrue(
      publication.document.pages[0].elements.some(
        (element) => element.type === 'text' && element.text === 'A new line for readers'
      )
    )
  })

  test('offers to review new private edits before updating a reader link in {locale}')
    .with([
      {
        locale: 'es',
        width: 320,
        height: 640,
        share: 'Compartir',
        confirm: 'Confirmar actualización',
        review: 'Revisar la versión actual',
      },
      {
        locale: 'fr',
        width: 844,
        height: 390,
        share: 'Partager',
        confirm: 'Confirmer la mise à jour',
        review: 'Vérifier la version actuelle',
      },
      {
        locale: 'pt-br',
        width: 390,
        height: 844,
        share: 'Compartilhar',
        confirm: 'Confirmar atualização',
        review: 'Conferir a versão atual',
      },
    ])
    .run(
      async (
        { browserContext, visit, route },
        { locale, width, height, share, confirm, review }
      ) => {
        useFakeDisk()
        const { author, zine } = await setupPublishedZine()
        await browserContext.loginAs(author)
        const id = zine.id
        const page = await visit(
          locale === 'es'
            ? route('zines.edit', { id })
            : route('localized.zines.edit', { locale, id })
        )
        await page.setViewportSize({ width, height })
        await page.getByTestId('editor-file-menu').click()
        await page.getByRole('menuitem', { name: share, exact: true }).click()
        await page.getByTestId('publish-zine-btn').click()
        const other = await visit(route('localized.zines.edit', { locale: 'en', id }))
        const title = other.getByTestId('editor-title-input')
        await title.fill('New private save')
        await title.press('Control+s')
        await other.assertText(other.getByTestId('cloud-save-status'), 'Saved')
        await page.getByRole('button', { name: confirm, exact: true }).click()
        await page.assertVisible(page.getByRole('button', { name: review, exact: true }))
      }
    )

  test('a sharing-only update in another tab blocks {$self} until the creator reviews it again')
    .with(['Update', 'Unpublish'])
    .run(async ({ assert, visit, route, browserContext }, action) => {
      useFakeDisk()
      const { author, zine } = await setupPublishedZine({ title: 'First issue' })
      await browserContext.loginAs(author)
      const path = route('localized.zines.edit', { locale: 'en', id: zine.id })
      const first = await visit(path)
      await first.getByTestId('editor-share-btn').click()
      const update = { name: 'Update published version', exact: true }
      const confirm = { name: 'Confirm update', exact: true }
      if (action === 'Update') await first.getByRole('button', update).click()

      const other = await visit(path)
      await other.getByTestId('editor-share-btn').click()
      const link = await other.getByLabel('Shareable fanzine link', { exact: true }).inputValue()
      await other.getByLabel('Title', { exact: true }).fill('New sharing title')
      await other.getByRole('button', update).click()
      await other.getByRole('button', confirm).click()
      await other.assertVisible(other.getByText('Published version updated', { exact: true }))

      await first
        .getByRole('button', action === 'Update' ? confirm : { name: 'Unpublish', exact: true })
        .click()
      const review = first.getByRole('button', { name: 'Review current version', exact: true })
      await first.assertVisible(review)
      const publication = await readAsGuest(link)
      assert.equal(publication.title, 'New sharing title')

      // The URL and the editable version stay the same while the new sharing details load.
      await Promise.all([first.waitForResponse(new URL(path, first.url()).href), review.click()])
      await first.getByTestId('editor-share-btn').click()
      const title = first.getByLabel('Title', { exact: true })
      await first.assertInputValue(title, 'New sharing title')
      if (action === 'Unpublish') {
        await first.getByRole('button', { name: 'Unpublish', exact: true }).click()
        await first.assertVisible(first.getByText('Fanzine unpublished', { exact: true }))
        const { pathname } = new URL(link)
        const reader = await fetch(new URL(pathname, first.url()))
        assert.equal(reader.status, 404)
        return
      }

      await title.fill('Reviewed in the first tab')
      await first.getByRole('button', update).click()
      await first.getByRole('button', confirm).click()
      await first.assertVisible(first.getByText('Published version updated', { exact: true }))
      const updated = await readAsGuest(link)
      assert.equal(updated.title, 'Reviewed in the first tab')
    })

  test('canceling an update leaves the original link and title live', async ({
    assert,
    visit,
    route,
    browserContext,
  }) => {
    useFakeDisk()
    const { author, zine } = await setupPublishedZine({ title: 'Original issue' })
    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.edit', { locale: 'en', id: zine.id }))
    await page.getByTestId('editor-share-btn').click()
    const link = await page.getByLabel('Shareable fanzine link', { exact: true }).inputValue()
    await page.getByLabel('Title', { exact: true }).fill('Unconfirmed change')
    await page.getByRole('button', { name: 'Update published version', exact: true }).click()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.assertInputValue(page.getByLabel('Title', { exact: true }), 'Unconfirmed change')
    const publication = await readAsGuest(link)
    assert.equal(publication.title, 'Original issue')
  })
})
