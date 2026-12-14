import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { UserFactory } from '#database/factories/user_factory'
import {
  grantProAnnual,
  seedAssetsSummingToBytes,
  seedDraftZinesForUser,
} from '#tests/helpers/entitlement_fixtures'
import { captureBrowserAnalytics } from '#tests/helpers/browser_analytics'
import { openSavedDraft, openFailedDraft } from '#tests/helpers/cloud_editor'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import { inspectFanzineArchive } from '#tests/helpers/fanzine_inspect'
import { PRO_MAX_ASSET_BYTES_PER_USER } from '#values/zine_limits'

test.group('Cloud autosave recovery', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  // WebKit rejects the default cookie domain when it includes the test server port.
  group.each.setup(async ({ context }) => {
    // Keep requests in the browser so network interruptions reach the editor.
    await context.browserContext.route('**/sw.js*', (request) => request.abort())
    await context.browserContext.initiateSession({ domain: process.env.HOST })
  })
  group.each.teardown(() => limiter.clear(['memory']))

  test('keeps edits after session expiry and waits for an explicit retry', async (ctx) => {
    const { received } = await captureBrowserAnalytics(ctx.browserContext)
    const { page, title, status, editorPath } = await openSavedDraft(ctx)
    let attempts = 0
    await page.route('**/zines/*', (route) => {
      attempts++
      if (attempts === 1) return route.fulfill({ status: 401 })
      return route.continue()
    })
    await title.fill('Unsaved edit')
    await page.assertText(status, 'Save failed')
    const failure = await received('zine_cloud_save_failed')
    ctx.assert.equal(failure.reason, 'auth')
    ctx.assert.equal(failure.http_status, 401)
    const login = page.getByRole('link', { name: 'Log in', exact: true })
    ctx.assert.equal(await login.getAttribute('target'), '_blank')
    ctx.assert.equal(
      await login.getAttribute('href'),
      ctx.route('localized.sessions.create', { locale: 'en' })
    )
    await page.assertPath(editorPath)
    await title.fill('Edited after expiry')
    await page.getByTestId('editor-share-btn').click()
    await page.getByTestId('publish-zine-btn').click()
    await page.assertVisible(page.getByRole('alert').filter({ hasText: 'Keep this tab open' }))
    ctx.assert.equal(attempts, 1)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
    await page.assertText(status, 'Saved')
    ctx.assert.equal(attempts, 2)
    await page.reload()
    await page.assertInputValue(title, 'Edited after expiry')
  })

  test('rejects a malformed save acknowledgement and retries the latest edits', async (ctx) => {
    const { events, received } = await captureBrowserAnalytics(ctx.browserContext)
    const { page, title, status } = await openSavedDraft(ctx)
    await page.route('**/zines/*', (route) => route.fulfill({ json: { data: {} } }), { times: 1 })
    await title.fill('Unsaved edit')
    await title.press('Control+s')
    await page.assertText(status, 'Save failed')
    const failure = await received('zine_cloud_save_failed')
    ctx.assert.equal(failure.stage, 'draft_save')
    ctx.assert.equal(failure.reason, 'invalid_response')
    ctx.assert.equal(failure.http_status, 200)
    ctx.assert.isFalse(events.some((item) => item.event === 'zine_cloud_save_succeeded'))

    await title.fill('Retried edit')
    await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
    await page.assertText(status, 'Saved')
    await page.reload()
    await page.assertInputValue(title, 'Retried edit')
  })

  test('reports upload failures without forwarding the response body', async (ctx) => {
    const { received } = await captureBrowserAnalytics(ctx.browserContext)
    const { page, status } = await openSavedDraft(ctx)
    await page.route('**/zine-assets', (route) =>
      route.fulfill({ status: 422, json: { message: 'private-file-name' } })
    )
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Image', exact: true }).click(),
    ])
    await picker.setFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    await page.assertText(status, 'Save failed')
    const failure = await received('zine_cloud_save_failed')
    ctx.assert.equal(failure.stage, 'asset_upload')
    ctx.assert.equal(failure.reason, 'http')
    ctx.assert.equal(failure.http_status, 422)
    ctx.assert.notInclude(JSON.stringify(failure), 'private-file-name')
  })

  test('downloads an editable copy after a failed phone autosave', async (ctx) => {
    const { page, status, title } = await openSavedDraft(ctx)
    await page.setViewportSize({ width: 390, height: 844 })
    const connection = Promise.withResolvers<void>()
    await page.route(
      '**/zines/*',
      async (request) => {
        await connection.promise
        await request.abort('connectionfailed')
      },
      { times: 1 }
    )
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
    const text = page.getByLabel('Edit the zine text', { exact: true })
    await text.fill('Offline artwork')
    await text.press('Control+Enter')
    await page.assertVisible(page.getByRole('status').filter({ hasText: 'Cloud · Unsaved' }))
    await page.assertText(status, 'Saving…')
    connection.resolve()
    await page.assertText(status, 'Save failed')
    await page.assertVisible(page.getByRole('status').filter({ hasText: 'Autosave paused' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await title.fill('Edited after failure')
    await page.setViewportSize({ width: 320, height: 568 })
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download .fanzine backup', exact: true }).click(),
    ])
    const archive = inspectFanzineArchive(await download.path())
    ctx.assert.equal(archive.manifest.title, 'Edited after failure')
    ctx.assert.include(JSON.stringify(archive.document.pages), 'Offline artwork')
    await page.assertText(status, 'Save failed')
  })

  test('retries the latest edits on a phone and resumes automatic saves', async (ctx) => {
    const { page, title, status } = await openFailedDraft(ctx)
    await title.fill('Edited after failure')
    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertNotExists(page.getByRole('button', { name: 'Save to cloud', exact: true }))
    await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
    await page.assertText(status, 'Saved')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.reload()
    await page.assertInputValue(title, 'Edited after failure')
    await title.fill('Next change')
    await page.assertText(status, 'Unsaved')
    await page.assertText(status, 'Saved')
    await page.reload()
    await page.assertInputValue(title, 'Next change')
  })

  test('keeps unsaved changes when canceling an in-app link', async (ctx) => {
    const { page, title, editorPath } = await openFailedDraft(ctx)
    const warning = page.waitForEvent('dialog')
    page.once('dialog', (dialog) => dialog.dismiss())
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    const dialog = await warning
    ctx.assert.equal(dialog.type(), 'confirm')
    await page.assertPath(editorPath)
    await page.assertInputValue(title, 'Keep this title')
  })

  test('preserves both history directions when canceling Back and Forward', async (ctx) => {
    const { page, title, editorPath, status } = await openSavedDraft(ctx)
    const home = ctx.route('localized.home', { locale: 'en' })
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.assertPath(home)
    await page.goBack()
    await page.assertInputValue(title, 'Saved draft')
    await page.route('**/zines/*', (request) => request.abort('connectionfailed'), { times: 1 })
    await title.fill('Keep this title')
    await title.press('Control+s')
    await page.assertText(status, 'Save failed')
    page.once('dialog', (dialog) => dialog.dismiss())
    await page.goBack()
    await page.assertPath(editorPath)
    await page.assertInputValue(title, 'Keep this title')
    const warning = page.waitForEvent('dialog', { timeout: 5000 })
    page.once('dialog', (dialog) => dialog.dismiss())
    await page.goForward()
    const dialog = await warning
    ctx.assert.equal(dialog.type(), 'confirm')
    await page.assertPath(editorPath)
    await page.assertInputValue(title, 'Keep this title')
    await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
    await page.assertText(status, 'Saved')
    await page.goForward()
    await page.assertPath(home)
  })

  test('warns before reloading a draft after a save failure', async (ctx) => {
    const { page, title } = await openFailedDraft(ctx)
    const warnings: string[] = []
    page.on('dialog', (dialog) => {
      warnings.push(dialog.type())
      return dialog.accept()
    })
    await page.reload()
    await page.assertInputValue(title, 'Saved draft')
    ctx.assert.deepEqual(warnings, ['beforeunload'])
  })

  test('protects typed text before the canvas editor loses focus', async (ctx) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const { page, status, editorPath } = await openSavedDraft(ctx)
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const text = page.getByLabel('Edit the zine text', { exact: true })
    await text.fill('Original text')
    await text.press('Control+Enter')
    await page.assertText(status, 'Unsaved')
    await page.assertText(status, 'Saved')
    await page.keyboard.press('Enter')
    await text.fill('Still typing')
    await page.assertText(status, 'Unsaved')
    page.once('dialog', (dialog) => dialog.dismiss())
    await page.goBack()
    await page.assertPath(editorPath)
    await page.assertInputValue(text, 'Still typing')
  })

  test('blocks edits until an outgoing visit finishes and unlocks after network failure', async (ctx) => {
    const { page, title } = await openSavedDraft(ctx)
    const home = ctx.route('localized.home', { locale: 'en' })
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    await page.route(
      (url) => url.pathname === home,
      async (request) => {
        started.resolve()
        await release.promise
        await request.abort('connectionfailed')
      },
      { times: 1 }
    )
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await started.promise
    await title.focus()
    await page.keyboard.type('Should be blocked')
    await page.assertInputValue(title, 'Saved draft')
    release.resolve()
    await page.assertVisible(
      page.getByText('Could not open the page. Your draft is still open.', { exact: true })
    )
    await title.click()
    await title.fill('Editable again')
    await page.assertInputValue(title, 'Editable again')
    await title.press('Control+s')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
  })

  test('persists edits made while an earlier save is in flight', async (ctx) => {
    const { page, title, status } = await openSavedDraft(ctx)
    const release = Promise.withResolvers<void>()
    await page.route(
      '**/zines/*',
      async (request) => {
        await release.promise
        await request.continue()
      },
      { times: 1 }
    )
    await title.fill('First edit')
    await title.press('Control+s')
    await page.assertText(status, 'Saving…')
    await title.fill('Edited during save')
    release.resolve()
    await page.assertText(status, 'Saved')
    await page.reload()
    await page.assertInputValue(title, 'Edited during save')
  })

  test('finishes saving when a queued local image is deleted during upload', async (ctx) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const { page, status } = await openSavedDraft(ctx)
    const release = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    await page.route(
      '**/zine-assets',
      async (request) => {
        started.resolve()
        await release.promise
        await request.continue()
      },
      { times: 1 }
    )
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Image', exact: true }).click(),
    ])
    const image = app.makePath('tests/fixtures/blue-600x300.png')
    await picker.setFiles([image, image])
    await page.assertVisible(page.getByText('2 of 8 pages', { exact: true }))
    await started.promise
    await page.keyboard.press('Delete')
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    release.resolve()
    await page.assertText(status, 'Saved')
    await page.reload()
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('updates the original after a copy hits the draft cap', async (ctx) => {
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, 10)
    await ctx.browserContext.loginAs(user)
    const page = await ctx.visit(ctx.route('localized.zines.index', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page
      .getByRole('heading', { name: 'Seeded Zine #10', exact: true })
      .getByRole('link')
      .click()
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    const original = page.url()
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'Save as new copy', exact: true }).click()
    await page.assertVisible(
      page.getByRole('status').filter({ hasText: 'Cloud copy · Draft limit reached' })
    )
    const title = page.getByTestId('editor-title-input')
    await title.fill('Updated original')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'More options', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Save to original', exact: true }).click()
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.reload()
    await page.assertUrl(original)
    await page.assertInputValue(title, 'Updated original')
  })

  test('retries a failed conflict copy without overwriting the newer original', async ({
    visit,
    route,
    browserContext,
  }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, 1)
    await browserContext.loginAs(user)
    const library = route('localized.zines.index', { locale: 'en' })
    const page = await visit(library)
    await page.setViewportSize({ width: 1280, height: 800 })
    const link = page
      .getByRole('heading', { name: 'Seeded Zine #1', exact: true })
      .getByRole('link')
    const other = await visit(library)
    await other.setViewportSize({ width: 1280, height: 800 })
    await link.click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await other
      .getByRole('heading', { name: 'Seeded Zine #1', exact: true })
      .getByRole('link')
      .click()
    const otherTitle = other.getByTestId('editor-title-input')
    await otherTitle.fill('Newer original')
    await otherTitle.press('Control+s')
    await other.assertText(other.getByTestId('cloud-save-status'), 'Saved')
    const title = page.getByTestId('editor-title-input')
    await title.fill('Separate copy')
    await title.press('Control+s')
    await page.route('**/zines', (request) => request.abort('connectionfailed'), { times: 1 })
    await page.getByRole('button', { name: 'Save my edits as a copy', exact: true }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Retry copy', exact: true }).click()
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await page.assertVisible(page.getByRole('heading', { name: 'Newer original', exact: true }))
    await page.assertVisible(page.getByRole('heading', { name: 'Separate copy', exact: true }))
  })

  test('does not replay a failed sign-in draft after retry succeeds', async ({ visit, route }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    useFakeGoogleOAuth()
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Sign-in draft')
    await page.route('**/zines', (request) => request.abort('connectionfailed'), { times: 1 })
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertVisible(page.getByText('Download a backup before leaving.', { exact: true }))
    await page.assertNotExists(page.getByTestId('local-save-status'))
    await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    const fresh = await visit(route('localized.editor', { locale: 'en' }))
    await fresh.setViewportSize({ width: 1440, height: 900 })
    await fresh.assertVisible(fresh.getByText('0 of 8 pages', { exact: true }))
    await fresh.getByTestId('editor-title-input').fill('Fresh draft')
    await fresh.getByTestId('editor-cloud-save-btn').click()
    await fresh.assertText(fresh.getByTestId('cloud-save-status'), 'Saved')
    await fresh.getByTestId('editor-file-menu').click()
    await fresh.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await fresh.assertVisible(fresh.getByRole('heading', { name: 'Fresh draft', exact: true }))
    await fresh
      .getByRole('heading', { name: 'Untitled fanzine', exact: true })
      .getByRole('link')
      .click()
    await fresh.getByTestId('active-page').dblclick({ position: { x: 180, y: 125 } })
    await fresh.assertInputValue(
      fresh.getByLabel('Edit the zine text', { exact: true }),
      'Sign-in draft'
    )
  })

  test('offers storage management without upselling Pro after an image quota failure', async ({
    visit,
    route,
    browserContext,
  }) => {
    const user = await UserFactory.create()
    await grantProAnnual(user)
    await seedDraftZinesForUser(user, 1)
    await seedAssetsSummingToBytes(user, PRO_MAX_ASSET_BYTES_PER_USER)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page
      .getByRole('heading', { name: 'Seeded Zine #1', exact: true })
      .getByRole('link')
      .click()
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: '+ Photo', exact: true }).click(),
    ])
    await picker.setFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    await page.assertVisible(
      page.getByRole('status').filter({ hasText: 'Cloud · Image storage full' })
    )
    await page.assertVisible(page.getByText('Download a backup before leaving.', { exact: true }))
    await page.assertNotExists(page.getByTestId('local-save-status'))
    await page.assertVisible(page.getByRole('link', { name: 'Manage storage', exact: true }))
    await page.assertNotExists(page.getByRole('link', { name: 'Upgrade to Pro', exact: true }))
  })
})
