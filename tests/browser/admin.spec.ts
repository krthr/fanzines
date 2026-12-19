import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import { urlFor } from '@adonisjs/core/services/url_builder'
import drive from '@adonisjs/drive/services/main'
import { UserFactory } from '#database/factories/user_factory'
import { library } from '#tests/helpers/image_quota'
import { useFakeDisk } from '#tests/helpers/drive'
import { setupLegacyImage } from '#tests/helpers/r2_images'
import Role from '#models/role'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import {
  grantLapsedProAnnual,
  grantProAnnual,
  seedAssetsSummingToBytes,
  seedDraftZinesForUser,
} from '#tests/helpers/entitlement_fixtures'
import { permissions } from '#start/permissions'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import {
  createDraftZineForUser,
  createSampleZineDocument,
  getXsrfHeader,
  setupPublishedZine,
  TINY_PNG_BYTES,
} from '#tests/helpers/zine_fixtures'

test.group('Read-only administration', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(async ({ context }) => {
    // As in the cloud autosave suite, WebKit needs a cookie domain without the port.
    await context.browserContext.initiateSession({ domain: process.env.HOST })
  })

  test('finds a user and opens only their saved fanzines', async ({
    visit,
    route,
    browserContext,
  }) => {
    const admin = await UserFactory.merge({
      fullName: 'Admin Example',
      email: 'admin@example.org',
    }).create()
    await admin.assignRole(await Role.ensureAdmin())
    const owner = await UserFactory.merge({
      fullName: 'Ana Martínez',
      email: 'ana@example.org',
    }).create()
    await grantProAnnual(owner)
    await createDraftZineForUser(owner, 'Riso Club')
    await seedAssetsSummingToBytes(owner, 13 * 1024 * 1024)
    await setupPublishedZine({ title: 'Other author' })
    await browserContext.loginAs(admin)
    const page = await visit(route('home'))
    await page.getByRole('button', { name: 'Cuenta', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Moderación', exact: true }).click()
    await page.assertPath(route('admin_zine_publications.index'))
    await page.getByRole('link', { name: 'Usuarios', exact: true }).click()
    await page.assertVisible(page.getByText('Admin Example', { exact: true }))
    await page.getByRole('searchbox').fill('ana@')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.assertNotExists(page.getByText('Admin Example', { exact: true }))
    const row = page.getByRole('row').filter({ hasText: 'Ana Martínez' })
    await page.assertVisible(row.getByRole('cell', { name: 'Pro', exact: true }))
    await page.assertTextContains(
      row.getByRole('meter', { name: 'Fanzines', exact: true }),
      '1 / 200'
    )
    await page.assertTextContains(
      row.getByRole('meter', { name: 'Espacio', exact: true }),
      '13MB / 1GB'
    )
    await row.getByRole('link', { name: 'Ver fanzines de ana@example.org', exact: true }).click()
    await page.assertVisible(page.getByText('Riso Club', { exact: true }))
    await page.assertNotExists(page.getByText('Other author', { exact: true }))
  })

  test('the directory counts independent copies alongside a shared original', async ({
    visit,
    route,
    browserContext,
  }) => {
    useFakeDisk()
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.ensureAdmin())
    const owner = await library()
    await setupLegacyImage(owner)
    await owner.createImageDraft()
    await owner.createImageDraft()
    await browserContext.loginAs(admin)
    const page = await visit(route('admin_users.index'))
    const row = page.getByRole('row').filter({ hasText: owner.user.email })
    await page.assertTextContains(
      row.getByRole('meter', { name: 'Espacio', exact: true }),
      `${3 * TINY_PNG_BYTES.length}B / 50MB`
    )
  })

  test('shows each account’s current limits and excludes released images from storage', async ({
    visit,
    route,
    browserContext,
  }) => {
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.ensureAdmin())
    const owner = await UserFactory.create()
    await grantLapsedProAnnual(owner)
    await seedDraftZinesForUser(owner, 12)
    await seedAssetsSummingToBytes(owner, 55 * 1024 * 1024)
    const released = await owner.related('zineAssets').query().orderBy('id').firstOrFail()
    await released.merge({ releasedAt: DateTime.now() }).save()

    await browserContext.loginAs(admin)
    const page = await visit(route('admin_users.index'))
    await page.setViewportSize({ width: 375, height: 812 })
    const empty = page.getByRole('row').filter({ hasText: admin.email })
    await page.assertTextContains(
      empty.getByRole('meter', { name: 'Fanzines', exact: true }),
      '0 / 10'
    )
    await page.assertTextContains(
      empty.getByRole('meter', { name: 'Espacio', exact: true }),
      '0B / 50MB'
    )

    const row = page.getByRole('row').filter({ hasText: owner.email })
    const zines = row.getByRole('meter', { name: 'Fanzines', exact: true })
    const storage = row.getByRole('meter', { name: 'Espacio', exact: true })
    await page.assertTextContains(zines, '12 / 10')
    await page.assertTextContains(zines, 'Límite alcanzado')
    await page.assertTextContains(storage, '45MB / 50MB')
    await page.assertTextContains(storage, 'Casi al límite')
  })

  test('filters saved versions independently of their public snapshots', async ({
    visit,
    route,
    browserContext,
  }) => {
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.ensureAdmin())
    const removed = await setupPublishedZine({ title: 'Jardín' })
    await removed.publication.merge({ status: ZinePublicationStatus.TAKEN_DOWN }).save()
    const hidden = await setupPublishedZine({ title: '100% Punk' })
    await hidden.publication.merge({ status: ZinePublicationStatus.UNPUBLISHED }).save()
    const control = await setupPublishedZine({ title: '1000 Posters' })
    await control.publication.merge({ status: ZinePublicationStatus.UNPUBLISHED }).save()
    const shared = await setupPublishedZine({ title: '1000 Nights' })
    await shared.zine.merge({ version: 2 }).save()
    await createDraftZineForUser(hidden.author, 'Riso Club')
    await browserContext.loginAs(admin)
    const page = await visit(route('admin_zines.index'))
    await page.assertVisible(
      page
        .getByRole('row')
        .filter({ hasText: 'Riso Club' })
        .getByText('Borrador privado', { exact: true })
    )
    await page.assertVisible(page.getByText('Cambios sin publicar', { exact: true }))
    await page.assertVisible(
      page.getByRole('row').filter({ hasText: 'Jardín' }).getByText('Retirado', { exact: true })
    )
    await page.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('unpublished')
    await page.getByRole('searchbox').fill('100%')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.assertNotExists(page.getByText('Riso Club', { exact: true }))
    await page.assertVisible(page.getByText('100% Punk', { exact: true }))
    await page.assertNotExists(page.getByText('1000 Posters', { exact: true }))
    await page.assertNotExists(page.getByText('1000 Nights', { exact: true }))
    await page.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('draft')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.assertVisible(page.getByText('No se encontraron fanzines.', { exact: true }))
    await page.getByRole('link', { name: 'Limpiar', exact: true }).click()
    await page.assertVisible(page.getByText('Riso Club', { exact: true }))
    await page.assertVisible(page.getByText('100% Punk', { exact: true }))
  })

  test('filters by status and matches the owner email independently of the title', async ({
    visit,
    route,
    browserContext,
  }) => {
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.ensureAdmin())
    const active = await setupPublishedZine({ title: 'Summer' })
    const removed = await setupPublishedZine({ title: 'Winter' })
    await removed.publication.merge({ status: ZinePublicationStatus.TAKEN_DOWN }).save()
    await browserContext.loginAs(admin)
    const page = await visit(route('admin_zines.index'))
    await page.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('active')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Limpiar', exact: true }))
    await page.assertVisible(page.getByText(active.zine.title, { exact: true }))
    await page.assertNotExists(page.getByText(removed.zine.title, { exact: true }))
    await page.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('all')
    await page.getByRole('searchbox').fill(removed.author.email)
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.assertVisible(page.getByText(removed.zine.title, { exact: true }))
    await page.assertNotExists(page.getByText(active.zine.title, { exact: true }))
  })

  test('opens the latest saved document and private image for a {state} fanzine')
    .with([
      { state: 'never-published', published: false },
      { state: 'previously published', published: true },
    ])
    .run(async ({ visit, route, browserContext, assert }, { published }) => {
      using disk = drive.fake('fs')
      const admin = await UserFactory.create()
      const role = await Role.create({
        name: 'reader',
        permissions: [permissions.getKey('admin.access')],
      })
      await admin.assignRole(role)
      const shared = published ? await setupPublishedZine({ title: 'Original snapshot' }) : null
      const author = shared?.author ?? (await UserFactory.create())
      const sha256 = 'a'.repeat(64)
      const asset = await ZineAsset.create({
        userId: author.id,
        sha256,
        storageKey: 'drafts/cover.png',
        mimeType: 'image/png',
        bytes: TINY_PNG_BYTES.length,
        naturalWidth: 1,
        naturalHeight: 1,
      })
      await disk.put(asset.storageKey!, TINY_PNG_BYTES)
      const title = 'Night garden'
      const document = createSampleZineDocument({ assetSha256: sha256, title, coverText: title })
      const zine = shared
        ? await shared.zine.merge({ title, document, version: 2 }).save()
        : await Zine.create({ userId: author.id, title, document })
      await browserContext.loginAs(admin)
      const page = await visit(route('home'))
      await page.setViewportSize({ width: 375, height: 812 })
      await page.getByRole('button', { name: 'Cuenta', exact: true }).click()
      await page.assertNotExists(page.getByRole('menuitem', { name: 'Moderación', exact: true }))
      await page.getByRole('menuitem', { name: 'Admin', exact: true }).click()
      await page.assertPath(route('admin_zines.index'))
      const imageUrl = route('admin_zine_assets.show', { zine_id: zine.id, sha256 })
      const image = page.waitForResponse(
        (response) => new URL(response.url()).pathname === new URL(imageUrl, page.url()).pathname
      )
      await page.getByRole('link', { name: 'Ver Night garden', exact: true }).click()
      await page.assertVisible(page.getByRole('heading', { name: title, exact: true }))
      await page.assertVisible(page.getByTestId('reader-page-front-cover'))
      const response = await image
      assert.equal(response.status(), 200)
      assert.include(response.headers()['cache-control'], 'no-store')
      await page.getByRole('button', { name: 'Página siguiente', exact: true }).click()
      await page.assertVisible(page.getByTestId('reader-page-p1'))
      await page.goBack()
      await page.assertVisible(page.getByText('Night garden', { exact: true }))
      const editor = await browserContext.request.get(route('zines.edit', { id: zine.id }))
      assert.equal(editor.status(), 404)
    })

  test('keeps owner, title and status filters when paging through drafts', async ({
    visit,
    route,
    browserContext,
  }) => {
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.ensureAdmin())
    const { author } = await setupPublishedZine({ title: 'Weekly news' })
    await seedDraftZinesForUser(author, 21, 'Weekly')
    await browserContext.loginAs(admin)
    const page = await visit(route('admin_users.index'))
    await page.getByRole('link', { name: `Ver fanzines de ${author.email}`, exact: true }).click()
    await page
      .getByRole('searchbox', { name: 'Título o correo que empiece por…', exact: true })
      .fill('Weekly')
    await page.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('draft')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Limpiar', exact: true }))
    await page.getByRole('link', { name: 'Siguiente', exact: true }).click()
    await page.assertVisible(page.getByText('Weekly #1', { exact: true }))
    await page.assertNotExists(page.getByText('Weekly news', { exact: true }))
    await page.assertQueryString({
      userId: String(author.id),
      q: 'Weekly',
      status: 'draft',
      page: '2',
    })
  })

  test('keeps the user search when paging through matching accounts', async ({
    visit,
    route,
    browserContext,
  }) => {
    const admin = await UserFactory.merge({
      fullName: 'Admin',
      email: 'admin@example.org',
    }).create()
    await admin.assignRole(await Role.ensureAdmin())
    await UserFactory.merge(
      Array.from({ length: 21 }, (_, i) => ({
        fullName: `Weekly ${i}`,
        email: `weekly${i}@example.org`,
      }))
    ).createMany(21)
    await browserContext.loginAs(admin)
    const page = await visit(route('admin_users.index'))
    await page.getByRole('searchbox').fill('Weekly')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Limpiar', exact: true }))
    await page.assertVisible(page.getByText('Weekly 20', { exact: true }))
    await page.assertNotExists(page.getByText('Weekly 0', { exact: true }))
    await page.getByRole('link', { name: 'Siguiente', exact: true }).click()
    await page.assertVisible(page.getByText('Weekly 0', { exact: true }))
    await page.assertNotExists(page.getByRole('table').getByText('Admin', { exact: true }))
    await page.assertQueryString({ q: 'Weekly', page: '2' })
  })

  test('recovers a stale directory page without losing the search', async ({
    visit,
    browserContext,
  }) => {
    const admin = await UserFactory.merge({ fullName: 'Directory Reader' }).create()
    await admin.assignRole(await Role.ensureAdmin())
    await browserContext.loginAs(admin)
    const page = await visit(urlFor('admin_users.index', [], { qs: { q: 'Directory', page: 2 } }))
    await page.assertVisible(
      page.getByRole('status').filter({ hasText: 'Esta página ya no está disponible.' })
    )
    await page.getByRole('link', { name: 'Ir a la última página', exact: true }).click()
    await page.assertVisible(page.getByText('Directory Reader', { exact: true }))
    await page.assertQueryString({ q: 'Directory', page: '1' })
  })

  test('keeps directory searches out of the referrer when opening a result in a new tab', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.ensureAdmin())
    await browserContext.loginAs(admin)
    const page = await visit(route('admin_users.index'))
    await page.getByRole('searchbox').fill(admin.email)
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Limpiar', exact: true }))
    const [result] = await Promise.all([
      browserContext.waitForEvent('page', { timeout: 10000 }),
      page
        .getByRole('link', { name: `Ver fanzines de ${admin.email}`, exact: true })
        .click({ modifiers: ['ControlOrMeta'] }),
    ])
    await result.waitForURL((url) => url.pathname === route('admin_zines.index'))
    assert.notInclude(await result.evaluate<string>('document.referrer'), 'q=')
    await result.close()
  })

  test('denies update, delete, and moderate actions to a directory reader', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const reader = await UserFactory.create()
    const role = await Role.create({
      name: 'reader',
      permissions: [permissions.getKey('admin.access')],
    })
    await reader.assignRole(role)
    const { zine, publication } = await setupPublishedZine()
    await browserContext.loginAs(reader)
    const page = await visit(route('admin_users.index'))
    await page.assertVisible(page.getByRole('heading', { name: 'Usuarios', exact: false }))
    await page.assertNotExists(page.getByRole('link', { name: 'Moderación', exact: true }))
    const headers = await getXsrfHeader(browserContext)

    const moderate = await browserContext.request.post(
      urlFor.post('zine_moderations.store', { id: publication.id }).url,
      { headers, data: { action: 'take_down' } }
    )
    assert.equal(moderate.status(), 403)

    const update = await browserContext.request.patch(
      urlFor.patch('zines.update', { id: zine.id }).url,
      {
        headers,
        data: { title: 'Changed title', expectedVersion: zine.version },
      }
    )
    assert.equal(update.status(), 404)

    const destroy = await browserContext.request.delete(
      urlFor.delete('zines.destroy', { id: zine.id }).url,
      { headers }
    )
    assert.equal(destroy.status(), 404)
  })

  test('does not expose a different draft’s image by hash', async ({
    route,
    browserContext,
    assert,
  }) => {
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.ensureAdmin())
    const { author, zine } = await setupPublishedZine()
    const sha256 = 'c'.repeat(64)
    await ZineAsset.create({
      userId: author.id,
      sha256,
      storageKey: 'other.png',
      mimeType: 'image/png',
      bytes: TINY_PNG_BYTES.length,
      naturalWidth: 1,
      naturalHeight: 1,
    })
    await browserContext.loginAs(admin)
    const response = await browserContext.request.get(
      route('admin_zine_assets.show', { zine_id: zine.id, sha256 })
    )
    assert.equal(response.status(), 404)
  })

  test('denies admin directory routes without admin access', async ({
    route,
    browserContext,
    assert,
  }) => {
    const moderator = await UserFactory.create()
    const role = await Role.create({
      name: 'moderator',
      permissions: [permissions.getKey('admin.moderateZines')],
    })
    await moderator.assignRole(role)
    await browserContext.loginAs(moderator)

    const targets = [
      route('admin_users.index'),
      route('admin_zines.index'),
      route('admin_zines.show', { id: 1 }),
      route('admin_zine_assets.show', { zine_id: 1, sha256: 'a'.repeat(64) }),
    ]
    for (const target of targets) {
      const response = await browserContext.request.get(target)
      assert.equal(response.status(), 403, `Expected 403 for ${target}`)
    }
  })
})
