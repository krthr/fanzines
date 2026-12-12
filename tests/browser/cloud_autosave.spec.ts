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

  test('recovers a failed phone autosave with an editable download and a retry of the latest edits', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, 1)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.assertVisible(page.getByRole('heading', { name: 'Seeded Zine #1', exact: true }))
    await page
      .getByRole('heading', { name: 'Seeded Zine #1', exact: true })
      .getByRole('link')
      .click()

    const status = page.getByTestId('cloud-save-status')
    await page.assertText(status, 'Saved')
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
    await page.assertText(status, 'Unsaved')
    await page.assertText(status, 'Saving…')
    connection.resolve()
    await page.assertText(status, 'Save failed')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.getByTestId('editor-title-input').fill('Edited after failure')
    await page.assertText(status, 'Save failed')
    await page.setViewportSize({ width: 320, height: 568 })
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Save .fanzine', exact: true }).click(),
    ])
    const archive = inspectFanzineArchive(await download.path())
    assert.equal(archive.manifest.title, 'Edited after failure')
    assert.include(JSON.stringify(archive.document.pages), 'Offline artwork')
    await page.assertText(status, 'Save failed')
    await page.getByRole('button', { name: 'Retry save', exact: true }).click()
    await page.assertText(status, 'Saved')
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await page.assertVisible(
      page.getByRole('heading', { name: 'Edited after failure', exact: true })
    )
  })

  test('keeps unsaved changes on canceled in-app and history navigation, then resumes normal autosave', async ({
    visit,
    route,
    browserContext,
  }) => {
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, 1)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page
      .getByRole('heading', { name: 'Seeded Zine #1', exact: true })
      .getByRole('link')
      .click()
    const status = page.getByTestId('cloud-save-status')
    const title = page.getByTestId('editor-title-input')
    await page.route('**/zines/*', (request) => request.abort('connectionfailed'), { times: 1 })
    await title.fill('Keep this title')
    await title.press('Control+s')
    await page.assertText(status, 'Save failed')
    page.once('dialog', (dialog) => dialog.dismiss())
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.assertInputValue(title, 'Keep this title')
    page.once('dialog', (dialog) => dialog.dismiss())
    await page.goBack()
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertInputValue(title, 'Keep this title')
    await page.getByRole('button', { name: 'Retry save', exact: true }).click()
    await page.assertText(status, 'Saved')
    await title.fill('Next change')
    await page.assertText(status, 'Unsaved')
    await page.assertText(status, 'Saved')
    await page.goBack()
    await page.assertPath(route('localized.zines.index', { locale: 'en' }))
    await page.reload()
    await page.assertVisible(page.getByRole('heading', { name: 'Next change', exact: true }))
  })

  test('warns before reloading a draft after a save failure', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, 1)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page
      .getByRole('heading', { name: 'Seeded Zine #1', exact: true })
      .getByRole('link')
      .click()
    await page.route('**/zines/*', (request) => request.abort('connectionfailed'), { times: 1 })
    const title = page.getByTestId('editor-title-input')
    await title.fill('Keep this title')
    await title.press('Control+s')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    const warnings: string[] = []
    page.on('dialog', (dialog) => {
      warnings.push(dialog.type())
      return dialog.accept()
    })
    await page.reload()
    await page.assertInputValue(title, 'Seeded Zine #1')
    assert.deepEqual(warnings, ['beforeunload'])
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
    await page.getByRole('button', { name: 'Retry save', exact: true }).click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await page.assertVisible(page.getByRole('heading', { name: 'Newer original', exact: true }))
    await page.assertVisible(page.getByRole('heading', { name: 'Separate copy', exact: true }))
  })

  test('does not replay a failed sign-in draft after retry succeeds', async ({
    visit,
    route,
    db,
  }) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    useFakeGoogleOAuth()
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Sign-in draft')
    await page.route('**/zines', (request) => request.abort('connectionfailed'), { times: 1 })
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.getByRole('button', { name: 'Retry save', exact: true }).click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
    await page.getByTestId('editor-title-input').fill('Fresh draft')
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await db.assertHas('zines', { title: 'Fresh draft' })
    await db.assertCount('zines', 2)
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
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    await page.assertVisible(page.getByRole('link', { name: 'Manage storage', exact: true }))
    await page.assertNotExists(page.getByRole('link', { name: 'Upgrade to Pro', exact: true }))
  })
})
