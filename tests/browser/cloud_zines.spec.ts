import { readFileSync } from 'node:fs'
import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import { urlFor } from '@adonisjs/core/services/url_builder'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import PruneZineAssets from '#commands/prune_zine_assets'
import { UserFactory } from '#database/factories/user_factory'
import Role from '#models/role'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import ZinePublication from '#models/zine_publication'
import { Roles } from '#values/roles'
import { grantProAnnual } from '#tests/helpers/entitlement_fixtures'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import { inspectFanzineArchive } from '#tests/helpers/fanzine_inspect'
import { DIGITAL_LANDSCAPE_WIDTH_PT, inspectPdf } from '#tests/helpers/pdf_inspect'
import {
  TINY_PNG_BYTES,
  createAvifBytes,
  createSampleZineDocument,
  getXsrfHeader,
  setupPublishedZine,
} from '#tests/helpers/zine_fixtures'

test.group('Cloud drafts and shareable digital zines', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => limiter.clear(['memory']))

  test('hands off a guest editor draft into a cloud draft after Google sign-in', async ({
    visit,
    route,
    db,
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    useFakeGoogleOAuth({
      user: {
        id: 'google-handoff-1',
        name: 'Zine Maker',
        email: 'maker@example.com',
        emailVerificationState: 'verified',
      },
    })

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.assertVisible(page.getByTestId('editor-cloud-save-btn'))

    // Add real text content so the guest draft has content before signing in
    await page.getByRole('button', { name: 'Text', exact: true }).first().click()
    await page.locator('textarea').fill('Cloud Handoff Zine')

    await page.getByTestId('editor-cloud-save-btn').click()

    // Returns authenticated to editor and saves draft automatically
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertVisible(page.getByTestId('cloud-save-status'))

    const savedZine = await Zine.query().firstOrFail()
    await db.assertModelExists(savedZine)
    assert.include(JSON.stringify(savedZine.document), 'Cloud Handoff Zine')
    if (savedZine.coverKey) {
      fakeDisk.assertExists(savedZine.coverKey)
    }
  })

  test('manages cloud drafts in My Fanzines (create, rename, duplicate, delete)', async ({
    visit,
    route,
    browserContext,
    db,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))
    const user = await UserFactory.create()
    await browserContext.loginAs(user)

    // Empty state first
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.assertVisible(page.getByTestId('zines-empty'))

    // Create a draft via the editor
    const headers = await getXsrfHeader(browserContext)
    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Issue Zero',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Issue Zero' })),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    await page.goto(route('localized.zines.index', { locale: 'en' }))
    await page.assertVisible(page.getByRole('heading', { name: 'Issue Zero', exact: true }))

    // Rename draft
    await page.getByTestId(`zine-menu-${created.data.id}`).click()
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    await page.getByLabel('Fanzine title', { exact: true }).fill('Issue One')
    await page.getByRole('button', { name: 'Save name', exact: true }).click()
    await page.assertVisible(page.getByRole('heading', { name: 'Issue One', exact: true }))

    // Duplicate draft
    await page.getByTestId(`zine-menu-${created.data.id}`).click()
    await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click()
    await page.assertVisible(page.getByRole('heading', { name: 'Issue One (copy)', exact: true }))
    await db.assertCount('zines', 2)

    // Delete original draft
    await page.getByTestId(`zine-menu-${created.data.id}`).click()
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    await page.getByRole('button', { name: 'Delete fanzine', exact: true }).click()
    await db.assertCount('zines', 1)
  })

  test('enforces cross-user isolation, asset deduplication, and optimistic concurrency conflicts', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    const owner = await UserFactory.create()
    const otherUser = await UserFactory.create()

    await browserContext.loginAs(owner)
    await visit(route('localized.zines.index', { locale: 'en' }))
    const ownerHeaders = await getXsrfHeader(browserContext)

    // Upload the same image twice -> deduplicated with same sha256
    const upload1 = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers: ownerHeaders,
      multipart: {
        file: { name: 'pixel.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
      },
    })
    assert.equal(upload1.status(), 200)
    const asset1 = (await upload1.json()) as { data: { id: number; sha256: string } }

    const upload2 = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers: ownerHeaders,
      multipart: {
        file: { name: 'pixel-copy.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
      },
    })
    assert.equal(upload2.status(), 200)
    const asset2 = (await upload2.json()) as { data: { id: number; sha256: string } }
    assert.equal(asset1.data.id, asset2.data.id)
    const stored = await ZineAsset.findOrFail(asset1.data.id)
    fakeDisk.assertExists(stored.storageKey)

    // Save draft referencing uploaded asset
    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers: ownerHeaders,
      data: {
        title: 'Private Zine',
        document: JSON.stringify(
          createSampleZineDocument({ title: 'Private Zine', assetSha256: asset1.data.sha256 })
        ),
      },
    })
    assert.equal(createRes.status(), 200)
    const created = (await createRes.json()) as { data: { id: number; version: number } }
    assert.equal(created.data.version, 1)

    // Update succeeds with expectedVersion=1 -> bumps to 2
    const updateOk = await browserContext.request.patch(
      urlFor.patch('zines.update', { id: created.data.id }).url,
      {
        headers: ownerHeaders,
        data: {
          expectedVersion: 1,
          title: 'Private Zine v2',
          document: JSON.stringify(
            createSampleZineDocument({ title: 'Private Zine v2', assetSha256: asset1.data.sha256 })
          ),
        },
      }
    )
    assert.equal(updateOk.status(), 200)

    // Stale expectedVersion=1 returns 409 Conflict
    const conflictRes = await browserContext.request.patch(
      urlFor.patch('zines.update', { id: created.data.id }).url,
      {
        headers: ownerHeaders,
        data: {
          expectedVersion: 1,
          title: 'Stale Overwrite',
          document: JSON.stringify(createSampleZineDocument({ title: 'Stale Overwrite' })),
        },
      }
    )
    assert.equal(conflictRes.status(), 409)
    const conflictBody = (await conflictRes.json()) as { currentVersion: number }
    assert.equal(conflictBody.currentVersion, 2)

    // Switch to otherUser -> blocked from reading draft, reading asset, or referencing owner's asset
    await browserContext.loginAs(otherUser)
    await visit(route('localized.zines.index', { locale: 'en' }))
    const otherHeaders = await getXsrfHeader(browserContext)

    const stolenEdit = await browserContext.request.get(
      route('zines.edit', { id: created.data.id })
    )
    assert.equal(stolenEdit.status(), 404)

    const stolenAsset = await browserContext.request.get(
      route('zine_draft_assets.show', { zine_id: created.data.id, sha256: asset1.data.sha256 })
    )
    assert.equal(stolenAsset.status(), 404)

    const stolenRef = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers: otherHeaders,
      data: {
        title: 'Stolen Ref',
        document: JSON.stringify(
          createSampleZineDocument({ title: 'Stolen Ref', assetSha256: asset1.data.sha256 })
        ),
      },
    })
    assert.equal(stolenRef.status(), 422)
  })

  test('publishes an unlisted snapshot reader with OG card, Print PDF, and admin takedown', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    await testUtils.db().seed()
    const adminRole = await Role.findByOrFail('name', Roles.ADMIN)

    const author = await UserFactory.merge({ fullName: 'Frida Print' }).create()
    const admin = await UserFactory.merge({ fullName: 'Mod User' }).create()
    await admin.assignRole(adminRole)

    await browserContext.loginAs(author)
    const editorPage = await visit(route('localized.zines.index', { locale: 'en' }))
    const authorHeaders = await getXsrfHeader(browserContext)

    // Create draft
    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers: authorHeaders,
      data: {
        title: 'Riso Dreams',
        locale: 'en',
        document: JSON.stringify(
          createSampleZineDocument({ title: 'Riso Dreams', coverText: 'Published Version 1' })
        ),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    // Open draft in editor and publish via Share modal
    await editorPage.setViewportSize({ width: 1280, height: 800 })
    await editorPage.goto(route('localized.zines.edit', { locale: 'en', id: created.data.id }))
    await editorPage.assertVisible(editorPage.getByTestId('editor-share-btn'))
    await editorPage.getByTestId('editor-share-btn').click()
    await editorPage.getByTestId('publish-zine-btn').click()
    await editorPage.assertVisible(editorPage.getByTestId('share-link-box'))

    const publication = await ZinePublication.findByOrFail('zineId', created.data.id)
    assert.equal(publication.title, 'Riso Dreams')
    assert.isFalse(publication.allowDownloadFanzine)
    if (publication.ogImageKey) {
      fakeDisk.assertExists(publication.ogImageKey)
    }

    // Edit draft after publishing -> published snapshot stays isolated at version 1
    await browserContext.request.patch(urlFor.patch('zines.update', { id: created.data.id }).url, {
      headers: authorHeaders,
      data: {
        expectedVersion: 1,
        title: 'Riso Dreams Draft v2',
        document: JSON.stringify(
          createSampleZineDocument({
            title: 'Riso Dreams Draft v2',
            coverText: 'Unpublished Draft v2',
          })
        ),
      },
    })

    const baseOrigin = new URL(editorPage.url()).origin

    const cacheToken = publication
      .ogImageKey!.split('/')
      .pop()!
      .replace(/\.[^.]+$/, '')

    // Verify public reader headers, English locale, OG image, and noindex as anonymous request
    const anonReaderRes = await fetch(
      `${baseOrigin}${route('published_zines.show', { publicId: publication.publicId })}`
    )
    assert.equal(anonReaderRes.status, 200)
    assert.equal(anonReaderRes.headers.get('x-robots-tag'), 'noindex, nofollow')
    const html = await anonReaderRes.text()
    assert.include(html, 'lang="en"')
    assert.include(html, 'Riso Dreams')
    assert.notInclude(html, 'Riso Dreams Draft v2')
    assert.include(html, `/z/${publication.publicId}/og.png?v=${cacheToken}`)

    const ogRes = await fetch(
      `${baseOrigin}${route('published_zine_og_images', { publicId: publication.publicId })}?v=${cacheToken}`
    )
    assert.equal(ogRes.status, 200)
    assert.equal(ogRes.headers.get('content-type'), 'image/png')
    assert.equal(ogRes.headers.get('cache-control'), 'public, max-age=31536000, immutable')

    // Visit reader in browser: English Print PDF visible, Download .fanzine hidden by default
    await editorPage.goto(route('published_zines.show', { publicId: publication.publicId }))
    await editorPage.assertVisible(editorPage.getByTestId('published-zine-reader'))
    await editorPage.assertVisible(
      editorPage.getByRole('button', { name: 'Print PDF', exact: true })
    )
    await editorPage.assertNotExists(editorPage.getByTestId('reader-download-fanzine-btn'))

    // Non-admin cannot access admin moderation
    const forbiddenAdmin = await browserContext.request.get(route('admin_zine_publications.index'))
    assert.equal(forbiddenAdmin.status(), 403)

    // Admin takes down the publication
    await browserContext.loginAs(admin)
    await editorPage.goto(route('admin_zine_publications.index'))
    await editorPage.assertVisible(editorPage.getByTestId(`moderation-row-${publication.publicId}`))
    await editorPage
      .getByTestId(`moderation-row-${publication.publicId}`)
      .getByRole('button', { name: 'Retirar', exact: true })
      .click()
    await editorPage.assertVisible(
      editorPage
        .getByTestId(`moderation-row-${publication.publicId}`)
        .getByRole('button', { name: 'Restaurar a despublicado', exact: true })
    )

    // Public reader and OG image now return 410 Gone to guests
    const takenDownReader = await fetch(
      `${baseOrigin}${route('published_zines.show', { publicId: publication.publicId })}`
    )
    assert.equal(takenDownReader.status, 410)

    const takenDownOg = await fetch(
      `${baseOrigin}${route('published_zine_og_images', { publicId: publication.publicId })}?v=${cacheToken}`
    )
    assert.equal(takenDownOg.status, 410)

    // Author cannot self-republish a taken-down zine
    await browserContext.loginAs(author)
    await visit(route('localized.zines.index', { locale: 'en' }))
    const authorHeadersAfter = await getXsrfHeader(browserContext)
    const republishRes = await browserContext.request.post(
      urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
      {
        headers: authorHeadersAfter,
        data: { title: 'Trying to bypass' },
      }
    )
    assert.equal(republishRes.status(), 403)
  })

  test('allows readers to remix an opt-in shared zine into the editor', async ({
    visit,
    route,
    browserContext,
    assert,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))

    const author = await UserFactory.merge({ fullName: 'Ada Ink' }).create()
    await browserContext.loginAs(author)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Remixable Zine',
        locale: 'en',
        document: JSON.stringify(
          createSampleZineDocument({ title: 'Remixable Zine', coverText: 'Remix Cover Text' })
        ),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    const publishRes = await browserContext.request.post(
      urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
      {
        headers,
        data: { title: 'Remixable Zine', allowDownloadFanzine: true },
      }
    )
    assert.equal(publishRes.status(), 200)
    const pubJson = (await publishRes.json()) as { data: { publicId: string } }

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(route('published_zines.show', { publicId: pubJson.data.publicId }))
    await page.assertVisible(page.getByTestId('reader-download-fanzine-btn'))
    await page.assertVisible(page.getByTestId('reader-remix-btn'))
    await page.getByTestId('reader-remix-btn').click()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Remixable Zine')
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('initializes reader print options from the published snapshot defaults', async ({
    visit,
    route,
    assert,
  }) => {
    const { publication } = await setupPublishedZine({
      title: 'Printable Zine',
      guides: false,
      safeMargins: true,
    })

    const readerPage = await visit(
      route('published_zines.show', { publicId: publication.publicId })
    )
    await readerPage.getByRole('button', { name: 'Print PDF', exact: true }).click()

    const dialog = readerPage.getByRole('dialog', { name: 'Print options', exact: true })
    await readerPage.assertVisible(dialog)

    const guidesSwitch = dialog.getByRole('switch', { name: 'Cut and fold guides', exact: true })
    const safeMarginSwitch = dialog.getByRole('switch', { name: '5 mm safe margin', exact: true })
    assert.equal(await guidesSwitch.getAttribute('aria-checked'), 'false')
    assert.equal(await safeMarginSwitch.getAttribute('aria-checked'), 'true')
  })

  test('applies the reader print options to the downloaded PDF', async ({
    visit,
    route,
    assert,
  }) => {
    const { publication } = await setupPublishedZine({
      title: 'Printable Zine',
      guides: false,
      safeMargins: true,
    })

    const readerPage = await visit(
      route('published_zines.show', { publicId: publication.publicId })
    )
    await readerPage.getByRole('button', { name: 'Print PDF', exact: true }).click()

    const dialog = readerPage.getByRole('dialog', { name: 'Print options', exact: true })
    await dialog.getByRole('switch', { name: 'Cut and fold guides', exact: true }).click()
    await dialog.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()

    const downloadPromise = readerPage.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Download PDF', exact: true }).click()
    const download = await downloadPromise
    assert.equal(download.suggestedFilename(), 'printable-zine.pdf')

    const downloadPath = await download.path()
    assert.isNotNull(downloadPath)
    const pdf = inspectPdf(downloadPath!)
    assert.equal(pdf.pageCount, 1)
    assert.equal(pdf.pages[0].orientation, 'landscape')
    assert.closeTo(pdf.pages[0].images[0].xPt, 0, 0.5)
    assert.closeTo(pdf.pages[0].images[0].widthPt, DIGITAL_LANDSCAPE_WIDTH_PT, 0.5)
    const pdfRaw = readFileSync(downloadPath!, 'latin1')
    assert.match(pdfRaw, /\[\s*[\d.]+\s+[\d.]+\s*\]\s+0\.?\s+d/)
    assert.include(pdfRaw, '0.64 0.21 0.17 RG')
  })

  test('closes the print options dialog and notifies after downloading the PDF', async ({
    visit,
    route,
  }) => {
    const { publication } = await setupPublishedZine({ title: 'Printable Zine' })

    const readerPage = await visit(
      route('published_zines.show', { publicId: publication.publicId })
    )
    await readerPage.getByRole('button', { name: 'Print PDF', exact: true }).click()

    const dialog = readerPage.getByRole('dialog', { name: 'Print options', exact: true })
    const downloadPromise = readerPage.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Download PDF', exact: true }).click()
    await downloadPromise

    await readerPage.assertNotExists(dialog)
    await readerPage.assertVisible(readerPage.getByText('Print PDF downloaded', { exact: true }))
  })

  test('exposes Share in the File menu on mobile viewports', async ({
    visit,
    route,
    browserContext,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))

    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Mobile Zine',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Mobile Zine' })),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(route('localized.zines.edit', { locale: 'en', id: created.data.id }))
    await page.getByTestId('editor-file-menu').click()
    await page.assertVisible(page.getByRole('menuitem', { name: 'Share', exact: true }))
  })

  test('reloads the latest draft version from the conflict modal', async ({
    visit,
    route,
    browserContext,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))

    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Conflict Zine v1',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Conflict Zine v1' })),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(route('localized.zines.edit', { locale: 'en', id: created.data.id }))
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Conflict Zine v1')

    await browserContext.request.patch(urlFor.patch('zines.update', { id: created.data.id }).url, {
      headers,
      data: {
        expectedVersion: 1,
        title: 'Updated Elsewhere v2',
        document: JSON.stringify(createSampleZineDocument({ title: 'Updated Elsewhere v2' })),
      },
    })

    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'Save now', exact: true }).click()
    await page.assertVisible(
      page.getByRole('button', { name: 'Reload latest version', exact: true })
    )
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertText(page.getByTestId('cloud-save-status'), 'Conflict')
    await page.getByRole('button', { name: 'Resolve conflict', exact: true }).click()
    await page.getByRole('button', { name: 'Reload latest version', exact: true }).click()
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Updated Elsewhere v2')
  })

  test('prevents recovering a private draft via browser back navigation after logout', async ({
    visit,
    route,
    browserContext,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))

    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Secret Private Draft',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Secret Private Draft' })),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(route('localized.zines.edit', { locale: 'en', id: created.data.id }))
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Secret Private Draft')

    await page.goto(route('localized.zines.index', { locale: 'en' }))
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))

    await page.goBack()
    await page.assertNotExists(page.getByTestId('editor-title-input'))
    await page.assertNotVisible(page.getByText('Secret Private Draft', { exact: true }))
  })

  test('renders Pro quota on My Fanzines and prevents recovering it via browser back after logout', async ({
    visit,
    route,
    browserContext,
  }) => {
    const subscriber = await UserFactory.create()
    await grantProAnnual(subscriber)
    await browserContext.initiateSession({ domain: process.env.HOST })
    await browserContext.loginAs(subscriber)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const count = page.getByRole('meter', { name: 'Fanzines', exact: true })
    const storage = page.getByRole('meter', { name: 'Storage', exact: true })
    await page.assertTextContains(count, '0 / 200')
    await page.assertTextContains(storage, '0B / 1GB')

    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))

    await page.goBack()
    await page.assertNotVisible(count)
    await page.assertNotVisible(storage)
  })

  test('serves only snapshot assets and cover publicly and returns 410 after takedown', async ({
    visit,
    route,
    browserContext,
    assert,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))
    await testUtils.db().seed()

    const adminRole = await Role.findByOrFail('name', Roles.ADMIN)
    const author = await UserFactory.create()
    const admin = await UserFactory.create()
    await admin.assignRole(adminRole)

    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)
    const secondPng = readFileSync(app.makePath('tests/fixtures/blue-600x300.png'))

    const attachedUpload = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: { name: 'attached.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
      },
    })
    const attached = (await attachedUpload.json()) as { data: { sha256: string } }

    const unattachedUpload = await browserContext.request.post(
      urlFor.post('zine_assets.store').url,
      {
        headers,
        multipart: {
          file: { name: 'unattached.png', mimeType: 'image/png', buffer: secondPng },
        },
      }
    )
    const unattached = (await unattachedUpload.json()) as { data: { sha256: string } }

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Asset Scoped Zine',
        locale: 'en',
        document: JSON.stringify(
          createSampleZineDocument({
            title: 'Asset Scoped Zine',
            assetSha256: attached.data.sha256,
          })
        ),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    const publishRes = await browserContext.request.post(
      urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
      {
        headers,
        multipart: {
          title: 'Asset Scoped Zine',
          cover: { name: 'cover.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
        },
      }
    )
    assert.equal(publishRes.status(), 200)
    const pub = (await publishRes.json()) as { data: { id: number; publicId: string } }
    const baseOrigin = new URL(page.url()).origin

    const okAsset = await fetch(
      `${baseOrigin}${route('published_zine_assets.show', { publicId: pub.data.publicId, sha256: attached.data.sha256 })}`
    )
    assert.equal(okAsset.status, 200)

    const missingUnattached = await fetch(
      `${baseOrigin}${route('published_zine_assets.show', { publicId: pub.data.publicId, sha256: unattached.data.sha256 })}`
    )
    assert.equal(missingUnattached.status, 404)

    const okCover = await fetch(
      `${baseOrigin}${route('published_zine_covers.show', { publicId: pub.data.publicId })}`
    )
    assert.equal(okCover.status, 200)

    // Admin takes down publication -> asset & cover both return 410
    await browserContext.loginAs(admin)
    await visit(route('admin_zine_publications.index'))
    const adminHeaders = await getXsrfHeader(browserContext)
    await browserContext.request.post(
      urlFor.post('zine_moderations.store', { id: pub.data.id }).url,
      {
        headers: adminHeaders,
        data: { action: 'take_down', reason: 'Policy violation' },
      }
    )

    const takenDownAsset = await fetch(
      `${baseOrigin}${route('published_zine_assets.show', { publicId: pub.data.publicId, sha256: attached.data.sha256 })}`
    )
    assert.equal(takenDownAsset.status, 410)

    const takenDownCover = await fetch(
      `${baseOrigin}${route('published_zine_covers.show', { publicId: pub.data.publicId })}`
    )
    assert.equal(takenDownCover.status, 410)
  })

  test('blocks guest access when unpublished and keeps restored publications unpublished', async ({
    visit,
    route,
    browserContext,
    assert,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))
    await testUtils.db().seed()

    const adminRole = await Role.findByOrFail('name', Roles.ADMIN)
    const author = await UserFactory.create()
    const admin = await UserFactory.create()
    await admin.assignRole(adminRole)

    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const authorHeaders = await getXsrfHeader(browserContext)
    const baseOrigin = new URL(page.url()).origin

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers: authorHeaders,
      data: {
        title: 'Toggle Live Zine',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Toggle Live Zine' })),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    const publishRes = await browserContext.request.post(
      urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
      { headers: authorHeaders, data: { title: 'Toggle Live Zine' } }
    )
    const pub = (await publishRes.json()) as { data: { id: number; publicId: string } }

    const unpublishRes = await browserContext.request.delete(
      urlFor.delete('zine_publications.destroy', { zine_id: created.data.id }).url,
      { headers: authorHeaders }
    )
    assert.equal(unpublishRes.status(), 200)

    const guestAfterUnpublish = await fetch(
      `${baseOrigin}${route('published_zines.show', { publicId: pub.data.publicId })}`
    )
    assert.equal(guestAfterUnpublish.status, 404)

    // Republish, admin takes down, then admin restores -> restored publication stays unpublished (404 to guests)
    await browserContext.request.post(
      urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
      { headers: authorHeaders, data: { title: 'Toggle Live Zine' } }
    )

    await browserContext.loginAs(admin)
    await visit(route('admin_zine_publications.index'))
    const adminHeaders = await getXsrfHeader(browserContext)
    await browserContext.request.post(
      urlFor.post('zine_moderations.store', { id: pub.data.id }).url,
      { headers: adminHeaders, data: { action: 'take_down' } }
    )
    await browserContext.request.post(
      urlFor.post('zine_moderations.store', { id: pub.data.id }).url,
      { headers: adminHeaders, data: { action: 'restore' } }
    )

    const guestAfterRestore = await fetch(
      `${baseOrigin}${route('published_zines.show', { publicId: pub.data.publicId })}`
    )
    assert.equal(guestAfterRestore.status, 404)
  })

  test('republishes an edited draft snapshot and serves its updated assets', async ({
    visit,
    route,
    browserContext,
    assert,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))

    const author = await UserFactory.create()
    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)
    const baseOrigin = new URL(page.url()).origin
    const secondPng = readFileSync(app.makePath('tests/fixtures/blue-600x300.png'))

    const asset1Res = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: { name: 'a.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
      },
    })
    const asset1 = (await asset1Res.json()) as { data: { sha256: string } }

    const asset2Res = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: { name: 'b.png', mimeType: 'image/png', buffer: secondPng },
      },
    })
    const asset2 = (await asset2Res.json()) as { data: { sha256: string } }

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Republish Zine v1',
        locale: 'en',
        document: JSON.stringify(
          createSampleZineDocument({ title: 'Republish Zine v1', assetSha256: asset1.data.sha256 })
        ),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    const pub1Res = await browserContext.request.post(
      urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
      { headers, data: { title: 'Republish Zine v1' } }
    )
    const pub1 = (await pub1Res.json()) as { data: { publicId: string } }

    await browserContext.request.patch(urlFor.patch('zines.update', { id: created.data.id }).url, {
      headers,
      data: {
        expectedVersion: 1,
        title: 'Republish Zine v2',
        document: JSON.stringify(
          createSampleZineDocument({ title: 'Republish Zine v2', assetSha256: asset2.data.sha256 })
        ),
      },
    })

    const pub2Res = await browserContext.request.post(
      urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
      { headers, data: { title: 'Republish Zine v2' } }
    )
    assert.equal(pub2Res.status(), 200)

    const readerRes = await fetch(
      `${baseOrigin}${route('published_zines.show', { publicId: pub1.data.publicId })}`
    )
    assert.include(await readerRes.text(), 'Republish Zine v2')

    const v2AssetRes = await fetch(
      `${baseOrigin}${route('published_zine_assets.show', { publicId: pub1.data.publicId, sha256: asset2.data.sha256 })}`
    )
    assert.equal(v2AssetRes.status, 200)

    const oldAssetRes = await fetch(
      `${baseOrigin}${route('published_zine_assets.show', { publicId: pub1.data.publicId, sha256: asset1.data.sha256 })}`
    )
    assert.equal(oldAssetRes.status, 404)
  })

  test('changes cover and OG image cache URLs when republishing the same draft version with new images', async ({
    visit,
    route,
    browserContext,
    assert,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))

    const author = await UserFactory.create()
    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)
    const baseOrigin = new URL(page.url()).origin
    const secondPng = readFileSync(app.makePath('tests/fixtures/blue-600x300.png'))

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Cache Token Zine',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Cache Token Zine' })),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    const pub1Res = await browserContext.request.post(
      urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
      {
        headers,
        multipart: {
          title: 'Cache Token Zine',
          cover: { name: 'cover1.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
          ogImage: { name: 'og1.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
        },
      }
    )
    const pub1 = (await pub1Res.json()) as {
      data: { coverUrl: string; ogImageUrl: string; publishedVersion: number }
    }

    const pub2Res = await browserContext.request.post(
      urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
      {
        headers,
        multipart: {
          title: 'Cache Token Zine Renamed',
          cover: { name: 'cover2.png', mimeType: 'image/png', buffer: secondPng },
          ogImage: { name: 'og2.png', mimeType: 'image/png', buffer: secondPng },
        },
      }
    )
    const pub2 = (await pub2Res.json()) as {
      data: { coverUrl: string; ogImageUrl: string; publishedVersion: number }
    }

    assert.equal(pub2.data.publishedVersion, pub1.data.publishedVersion)
    assert.notEqual(pub2.data.coverUrl, pub1.data.coverUrl)
    assert.notEqual(pub2.data.ogImageUrl, pub1.data.ogImageUrl)

    const fetchedCover = await fetch(`${baseOrigin}${pub2.data.coverUrl}`)
    assert.equal(fetchedCover.status, 200)
    assert.equal(fetchedCover.headers.get('cache-control'), 'public, max-age=31536000, immutable')
    assert.equal(new Uint8Array(await fetchedCover.arrayBuffer()).byteLength, secondPng.byteLength)

    const ogParsed = new URL(pub2.data.ogImageUrl)
    const fetchedOg = await fetch(`${baseOrigin}${ogParsed.pathname}${ogParsed.search}`)
    assert.equal(fetchedOg.status, 200)
    assert.equal(fetchedOg.headers.get('cache-control'), 'public, max-age=31536000, immutable')
    assert.equal(new Uint8Array(await fetchedOg.arrayBuffer()).byteLength, secondPng.byteLength)
  })

  test('accepts a valid AVIF image upload through the asset route', async ({
    visit,
    route,
    browserContext,
    assert,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))

    const author = await UserFactory.create()
    await browserContext.loginAs(author)
    await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)

    const uploadRes = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: {
          name: 'sample.avif',
          mimeType: 'image/avif',
          buffer: createAvifBytes({ width: 64, height: 32 }),
        },
      },
    })
    assert.equal(uploadRes.status(), 200)
    const body = (await uploadRes.json()) as {
      data: { mimeType: string; naturalWidth: number; naturalHeight: number }
    }
    assert.equal(body.data.mimeType, 'image/avif')
    assert.equal(body.data.naturalWidth, 64)
    assert.equal(body.data.naturalHeight, 32)
  })

  test('rejects an oversized AVIF image upload through the asset route', async ({
    visit,
    route,
    browserContext,
    assert,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))

    const author = await UserFactory.create()
    await browserContext.loginAs(author)
    await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)

    const uploadRes = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: {
          name: 'bomb.avif',
          mimeType: 'image/avif',
          buffer: createAvifBytes({ width: 12000, height: 12000 }),
        },
      },
    })
    assert.equal(uploadRes.status(), 422)
  })

  test('searches the moderation list by title prefix, exact publicId, and literal wildcard', async ({
    visit,
    route,
    browserContext,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))
    await testUtils.db().seed()

    const adminRole = await Role.findByOrFail('name', Roles.ADMIN)
    const author = await UserFactory.create()
    const admin = await UserFactory.create()
    await admin.assignRole(adminRole)

    await browserContext.loginAs(author)
    await visit(route('localized.zines.index', { locale: 'en' }))
    const authorHeaders = await getXsrfHeader(browserContext)

    const publishTitle = async (title: string) => {
      const createdRes = await browserContext.request.post(urlFor.post('zines.store').url, {
        headers: authorHeaders,
        data: {
          title,
          locale: 'en',
          document: JSON.stringify(createSampleZineDocument({ title })),
        },
      })
      const created = (await createdRes.json()) as { data: { id: number } }
      const pubRes = await browserContext.request.post(
        urlFor.post('zine_publications.store', { zine_id: created.data.id }).url,
        { headers: authorHeaders, data: { title } }
      )
      return ((await pubRes.json()) as { data: { publicId: string } }).data.publicId
    }

    const punkId = await publishTitle('100% Punk')
    const nightsId = await publishTitle('1000 Nights')
    const risoId = await publishTitle('Riso Club')

    await browserContext.loginAs(admin)
    const adminPage = await visit(route('admin_zine_publications.index'))

    // Title prefix search
    await adminPage.goto(`${route('admin_zine_publications.index')}?q=Riso`)
    await adminPage.assertVisible(adminPage.getByTestId(`moderation-row-${risoId}`))
    await adminPage.assertNotExists(adminPage.getByTestId(`moderation-row-${punkId}`))

    // Exact publicId search
    await adminPage.goto(`${route('admin_zine_publications.index')}?q=${nightsId}`)
    await adminPage.assertVisible(adminPage.getByTestId(`moderation-row-${nightsId}`))
    await adminPage.assertNotExists(adminPage.getByTestId(`moderation-row-${risoId}`))

    // Literal '%' wildcard search matches '100% Punk' without matching '1000 Nights'
    await adminPage.goto(
      `${route('admin_zine_publications.index')}?q=${encodeURIComponent('100%')}`
    )
    await adminPage.assertVisible(adminPage.getByTestId(`moderation-row-${punkId}`))
    await adminPage.assertNotExists(adminPage.getByTestId(`moderation-row-${nightsId}`))
  })

  test('persists canonical server-verified asset metadata when saving a draft', async ({
    visit,
    route,
    browserContext,
    assert,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))

    const author = await UserFactory.create()
    await browserContext.loginAs(author)
    await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)
    const bluePng = readFileSync(app.makePath('tests/fixtures/blue-600x300.png'))

    const uploadRes = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: { name: 'blue-600x300.png', mimeType: 'image/png', buffer: bluePng },
      },
    })
    assert.equal(uploadRes.status(), 200)
    const uploaded = (await uploadRes.json()) as { data: { sha256: string } }

    // Tamper with asset metadata in the client payload (wrong bytes/dimensions and path traversal in fileName)
    const doc = createSampleZineDocument({
      title: 'Metadata Check',
      assetSha256: uploaded.data.sha256,
    })
    doc.assets[uploaded.data.sha256] = {
      id: uploaded.data.sha256,
      path: `assets/${uploaded.data.sha256}.png`,
      mimeType: 'image/png',
      bytes: 999_999,
      naturalWidth: 1,
      naturalHeight: 1,
      fileName: '../../secret/photo.png',
    }

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Metadata Check',
        document: JSON.stringify(doc),
      },
    })
    assert.equal(createRes.status(), 200)
    const created = (await createRes.json()) as { data: { id: number } }

    const saved = await Zine.findOrFail(created.data.id)
    const record = saved.document.assets[uploaded.data.sha256]
    assert.equal(record.mimeType, 'image/png')
    assert.equal(record.bytes, bluePng.byteLength)
    assert.equal(record.naturalWidth, 600)
    assert.equal(record.naturalHeight, 300)
    assert.equal(record.fileName, 'photo.png')
  })

  test('preserves a re-uploaded old orphan asset during pruning', async ({
    visit,
    route,
    browserContext,
    assert,
    db,
  }) => {
    using fakeDisk = drive.fake('fs')
    const author = await UserFactory.create()
    await browserContext.loginAs(author)
    await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)

    // Upload once, then age the asset to 48 hours old while unreferenced
    const firstUpload = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: { name: 'pixel.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
      },
    })
    const assetJson = (await firstUpload.json()) as { data: { id: number; sha256: string } }
    await ZineAsset.query()
      .where('id', assetJson.data.id)
      .update({ created_at: DateTime.now().minus({ hours: 48 }).toSQL() })

    // Re-upload identical bytes -> refreshes grace window
    const reupload = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: { name: 'pixel.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
      },
    })
    assert.equal(reupload.status(), 200)

    ace.ui.switchMode('raw')
    try {
      const command = await ace.create(PruneZineAssets, ['--grace-hours=24', '--json'])
      await command.exec()
      command.assertSucceeded()
    } finally {
      ace.ui.switchMode('normal')
    }

    const asset = await ZineAsset.findOrFail(assetJson.data.id)
    await db.assertModelExists(asset)
    fakeDisk.assertExists(asset.storageKey)
  })

  test('starts a blank editor when clicking New fanzine after opening a saved project', async ({
    visit,
    route,
    browserContext,
  }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    const headers = await getXsrfHeader(browserContext)

    await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Saved Project One',
        locale: 'en',
        document: JSON.stringify(
          createSampleZineDocument({ title: 'Saved Project One', coverText: 'Previous Zine Cover' })
        ),
      },
    })

    await page.reload()
    await page
      .getByRole('heading', { name: 'Saved Project One', exact: true })
      .getByRole('link')
      .click()
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Saved Project One')
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByTestId('cloud-save-status'))

    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await page.assertPath(route('localized.zines.index', { locale: 'en' }))

    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Use a template', exact: true }))
    await page.assertNotExists(page.getByTestId('cloud-save-status'))
  })

  test('starts a blank editor when clicking New fanzine after saving a newly created fanzine', async ({
    visit,
    route,
    browserContext,
  }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })

    await page.getByTestId('editor-title-input').fill('Freshly Saved')
    await page.getByRole('button', { name: 'Text', exact: true }).first().click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await textInput.fill('Cover Line')
    await textInput.press('Control+Enter')
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertVisible(page.getByTestId('cloud-save-status'))

    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await page.assertPath(route('localized.zines.index', { locale: 'en' }))

    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Use a template', exact: true }))
    await page.assertNotExists(page.getByTestId('cloud-save-status'))
  })

  test('clears an in-progress fanzine when logging out and opening a new fanzine', async ({
    visit,
    route,
    browserContext,
  }) => {
    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })

    await page.getByRole('button', { name: 'Text', exact: true }).first().click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await textInput.fill('Signed-in Draft')
    await textInput.press('Control+Enter')
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await page.assertPath(route('localized.zines.index', { locale: 'en' }))

    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertPath(route('localized.home', { locale: 'en' }))
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))

    await page.getByRole('link', { name: 'Make my zine', exact: true }).click()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Use a template', exact: true }))
  })

  test('reloads a newly saved fanzine when navigating back via browser history', async ({
    visit,
    route,
    browserContext,
  }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })

    await page.getByTestId('editor-title-input').fill('Back History Zine')
    await page.getByRole('button', { name: 'Text', exact: true }).first().click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await textInput.fill('Cover Line')
    await textInput.press('Control+Enter')
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertVisible(page.getByTestId('cloud-save-status'))

    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await page.assertPath(route('localized.zines.index', { locale: 'en' }))

    await page.goBack()
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Back History Zine')
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByTestId('cloud-save-status'))
  })

  test('ignores a late cloud save response after navigating to New fanzine', async ({
    visit,
    route,
    browserContext,
    assert,
    db,
  }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    const headers = await getXsrfHeader(browserContext)

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Slow Save Zine',
        locale: 'en',
        document: JSON.stringify(
          createSampleZineDocument({ title: 'Slow Save Zine', coverText: 'Keep This Cover' })
        ),
      },
    })
    const created = (await createRes.json()) as { data: { id: number } }

    await page.reload()
    await page
      .getByRole('heading', { name: 'Slow Save Zine', exact: true })
      .getByRole('link')
      .click()
    await page.assertPath(route('localized.zines.edit', { locale: 'en', id: created.data.id }))
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Slow Save Zine')

    let patchCount = 0
    let markPatchIntercepted!: () => void
    const patchIntercepted = new Promise<void>((resolve) => {
      markPatchIntercepted = resolve
    })
    let releasePatch!: () => void
    const allowPatch = new Promise<void>((resolve) => {
      releasePatch = resolve
    })

    await page.route(`**/zines/${created.data.id}`, async (interceptedRoute) => {
      if (interceptedRoute.request().method() !== 'PATCH') {
        await interceptedRoute.continue()
        return
      }

      patchCount += 1
      markPatchIntercepted()
      await allowPatch
      await interceptedRoute.continue()
    })

    const patchResponsePromise = page.waitForResponse(
      (res) => res.url().endsWith(`/zines/${created.data.id}`) && res.request().method() === 'PATCH'
    )

    await page.getByTestId('editor-title-input').fill('Slow Save Zine v2')
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'Save now', exact: true }).click()
    await patchIntercepted
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saving…')

    page.once('dialog', (dialog) => dialog.accept())
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await page.assertPath(route('localized.zines.index', { locale: 'en' }))

    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await page.assertPath(route('localized.editor', { locale: 'en' }))

    releasePatch()
    const patchResponse = await patchResponsePromise
    assert.equal(patchResponse.status(), 200)
    await patchResponse.finished()

    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Use a template', exact: true }))
    await page.assertNotExists(page.getByTestId('cloud-save-status'))

    // Save in the new editor to prove the late response finished without re-attaching the old draft
    const createNewResponsePromise = page.waitForResponse(
      (res) => res.url().endsWith('/zines') && res.request().method() === 'POST'
    )
    await page.getByTestId('editor-title-input').fill('Brand New Zine')
    await page.getByTestId('editor-cloud-save-btn').click()
    const createNewResponse = await createNewResponsePromise
    assert.equal(createNewResponse.status(), 200)
    const createdNew = (await createNewResponse.json()) as { data: { id: number } }
    assert.notEqual(createdNew.data.id, created.data.id)
    await page.assertPath(route('localized.zines.edit', { locale: 'en', id: createdNew.data.id }))

    await db.assertCount('zines', 2)
    const savedZine = await Zine.findOrFail(created.data.id)
    assert.equal(patchCount, 1)
    assert.equal(savedZine.title, 'Slow Save Zine v2')
    assert.include(JSON.stringify(savedZine.document), 'Keep This Cover')
  })

  test('omits marketing JSON-LD and emits noindex on private {label} page')
    .with([
      { label: 'cloud drafts library', kind: 'zines.index' as const },
      { label: 'cloud draft editor', kind: 'zines.edit' as const },
      { label: 'admin moderation', kind: 'admin_zine_publications.index' as const },
    ])
    .run(async ({ visit, route, browserContext, assert }, { kind }) => {
      await testUtils.db().seed()
      const adminRole = await Role.findByOrFail('name', Roles.ADMIN)
      const user = await UserFactory.create()
      await user.assignRole(adminRole)

      const zine = await Zine.create({
        userId: user.id,
        title: 'Private Draft',
        locale: 'en',
        document: createSampleZineDocument({ title: 'Private Draft' }),
        version: 1,
      })

      const target = kind === 'zines.edit' ? route('zines.edit', { id: zine.id }) : route(kind)

      await browserContext.loginAs(user)

      const response = await browserContext.request.get(target)
      assert.equal(response.status(), 200)
      assert.equal(response.headers()['x-robots-tag'], 'noindex, nofollow')
      const html = await response.text()
      assert.notInclude(html, 'id="fanzines-jsonld"')
      assert.notInclude(html, 'id="fanzines-graph-jsonld"')

      const page = await visit(target)
      await page.assertNotExists('#fanzines-jsonld')
      await page.assertNotExists('#fanzines-graph-jsonld')
      const robotsMeta = await page.locator('meta[name="robots"]').getAttribute('content')
      assert.equal(robotsMeta, 'noindex, nofollow')
      if (kind === 'zines.edit') {
        await page.assertTitle('Private Draft | Fanzines')
      }
    })

  test(
    'omits marketing JSON-LD and uses localized PNG fallback OG image on {locale} unlisted reader pages'
  )
    .with([
      {
        locale: 'es' as const,
        publicId: 'pubSEOcheckEs1',
        expectedOgPath: '/images/og-fanzines.png',
      },
      {
        locale: 'en' as const,
        publicId: 'pubSEOcheckEn1',
        expectedOgPath: '/images/og-fanzines-en.png',
      },
    ])
    .run(async ({ visit, route, browserContext, assert }, { locale, publicId, expectedOgPath }) => {
      const user = await UserFactory.create()
      const zine = await Zine.create({
        userId: user.id,
        title: 'Unlisted Reader Zine',
        locale,
        document: createSampleZineDocument({ title: 'Unlisted Reader Zine' }),
        version: 1,
      })

      const publication = await ZinePublication.create({
        zineId: zine.id,
        userId: user.id,
        publicId,
        title: 'Unlisted Reader Zine',
        locale,
        document: createSampleZineDocument({ title: 'Unlisted Reader Zine' }),
        ogImageKey: null,
        publishedVersion: 1,
        publishedAt: DateTime.now(),
      })

      const readerPath = route('published_zines.show', { publicId: publication.publicId })
      const readerResponse = await browserContext.request.get(readerPath)
      assert.equal(readerResponse.status(), 200)
      assert.equal(readerResponse.headers()['x-robots-tag'], 'noindex, nofollow')
      const readerHtml = await readerResponse.text()
      assert.notInclude(readerHtml, 'id="fanzines-jsonld"')
      assert.notInclude(readerHtml, 'id="fanzines-graph-jsonld"')
      assert.include(readerHtml, expectedOgPath)
      assert.notInclude(readerHtml, 'og-fanzines.webp')

      const page = await visit(readerPath)
      await page.assertNotExists('#fanzines-jsonld')
      await page.assertNotExists('#fanzines-graph-jsonld')
      const robotsMeta = await page.locator('meta[name="robots"]').getAttribute('content')
      assert.equal(robotsMeta, 'noindex, nofollow')

      const ogImageMeta = await page.locator('meta[property="og:image"]').getAttribute('content')
      const ogImageTypeMeta = await page
        .locator('meta[property="og:image:type"]')
        .getAttribute('content')
      const twitterImageMeta = await page
        .locator('meta[name="twitter:image"]')
        .getAttribute('content')

      assert.isTrue(
        ogImageMeta?.endsWith(expectedOgPath),
        `Expected og:image to end with ${expectedOgPath}, got ${ogImageMeta}`
      )
      assert.equal(ogImageTypeMeta, 'image/png')
      assert.equal(twitterImageMeta, ogImageMeta)
    })

  test('rewrites draft asset URLs on save as copy so exports survive deleting the original', async ({
    visit,
    route,
    browserContext,
    db,
    assert,
  }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)

    const uploadRes = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: { name: 'cover.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
      },
    })
    assert.equal(uploadRes.status(), 200)
    const uploaded = (await uploadRes.json()) as { data: { sha256: string } }

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Original Photo Zine',
        locale: 'en',
        document: JSON.stringify(
          createSampleZineDocument({
            title: 'Original Photo Zine',
            assetSha256: uploaded.data.sha256,
          })
        ),
      },
    })
    assert.equal(createRes.status(), 200)
    const original = (await createRes.json()) as { data: { id: number } }

    const page = await visit(route('localized.zines.edit', { locale: 'en', id: original.data.id }))
    await page.setViewportSize({ width: 1280, height: 800 })
    const status = page.getByTestId('cloud-save-status')
    const undo = page.getByRole('button', { name: 'Undo', exact: true })
    await page.assertText(status, 'Saved')
    await page.assertDisabled(undo)

    const copyResponsePromise = page.waitForResponse(
      (res) => res.url().endsWith('/zines') && res.request().method() === 'POST'
    )
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'Save as new copy', exact: true }).click()

    const copyResponse = await copyResponsePromise
    assert.equal(copyResponse.status(), 200)
    const copied = (await copyResponse.json()) as { data: { id: number } }
    assert.notEqual(copied.data.id, original.data.id)

    await page.assertPath(route('localized.zines.edit', { locale: 'en', id: copied.data.id }))
    await page.assertVisible(page.getByText('Cloud version created', { exact: true }))
    await page.assertText(status, 'Saved')
    await page.assertDisabled(undo)

    const deleteRes = await browserContext.request.delete(
      urlFor.delete('zines.destroy', { id: original.data.id }).url,
      { headers }
    )
    assert.isBelow(deleteRes.status(), 400)
    await db.assertMissing('zines', { id: original.data.id })

    await page.getByTestId('editor-file-menu').click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click(),
    ])
    const downloadPath = await download.path()
    assert.isNotNull(downloadPath)
    const archive = inspectFanzineArchive(downloadPath!)
    assert.lengthOf(archive.assetPaths, 1)
    assert.isTrue(archive.allHashesValid)

    await page.assertText(status, 'Saved')
    const copiedRecord = await Zine.findOrFail(copied.data.id)
    assert.equal(copiedRecord.version, 1)
  })

  test('rewrites history snapshot asset URLs on save as copy so undo survives deleting the original', async ({
    visit,
    route,
    browserContext,
    db,
    assert,
  }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const author = await UserFactory.create()
    await browserContext.loginAs(author)

    await visit(route('localized.zines.index', { locale: 'en' }))
    const headers = await getXsrfHeader(browserContext)

    const uploadRes = await browserContext.request.post(urlFor.post('zine_assets.store').url, {
      headers,
      multipart: {
        file: { name: 'cover.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES },
      },
    })
    assert.equal(uploadRes.status(), 200)
    const uploaded = (await uploadRes.json()) as { data: { sha256: string } }

    const createRes = await browserContext.request.post(urlFor.post('zines.store').url, {
      headers,
      data: {
        title: 'Original History Zine',
        locale: 'en',
        document: JSON.stringify(
          createSampleZineDocument({
            title: 'Original History Zine',
            assetSha256: uploaded.data.sha256,
          })
        ),
      },
    })
    assert.equal(createRes.status(), 200)
    const original = (await createRes.json()) as { data: { id: number } }

    const page = await visit(route('localized.zines.edit', { locale: 'en', id: original.data.id }))
    await page.setViewportSize({ width: 1280, height: 800 })
    const status = page.getByTestId('cloud-save-status')
    const undo = page.getByRole('button', { name: 'Undo', exact: true })
    await page.assertText(status, 'Saved')
    await page.assertDisabled(undo)

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
    await page.assertNotDisabled(undo)

    const copyResponsePromise = page.waitForResponse(
      (res) => res.url().endsWith('/zines') && res.request().method() === 'POST'
    )
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'Save as new copy', exact: true }).click()

    const copyResponse = await copyResponsePromise
    assert.equal(copyResponse.status(), 200)
    const copied = (await copyResponse.json()) as { data: { id: number } }
    assert.notEqual(copied.data.id, original.data.id)

    await page.assertPath(route('localized.zines.edit', { locale: 'en', id: copied.data.id }))
    await page.assertText(status, 'Saved')
    await page.assertNotDisabled(undo)

    const deleteRes = await browserContext.request.delete(
      urlFor.delete('zines.destroy', { id: original.data.id }).url,
      { headers }
    )
    assert.isBelow(deleteRes.status(), 400)
    await db.assertMissing('zines', { id: original.data.id })

    await undo.click()
    await page.assertDisabled(undo)
    await page.assertText(status, 'Saved')

    await page.getByTestId('editor-file-menu').click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click(),
    ])
    const downloadPath = await download.path()
    assert.isNotNull(downloadPath)
    const archive = inspectFanzineArchive(downloadPath!)
    assert.lengthOf(archive.assetPaths, 1)
    assert.isTrue(archive.allHashesValid)
  })
})
