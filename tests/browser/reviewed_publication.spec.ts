import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { openSavedDraft } from '#tests/helpers/cloud_editor'
import { useFakeDisk } from '#tests/helpers/drive'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'

test.group('Reviewed publication', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(async ({ context }) => {
    await context.browserContext.initiateSession({ domain: process.env.HOST })
    return () => limiter.clear(['memory'])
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
    const reader = await fetch(link)
    ctx.assert.equal(reader.status, 200)
    ctx.assert.include(await reader.text(), 'Revised in another tab')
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

  test('a sharing-only update in another tab blocks a stale {$self}')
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
      await first.assertVisible(
        first.getByRole('button', { name: 'Review current version', exact: true })
      )
      const reader = await fetch(link)
      assert.equal(reader.status, 200)
      assert.include(await reader.text(), 'New sharing title')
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
    const reader = await fetch(link)
    assert.equal(reader.status, 200)
    assert.include(await reader.text(), 'Original issue')
  })
})
