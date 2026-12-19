import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { openSavedDraft } from '#tests/helpers/cloud_editor'
import { useFakeDisk } from '#tests/helpers/drive'
import { readAsGuest } from '#tests/helpers/publication'
import { setupPublishedZine, sizedPngBytes } from '#tests/helpers/zine_fixtures'
import { library, status } from '#tests/helpers/image_quota'
import type { Data } from '../../.adonisjs/client/data.js'

test.group('Reviewed publication', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(async ({ context }) => {
    await context.browserContext.initiateSession({ domain: process.env.HOST })
    return () => limiter.clear(['memory'])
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

  test('canceling removal after a text-only edit leaves the published pages live', async ({
    assert,
    browserContext,
    visit,
    route,
  }) => {
    useFakeDisk()
    const { author, zine } = await setupPublishedZine()
    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.edit', { locale: 'en', id: zine.id }))
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const text = page.getByLabel('Edit the zine text', { exact: true })
    await text.fill('A new line just for me')
    await text.press('Control+Enter')
    await page.getByTestId('editor-title-input').press('Control+s')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.getByTestId('editor-share-btn').click()
    const link = await page.getByTestId('share-url-input').inputValue()
    await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
    const warning = page.getByRole('dialog', { name: 'Unpublish version 1?', exact: true })
    await page.assertVisible(warning)
    await page.assertTextContains(warning, 'permanently')
    await page.assertTextContains(warning, 'text, layouts or images')
    await page.assertTextContains(warning, 'downloaded')
    await warning.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.assertInputValue(page.getByTestId('share-url-input'), link)
    assert.equal(await status(fetch(new URL(new URL(link).pathname, page.url()))), 200)
  })

  test('shows only the published image storage that unpublishing could free', async ({
    assert,
    browserContext,
    visit,
    route,
  }) => {
    useFakeDisk()
    const owner = await library()
    const file = await owner.uploadBytes(sizedPngBytes(2 * 1024 * 1024))
    const { data: original } = (await file.json()) as { data: Data.ZineAsset }
    const saved = await owner.save(original.sha256)
    const {
      data: { id },
    } = (await saved.json()) as { data: Data.Zine }
    assert.equal(await status(owner.publish(id)), 200)
    assert.equal(await status(owner.save(undefined, id)), 200)
    await browserContext.loginAs(owner.user)
    const page = await visit(route('localized.zines.edit', { locale: 'en', id }))
    await page.getByTestId('editor-share-btn').click()
    await page.getByTestId('unpublish-zine-btn').click()
    const warning = page.getByRole('dialog', { name: 'Unpublish version 1?', exact: true })
    await page.assertVisible(warning)
    await page.assertTextContains(warning, 'This could free 2MB of image storage.')
    await warning.getByRole('button', { name: 'Cancel', exact: true }).click()
    assert.equal(await status(owner.uploadBytes(sizedPngBytes(2 * 1024 * 1024))), 200)
    await page.getByTestId('unpublish-zine-btn').click()
    await page.assertVisible(warning)
    assert.notInclude(await warning.innerText(), 'This could free')
  })

  test('checks the server after losing a committed removal response', async ({
    assert,
    browserContext,
    visit,
    route,
  }) => {
    useFakeDisk()
    await browserContext.route('**/sw.js*', (request) => request.abort())
    const { author, zine } = await setupPublishedZine({ allowDownloadFanzine: true })
    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.edit', { locale: 'en', id: zine.id }))
    await page.getByTestId('editor-share-btn').click()
    const link = page.getByTestId('share-url-input')
    const address = await link.inputValue()
    await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
    const confirm = page.getByRole('button', { name: 'Confirm unpublish', exact: true })
    await page.assertVisible(confirm)
    await page.route(
      '**/zines/*/publication',
      async (request) => {
        await request.fetch()
        await request.abort('connectionreset')
      },
      { times: 1 }
    )
    await confirm.click()
    await page.assertVisible(page.getByText('Fanzine unpublished', { exact: true }))
    const guest = await fetch(new URL(new URL(address).pathname, page.url()))
    assert.equal(guest.status, 404)
    await page.assertVisible(page.getByRole('button', { name: 'Publish link', exact: true }))
  })

  test('republishing after reopening uses the same link and download preference', async ({
    browserContext,
    visit,
    route,
  }) => {
    useFakeDisk()
    const { author, zine } = await setupPublishedZine({ allowDownloadFanzine: true })
    await browserContext.loginAs(author)
    const path = route('localized.zines.edit', { locale: 'en', id: zine.id })
    const first = await visit(path)
    await first.getByTestId('editor-share-btn').click()
    const address = await first.getByTestId('share-url-input').inputValue()
    await first.getByTestId('unpublish-zine-btn').click()
    await first.getByRole('button', { name: 'Confirm unpublish', exact: true }).click()
    await first.assertVisible(first.getByText('Fanzine unpublished', { exact: true }))
    const page = await visit(path)
    await page.getByTestId('editor-share-btn').click()
    await page.getByRole('button', { name: 'Publish link', exact: true }).click()
    await page.getByRole('button', { name: 'Confirm publication', exact: true }).click()
    await page.assertInputValue(page.getByTestId('share-url-input'), address)
    const reader = await visit(new URL(address).pathname)
    await reader.assertVisible(reader.getByTestId('reader-remix-btn'))
  })

  test('checking an undelivered removal leaves the link live and requires a new confirmation', async ({
    assert,
    browserContext,
    visit,
    route,
  }) => {
    useFakeDisk()
    await browserContext.route('**/sw.js*', (request) => request.abort())
    const { author, zine } = await setupPublishedZine()
    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.edit', { locale: 'en', id: zine.id }))
    await page.getByTestId('editor-share-btn').click()
    const link = await page.getByTestId('share-url-input').inputValue()
    await page.getByTestId('unpublish-zine-btn').click()
    const confirm = page.getByRole('button', { name: 'Confirm unpublish', exact: true })
    await page.assertVisible(confirm)
    await page.route('**/zines/*/publication', (request) => request.abort('connectionreset'), {
      times: 2,
    })
    await confirm.click()
    await page.getByRole('button', { name: 'Check link status', exact: true }).click()
    await page.assertVisible(page.getByText('Could not unpublish this fanzine', { exact: true }))
    await page.getByTestId('unpublish-zine-btn').click()
    await page.assertVisible(confirm)
    assert.equal(await status(fetch(new URL(new URL(link).pathname, page.url()))), 200)
  })

  test('a failed status check offers a read-only retry and catches a newer publication', async ({
    browserContext,
    visit,
    route,
  }) => {
    useFakeDisk()
    await browserContext.route('**/sw.js*', (request) => request.abort())
    const { author, zine } = await setupPublishedZine()
    await browserContext.loginAs(author)
    const path = route('localized.zines.edit', { locale: 'en', id: zine.id })
    const page = await visit(path)
    await page.getByTestId('editor-share-btn').click()
    const link = await page.getByTestId('share-url-input').inputValue()
    await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
    const confirm = page.getByRole('button', { name: 'Confirm unpublish', exact: true })
    await page.assertVisible(confirm)
    await page.route(
      '**/zines/*/publication',
      async (request) => {
        if (request.request().method() === 'DELETE') await request.fetch()
        await request.abort('connectionreset')
      },
      { times: 2 }
    )
    await confirm.click()
    const check = page.getByRole('button', { name: 'Check link status', exact: true })
    await page.assertVisible(check)
    await page.assertNotExists(page.getByTestId('unpublish-zine-btn'))
    await page.assertNotExists(page.getByText('Fanzine unpublished', { exact: true }))

    const other = await visit(path)
    await other.getByTestId('editor-share-btn').click()
    await other.getByLabel('Title', { exact: true }).fill('Second edition')
    await other.getByRole('button', { name: 'Publish link', exact: true }).click()
    await other.getByRole('button', { name: 'Confirm publication', exact: true }).click()
    await other.assertInputValue(other.getByTestId('share-url-input'), link)
    await check.click()
    await page.assertVisible(
      page.getByRole('button', { name: 'Review current version', exact: true })
    )
    await page.assertNotExists(page.getByText('Fanzine unpublished', { exact: true }))
    const reader = await visit(new URL(link).pathname)
    await reader.assertVisible(reader.getByRole('heading', { name: 'Second edition', exact: true }))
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
    await page.getByRole('button', { name: 'Confirm unpublish', exact: true }).click()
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
        await page.getByRole('button', { name: 'Confirm unpublish', exact: true }).click()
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

  test('confirms permanent removal from the mobile sharing dialog in {locale}')
    .with([
      {
        locale: 'es',
        width: 320,
        height: 640,
        share: 'Compartir',
        confirm: 'Confirmar y despublicar',
      },
      {
        locale: 'fr',
        width: 844,
        height: 390,
        share: 'Partager',
        confirm: 'Confirmer la dépublication',
      },
      {
        locale: 'pt-br',
        width: 390,
        height: 844,
        share: 'Compartilhar',
        confirm: 'Confirmar e despublicar',
      },
    ])
    .run(
      async (
        { assert, browserContext, visit, route },
        { locale, width, height, share, confirm }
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
        const link = await page.getByTestId('share-url-input').inputValue()
        await page.getByTestId('unpublish-zine-btn').click()
        await page.getByRole('button', { name: confirm, exact: true }).click()
        await page.getByTestId('share-url-input').waitFor({ state: 'detached' })
        const guest = await fetch(new URL(new URL(link).pathname, page.url()))
        assert.equal(guest.status, 404)
      }
    )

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
      await first
        .getByRole('button', action === 'Update' ? update : { name: 'Unpublish', exact: true })
        .click()
      const approve = first.getByRole(
        'button',
        action === 'Update' ? confirm : { name: 'Confirm unpublish', exact: true }
      )
      await first.assertVisible(approve)

      const other = await visit(path)
      await other.getByTestId('editor-share-btn').click()
      const link = await other.getByLabel('Shareable fanzine link', { exact: true }).inputValue()
      await other.getByLabel('Title', { exact: true }).fill('New sharing title')
      await other.getByRole('button', update).click()
      await other.getByRole('button', confirm).click()
      await other.assertVisible(other.getByText('Published version updated', { exact: true }))

      await approve.click()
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
        await first.getByRole('button', { name: 'Confirm unpublish', exact: true }).click()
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
