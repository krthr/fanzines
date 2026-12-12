import { test } from '@japa/runner'
import { urlFor } from '@adonisjs/core/services/url_builder'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { UserFactory } from '#database/factories/user_factory'
import { seedAssetsSummingToBytes } from '#tests/helpers/entitlement_fixtures'
import { createDraftZineForUser, createSampleZineDocument } from '#tests/helpers/zine_fixtures'
import { FREE_MAX_ASSET_BYTES_PER_USER } from '#values/zine_limits'

test.group('Manage image storage', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )
  group.each.teardown(() => limiter.clear(['memory']))

  test('shows shared storage before deletion at {width}px in {locale}')
    .with([
      {
        width: 520,
        locale: 'es',
        more: 'Más opciones',
        remove: 'Eliminar',
        shared: '10MB también en uso',
      },
      {
        width: 521,
        locale: 'fr',
        more: "Plus d'options",
        remove: 'Supprimer',
        shared: '10MB aussi utilisés ailleurs',
      },
      {
        width: 760,
        locale: 'pt-br',
        more: 'Mais opções',
        remove: 'Excluir',
        shared: '10MB também em uso',
      },
      {
        width: 761,
        locale: 'en',
        more: 'More options',
        remove: 'Delete',
        shared: '10MB also used elsewhere',
      },
    ])
    .run(async ({ browserContext, visit, route }, { width, locale, more, remove, shared }) => {
      const user = await UserFactory.create()
      await seedAssetsSummingToBytes(user, 10 * 1024 * 1024)
      const image = await user.related('zineAssets').query().firstOrFail()
      for (const title of ['First', 'Second']) {
        const draft = await createDraftZineForUser(user, title)
        draft.document = createSampleZineDocument({ title, assetSha256: image.sha256 })
        await draft.save()
      }
      await browserContext.loginAs(user)
      const page = await visit(
        locale === 'es' ? route('zines.index') : route('localized.zines.index', { locale })
      )
      await page.setViewportSize({ width, height: 800 })
      const card = page.getByRole('article').filter({ hasText: 'First' })
      await page.assertTextContains(card, shared)
      await card.getByRole('button', { name: more, exact: true, expanded: false }).click()
      await page.getByRole('menuitem', { name: remove, exact: true }).click()
      await page.assertTextContains(page.getByRole('dialog'), shared)
    })

  test('frees space in the library and retries in the original editor at {width}px')
    .with([
      { width: 320, height: 568, button: '+ Photo' },
      { width: 1280, height: 800, button: 'Image' },
    ])
    .run(async ({ browserContext, visit, route, assert }, { width, height, button }) => {
      using disk = drive.fake('fs')
      const user = await UserFactory.create()
      await seedAssetsSummingToBytes(user, FREE_MAX_ASSET_BYTES_PER_USER)
      const image = await user.related('zineAssets').query().firstOrFail()
      const old = await createDraftZineForUser(user, 'Old edition')
      old.document = createSampleZineDocument({ title: old.title, assetSha256: image.sha256 })
      await old.save()
      await drive.use().put(image.storageKey, 'retained until cleanup')
      const draft = await createDraftZineForUser(user, 'Work in progress')
      await browserContext.loginAs(user)
      const page = await visit(route('localized.zines.edit', { locale: 'en', id: draft.id }))
      await page.setViewportSize({ width, height })
      const [picker] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('button', { name: button, exact: true }).click(),
      ])
      await picker.setFiles(app.makePath('tests/fixtures/blue-600x300.png'))
      const status = page.getByTestId('cloud-save-status')
      await page.assertTextContains(status, 'Image storage full')
      const [library] = await Promise.all([
        page.waitForEvent('popup'),
        page.getByRole('link', { name: 'Manage storage', exact: true }).click(),
      ])
      await library.setViewportSize({ width, height })
      const card = library.getByRole('article').filter({ hasText: old.title })
      await card.getByText('Deleting frees 10MB', { exact: true }).waitFor()
      await card.getByRole('button', { name: 'More options', exact: true, expanded: false }).click()
      await library.getByRole('menuitem', { name: 'Delete', exact: true }).click()
      await library.getByRole('dialog').getByText('Deleting frees 10MB', { exact: true }).waitFor()
      await library.getByRole('button', { name: 'Delete fanzine', exact: true }).click()
      await library
        .getByRole('meter', { name: 'Storage', exact: true })
        .getByText('40MB / 50MB', { exact: true })
        .waitFor()
      await library.close()
      disk.assertExists(image.storageKey)
      const upload = page.waitForResponse(
        (response) => new URL(response.url()).pathname === urlFor.post('zine_assets.store').url
      )
      await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
      await page.assertText(status, 'Saved')
      const uploaded = await upload
      const { data } = (await uploaded.json()) as {
        data: { sha256: string; bytes: { raw: number } }
      }
      const path = route('zine_draft_assets.show', { zine_id: draft.id, sha256: data.sha256 })
      const reloaded = page.waitForResponse((response) => new URL(response.url()).pathname === path)
      await page.reload()
      const persisted = await reloaded
      assert.equal(persisted.status(), 200)
      assert.lengthOf(await persisted.body(), data.bytes.raw)
      await page.assertText(status, 'Saved')
    })
})
