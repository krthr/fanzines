import { test } from '@japa/runner'
import { urlFor } from '@adonisjs/core/services/url_builder'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { useFakeDisk } from '#tests/helpers/drive'
import { UserFactory } from '#database/factories/user_factory'
import { seedAssetsSummingToBytes } from '#tests/helpers/entitlement_fixtures'
import {
  createDraftZineForUser,
  createSampleZineDocument,
  sizedPng,
} from '#tests/helpers/zine_fixtures'
import { FREE_MAX_ASSET_BYTES_PER_USER } from '#values/zine_limits'

test.group('Manage image storage', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )
  group.each.teardown(() => limiter.clear(['memory']))

  test('three placements add 2 MB per fanzine and deleting one leaves the second readable', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    useFakeDisk()
    const user = await UserFactory.create()
    const first = await createDraftZineForUser(user, 'First edition')
    const second = await createDraftZineForUser(user, 'Second edition')
    await browserContext.loginAs(user)
    const photo = sizedPng(2)
    for (const draft of [first, second]) {
      const editor = await visit(route('localized.zines.edit', { locale: 'en', id: draft.id }))
      await editor.setViewportSize({ width: 1280, height: 800 })
      const [picker] = await Promise.all([
        editor.waitForEvent('filechooser'),
        editor.getByRole('button', { name: 'Image', exact: true }).click(),
      ])
      await picker.setFiles(
        ['a', 'b', 'c'].map((name) => ({
          name: name + '.png',
          mimeType: 'image/png',
          buffer: photo,
        }))
      )
      await editor.assertVisible(editor.getByText('3 of 8 pages', { exact: true }))
      await editor.getByTestId('editor-title-input').press('Control+s')
      await editor.assertText(editor.getByTestId('cloud-save-status'), 'Saved')
      await editor.close()
    }

    const library = await visit(route('localized.zines.index', { locale: 'en' }))
    await library.setViewportSize({ width: 1280, height: 800 })
    const meter = library.getByRole('meter', { name: 'Storage', exact: true })
    await library.assertTextContains(meter, '4MB / 50MB')
    const card = library.getByRole('article').filter({ hasText: first.title })
    await library.assertTextContains(card, 'Deleting frees 2MB')
    await card.getByRole('button', { name: 'More options', exact: true, expanded: false }).click()
    await library.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    await library.getByRole('button', { name: 'Delete fanzine', exact: true }).click()
    await library.assertTextContains(meter, '2MB / 50MB')
    const loaded = library.waitForResponse((response) =>
      response.url().includes(`/zines/${second.id}/assets/`)
    )
    await library
      .getByRole('heading', { name: second.title, exact: true })
      .getByRole('link')
      .click()
    const response = await loaded
    assert.deepEqual(await response.body(), photo)
    await library.assertVisible(library.getByText('3 of 8 pages', { exact: true }))
  })

  test('frees space in the library and retries in the original editor', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    using disk = drive.fake('fs')
    const user = await UserFactory.create()
    await seedAssetsSummingToBytes(user, FREE_MAX_ASSET_BYTES_PER_USER)
    const image = await user.related('zineAssets').query().firstOrFail()
    const old = await createDraftZineForUser(user, 'Old edition')
    old.document = createSampleZineDocument({ title: old.title, assetSha256: image.sha256 })
    await old.save()
    await drive.use().put(image.storageKey!, 'retained until cleanup')
    const draft = await createDraftZineForUser(user, 'Work in progress')
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.edit', { locale: 'en', id: draft.id }))
    await page.setViewportSize({ width: 1280, height: 800 })
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Image', exact: true }).click(),
    ])
    await picker.setFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    const status = page.getByTestId('cloud-save-status')
    await page.assertTextContains(status, 'Image storage full')
    const [library] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Manage storage', exact: true }).click(),
    ])
    await library.setViewportSize({ width: 1280, height: 800 })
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
    disk.assertExists(image.storageKey!)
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

  test('shows shared storage before deletion when an image is used by multiple drafts', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    await seedAssetsSummingToBytes(user, 10 * 1024 * 1024)
    const image = await user.related('zineAssets').query().firstOrFail()
    for (const title of ['First', 'Second']) {
      const draft = await createDraftZineForUser(user, title)
      draft.document = createSampleZineDocument({ title, assetSha256: image.sha256 })
      await draft.save()
    }
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.setViewportSize({ width: 761, height: 800 })
    const card = page.getByRole('article').filter({ hasText: 'First' })
    await page.assertTextContains(card, '10MB also used elsewhere')
    await card.getByRole('button', { name: 'More options', exact: true, expanded: false }).click()
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    await page.assertTextContains(page.getByRole('dialog'), '10MB also used elsewhere')
  })
})
