import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import { UserFactory } from '#database/factories/user_factory'
import { inspectFanzineArchive } from '#tests/helpers/fanzine_inspect'
import { saveFile } from '#tests/helpers/mobile_design_toolbar'
import { createDraftZineForUser } from '#tests/helpers/zine_fixtures'

test.group('Local draft recovery', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => limiter.clear(['memory']))
  group.each.setup(async ({ context }) => {
    await context.browserContext.initiateSession({ domain: process.env.HOST })
  })

  test('recovers the text still being typed on a phone after reload', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.getByRole('button', { name: 'Write a title', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('A small press')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.reload()
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    const download = await saveFile(page)
    assert.include(
      JSON.stringify(inspectFanzineArchive(await download.path()).document),
      'A small press'
    )
  })

  test('continues a closed guest draft from Home with its title, photo and shape fill', async ({
    visit,
    route,
    assert,
  }) => {
    const editor = await visit(route('localized.editor', { locale: 'en' }))
    await editor.setViewportSize({ width: 1440, height: 900 })
    await editor.getByLabel('Fanzine title', { exact: true }).fill('Press run')
    const photo = app.makePath('tests/fixtures/blue-600x300.png')
    const [chooser] = await Promise.all([
      editor.waitForEvent('filechooser'),
      editor.getByRole('button', { name: 'Image', exact: true }).click(),
    ])
    await chooser.setFiles(photo)
    await editor.assertVisible(editor.getByText('1 of 8 pages', { exact: true }))
    await editor.getByTestId('page-tile-p1').click()
    await editor.getByRole('button', { name: 'Shape', exact: true }).click()
    await editor.getByRole('menuitem', { name: 'Rectangle', exact: true }).click()
    const [fill] = await Promise.all([
      editor.waitForEvent('filechooser'),
      editor.getByRole('button', { name: 'Fill with image', exact: true }).click(),
    ])
    await fill.setFiles(photo)
    await editor.assertVisible(editor.getByText('blue-600x300.png', { exact: true }))
    await editor.assertText(editor.getByTestId('local-save-status'), 'Saved in this browser')
    await editor.close()

    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('link', { name: 'Continue draft', exact: true }).click()
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    const download = await saveFile(page)
    const archive = inspectFanzineArchive(await download.path())
    assert.equal(archive.manifest.title, 'Press run')
    assert.isTrue(archive.allHashesValid)
    assert.lengthOf(archive.assetPaths, 1)
    assert.include(JSON.stringify(archive.document.pages[0]), 'asset:')
    assert.include(JSON.stringify(archive.document.pages[1]), 'fillImage')
  })

  test('asks before starting blank and removes a discarded title-only draft', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1024, height: 768 })
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('First edition')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    const home = page.getByRole('link', { name: 'Fanzines home', exact: true })
    await home.click()
    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await page.getByRole('button', { name: 'Keep my zine', exact: true }).click()
    await page.assertInputValue(title, 'First edition')
    await page.setViewportSize({ width: 1023, height: 768 })
    await page.getByRole('button', { name: 'More options', exact: true }).click()
    await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
    await page.getByRole('button', { name: 'Discard and start over', exact: true }).click()
    await page.assertNotExists(page.getByTestId('local-save-status'))
    await page.reload()
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.assertInputValue(title, '')
    await home.click()
    await page.assertVisible(page.getByRole('link', { name: 'Make my zine', exact: true }))
    await page.assertNotExists(page.getByRole('link', { name: 'Continue draft', exact: true }))
  })

  test('preserves the newer tab’s draft when another tab saves stale changes', async ({
    visit,
    route,
  }) => {
    const editor = route('localized.editor', { locale: 'en' })
    const page = await visit(editor)
    const other = await visit(editor)
    const title = page.getByLabel('Fanzine title', { exact: true })
    const otherTitle = other.getByLabel('Fanzine title', { exact: true })
    await other.assertInputValue(otherTitle, '')
    await title.fill('Latest issue')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await otherTitle.fill('Stale issue')
    await other.assertTextContains(other.getByTestId('local-save-status'), 'Another tab')
    await other.assertInputValue(otherTitle, 'Stale issue')
    await page.reload()
    await page.assertInputValue(title, 'Latest issue')
  })

  test('leaves the local draft intact when opening a cloud draft and choosing New fanzine', async ({
    visit,
    route,
    browserContext,
  }) => {
    const user = await UserFactory.create()
    const cloud = await createDraftZineForUser(user, 'Cloud edition')
    await browserContext.loginAs(user)
    const editor = route('localized.editor', { locale: 'en' })
    const page = await visit(editor)
    await page.getByLabel('Fanzine title', { exact: true }).fill('Local edition')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.close()
    const saved = await visit(route('localized.zines.edit', { locale: 'en', id: cloud.id }))
    await saved.assertInputValue(saved.getByTestId('editor-title-input'), 'Cloud edition')
    await saved.assertNotExists(saved.getByTestId('local-save-status'))
    await saved.getByTestId('editor-file-menu').click()
    await saved.getByRole('menuitem', { name: 'My fanzines', exact: true }).click()
    await saved.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await saved.getByRole('button', { name: 'Keep my zine', exact: true }).click()
    await saved.assertInputValue(saved.getByTestId('editor-title-input'), 'Local edition')
    await saved.assertNotExists(saved.getByTestId('cloud-save-status'))
  })

  test('does not reopen the signed-in local draft with Back after logout', async ({
    visit,
    route,
    browserContext,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Private local edition')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.getByRole('button', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))
    await page.goBack()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertInputValue(title, '')
  })

  test('keeps the signed-in local draft separate from a guest sign-in handoff', async ({
    visit,
    route,
  }) => {
    // @ts-expect-error The binding disposes the fake disk at the end of the test.
    using fakeDisk = drive.fake('fs')
    useFakeGoogleOAuth()
    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    const open = page.getByRole('link', { name: 'Open editor', exact: true })
    await open.click()
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Account project')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    const home = page.getByRole('link', { name: 'Fanzines home', exact: true })
    await home.click()
    await page.getByRole('button', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))
    await open.click()
    await page.assertInputValue(title, '')
    await title.fill('Guest project')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.assertInputValue(title, 'Guest project')
    await home.click()
    await page.getByRole('link', { name: 'Continue draft', exact: true }).click()
    await page.assertInputValue(title, 'Account project')
  })

  test('warns before leaving when browser storage is unavailable', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    // Simulate a browser that denies access to IndexedDB.
    await browserContext.addInitScript(() => {
      Object.defineProperty(globalThis, 'indexedDB', {
        get() {
          throw new DOMException('Denied', 'SecurityError')
        },
      })
    })
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.assertTextContains(
      page.getByTestId('local-save-status'),
      'Local storage unavailable'
    )
    await page.getByLabel('Fanzine title', { exact: true }).fill('Still here')
    const warning = page.waitForEvent('dialog')
    page.once('dialog', (dialog) => dialog.dismiss())
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    const dialog = await warning
    assert.include(dialog.message(), 'saved in this browser')
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Still here')
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertVisible(
      page.getByText('Could not prepare your draft before signing in.', { exact: true })
    )
  })

  test('retries the latest edit after the browser aborts a write', async ({
    visit,
    route,
    browserContext,
  }) => {
    // Abort the first write like a browser rejecting a transaction at quota.
    await browserContext.addInitScript(`
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args)
        IDBObjectStore.prototype.put = put
        request.addEventListener('success', () => this.transaction.abort())
        return request
      }
    `)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Retry this issue')
    await page.assertText(page.getByTestId('local-save-status'), 'Couldn’t save in this browser.')
    await page.getByRole('button', { name: 'Retry save', exact: true }).click()
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.reload()
    await page.assertInputValue(title, 'Retry this issue')
  })
})
