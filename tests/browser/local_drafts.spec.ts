import { saveToCloud, saveFile } from '#tests/helpers/save_menu'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import { useFakeDisk } from '#tests/helpers/drive'
import limiter from '@adonisjs/limiter/services/main'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import { seedDraftZinesForUser } from '#tests/helpers/entitlement_fixtures'
import { UserFactory } from '#database/factories/user_factory'
import {
  createMinimalFanzineArchiveBytes,
  inspectFanzineArchive,
} from '#tests/helpers/fanzine_inspect'
import { abortLocalWrites, recoverAccountDraft } from '#tests/helpers/local_drafts'
import { addPhoto } from '#tests/helpers/mobile_design_toolbar'

test.group('Local draft recovery', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => limiter.clear(['memory']))
  group.each.setup(async ({ context }) => {
    // Keep requests in the browser so delayed cloud writes can be intercepted.
    await context.browserContext.route('**/sw.js*', (request) => request.abort())
    await context.browserContext.initiateSession({ domain: process.env.HOST })
  })

  test('recovers the text still being typed on a phone after reload', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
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
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.getByLabel('Fanzine title', { exact: true }).fill('Updated press run')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.reload()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    const download = await saveFile(page)
    const archive = inspectFanzineArchive(await download.path())
    assert.equal(archive.manifest.title, 'Updated press run')
    assert.isTrue(archive.allHashesValid)
    assert.lengthOf(archive.assetPaths, 1)
    assert.include(JSON.stringify(archive.document.pages[0]), 'asset:')
    assert.include(JSON.stringify(archive.document.pages[1]), 'fillImage')
  })

  test('removes the last recovered photo while keeping the title', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByLabel('Fanzine title', { exact: true }).fill('Photo issue')
    await page.setViewportSize({ width: 390, height: 844 })
    await addPhoto(page, '+ Photo')
    await page.assertVisible(page.getByRole('button', { name: 'Delete', exact: true }))
    const status = page.getByTestId('local-save-status')
    await page.assertText(status, 'Saved in this browser')
    await page.reload()
    await page.getByTestId('active-page').click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.assertText(status, 'Saved in this browser')
    await page.reload()
    await page.assertText(status, 'Saved in this browser')
    const download = await saveFile(page)
    const archive = inspectFanzineArchive(await download.path())
    assert.equal(archive.manifest.title, 'Photo issue')
    assert.lengthOf(archive.assetPaths, 0)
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

  test('does not reopen the signed-in local draft with Back after logout', async ({
    visit,
    route,
    browserContext,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await recoverAccountDraft(page)
    await title.fill('Private local edition')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.getByRole('button', { name: 'Keep browser draft and leave', exact: true }).click()
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))
    await page.goBack()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertInputValue(title, '')
  })

  test('keeps the signed-in local draft separate from a guest sign-in handoff', async ({
    visit,
    route,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    const open = page.getByRole('link', { name: 'Make my zine', exact: true })
    await open.click()
    const title = page.getByLabel('Fanzine title', { exact: true })
    await recoverAccountDraft(page)
    await title.fill('Account project')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    const home = page.getByRole('link', { name: 'Fanzines home', exact: true })
    await home.click()
    await page.getByRole('button', { name: 'Keep browser draft and leave', exact: true }).click()
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))
    await open.click()
    await page.assertInputValue(title, '')
    await title.fill('Guest project')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await saveToCloud(page, 'Sign in to save to cloud')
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
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.getByRole('button', { name: 'Stay', exact: true }).click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Still here')
  })

  test('keeps the guest photo when Undo is pressed while preparing Google sign-in', async ({
    visit,
    route,
    assert,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const page = await visit(`${route('localized.editor', { locale: 'en' })}?template=photo-zine`)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.getByTestId('page-tile-p1').click()
    await page
      .getByTestId('image-file-input')
      .setInputFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    await page.assertVisible(page.getByText('blue-600x300.png', { exact: true }))
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    // Hold the cover request before the packer reaches the uploaded photo on page 1.
    const cover = '**/images/templates/photo-sunlit.webp'
    const resume = Promise.withResolvers<void>()
    await page.route(
      cover,
      async (request) => {
        await resume.promise
        await request.continue()
      },
      { times: 1 }
    )
    try {
      await Promise.all([
        page.waitForRequest(cover, { timeout: 10000 }),
        saveToCloud(page, 'Sign in to save to cloud'),
      ])
      await page.keyboard.press('Control+z')
      await page.assertVisible(page.getByText('blue-600x300.png', { exact: true }))
    } finally {
      resume.resolve()
    }

    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    const download = await saveFile(page, 10000)
    const archive = inspectFanzineArchive(await download.path())
    assert.include(JSON.stringify(archive.document.pages[1]), 'blue-600x300.png')
    assert.isTrue(archive.allHashesValid)
  })

  test('keeps the editor open when a sign-in handoff cannot be stored', async ({
    visit,
    route,
    browserContext,
  }) => {
    await browserContext.addInitScript(() => {
      Object.defineProperty(globalThis, 'indexedDB', { value: undefined })
    })
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByLabel('Fanzine title', { exact: true }).fill('Preserve this')
    await saveToCloud(page, 'Sign in to save to cloud')
    await page.assertVisible(
      page.getByText('Could not prepare your draft before signing in.', { exact: true })
    )
  })

  test('retries the latest edit after the browser aborts a write', async ({
    visit,
    route,
    browserContext,
  }) => {
    await abortLocalWrites(browserContext, 'first')
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Retry this issue')
    await page.assertText(page.getByTestId('local-save-status'), 'Couldn’t save in this browser.')
    await page.getByRole('button', { name: 'Retry in browser', exact: true }).click()
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.reload()
    await page.assertInputValue(title, 'Retry this issue')
  })

  test('retains the newer local edit when the cloud update after creation fails', async ({
    visit,
    route,
    browserContext,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const editor = route('localized.editor', { locale: 'en' })
    const page = await visit(editor)
    const title = page.getByLabel('Fanzine title', { exact: true })
    await recoverAccountDraft(page)
    await title.fill('First version')
    const started = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/zines')
    )
    const release = Promise.withResolvers<void>()
    await page.route(
      '**/zines',
      async (request) => {
        await release.promise
        await request.continue()
      },
      { times: 1 }
    )
    await page.route('**/zines/*', (request) => request.abort('connectionfailed'), { times: 1 })
    await saveToCloud(page)
    await started
    await title.fill('Keep this revision')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    release.resolve()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    const fresh = await visit(editor)
    await fresh.assertInputValue(fresh.getByTestId('editor-title-input'), 'Keep this revision')
  })

  test('does not upload a discarded draft after canceled sign-in and a later login', async ({
    visit,
    route,
    db,
  }) => {
    const options = { accessDenied: true }
    useFakeGoogleOAuth(options)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByLabel('Fanzine title', { exact: true }).fill('Abandoned issue')
    await saveToCloud(page, 'Sign in to save to cloud')
    await page.assertVisible(page.getByText('You cancelled the Google sign-in.', { exact: true }))
    await page.assertPath('/en/editor')
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Abandoned issue')
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
    await page.getByRole('button', { name: 'Discard and start over', exact: true }).click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
    await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    options.accessDenied = false
    await page.getByRole('link', { name: 'Log in', exact: true }).click()
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/en' || url.pathname === '/en/editor')
    if (new URL(page.url()).pathname === '/en')
      await page.getByRole('link', { name: 'Make my zine', exact: true }).click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
    await db.assertEmpty('zines')
  })

  test('keeps browser and cloud retries separate when both saves fail', async ({
    visit,
    route,
    browserContext,
  }) => {
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, 10)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await recoverAccountDraft(page)
    await abortLocalWrites(browserContext, 'first')
    await page.reload()
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.getByLabel('Fanzine title', { exact: true }).fill('Only in memory')
    await page.assertText(page.getByTestId('local-save-status'), 'Couldn’t save in this browser.')
    await saveToCloud(page)
    const status = page.getByRole('status').filter({ hasText: 'Cloud · Draft limit reached' })
    await page.assertTextContains(status, 'Couldn’t save in this browser.')
    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertNotExists(
      page.getByText('Changes saved only in this browser.', { exact: true })
    )
    await page.assertVisible(
      page.getByRole('button', { name: 'Download .fanzine backup', exact: true })
    )
    await page.getByRole('button', { name: 'Retry in browser', exact: true }).click()
    await page.assertTextContains(status, 'Changes saved only in this browser.')
    await page.assertVisible(page.getByRole('button', { name: 'Retry cloud save', exact: true }))
  })

  test('warns during a pending write and persists the next edit after it completes', async ({
    visit,
    route,
    browserContext,
  }) => {
    // Delay the browser's first commit notification without changing the saved data.
    const release = Promise.withResolvers<void>()
    await browserContext.exposeFunction('allowCommit', () => release.promise)
    await browserContext.addInitScript(`
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        IDBObjectStore.prototype.put = put
        const complete = this.transaction.oncomplete
        this.transaction.oncomplete = async event => {
          await globalThis.allowCommit()
          complete.call(this.transaction, event)
        }
        return put.apply(this, args)
      }
    `)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Initial edit')
    const status = page.getByTestId('local-save-status')
    await page.assertText(status, 'Saving in this browser…')
    await title.fill('Latest edit')
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.getByRole('button', { name: 'Stay', exact: true }).click()
    release.resolve()
    await page.assertText(status, 'Saved in this browser')
    await page.reload()
    await page.assertInputValue(title, 'Latest edit')
  })

  test('rejects signed-in draft history after logout in another tab', async ({
    visit,
    route,
    browserContext,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const title = page.getByLabel('Fanzine title', { exact: true })
    await recoverAccountDraft(page)
    await title.fill('For my eyes only')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.getByRole('button', { name: 'Keep browser draft and leave', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Continue draft', exact: true }))
    const second = await visit(route('localized.home', { locale: 'en' }))
    await second.getByRole('button', { name: 'Account', exact: true }).click()
    // The first tab can show the server-rendered Log in link before its reload finishes.
    await Promise.all([
      page.waitForEvent('load'),
      second.getByRole('menuitem', { name: 'Log out', exact: true }).click(),
    ])
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))
    await page.goBack()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertInputValue(title, '')
  })

  test('keeps a new file-only document separate while the old cloud creation is in flight', async ({
    visit,
    route,
    browserContext,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const editor = route('localized.editor', { locale: 'en' })
    const page = await visit(editor)
    const title = page.getByLabel('Fanzine title', { exact: true })
    const started = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/zines')
    )
    const release = Promise.withResolvers<void>()
    await page.route(
      '**/zines',
      async (request) => {
        await release.promise
        await request.continue()
      },
      { times: 1 }
    )
    await title.fill('Old cloud project')
    await started
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'New fanzine', exact: true }).click()
    await page.getByRole('button', { name: 'Discard and start over', exact: true }).click()
    await page.getByRole('button', { name: 'Work in a file only', exact: true }).click()
    await title.fill('New local project')
    const created = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/zines')
    )
    release.resolve()
    const response = await created
    await response.finished()
    await page.assertText(page.getByTestId('local-save-status'), 'Only in this tab')
    await page.assertPath(editor)
    await page.assertNotExists(page.getByTestId('cloud-save-status'))
    await page.assertInputValue(title, 'New local project')
    await page.reload()
    await page.assertInputValue(title, '')
  })

  test('offers the previous handoff again only when the file is unconfirmed ({decision})')
    .with([{ decision: 'confirmed' }, { decision: 'dismissed' }])
    .run(async ({ visit, route, browserContext, assert }, { decision }) => {
      await browserContext.loginAs(await UserFactory.create())
      const bytes = createMinimalFanzineArchiveBytes({
        title: 'Before update',
        coverText: 'Old edition',
      })
      // A previous release wrote the fixed pending key before leaving for Google.
      await browserContext.addInitScript(`
      const open = indexedDB.open('fanzines-cloud-handoff', 1)
      open.onupgradeneeded = () => {
        open.result.createObjectStore('drafts').put({
          intent:'save', savedAt:Date.now(), bytes:new Uint8Array(${JSON.stringify([...bytes])})
        }, 'pending')
      }
      open.onsuccess = () => open.result.close()
    `)
      const page = await visit(route('localized.home', { locale: 'en' }))
      await page.clock.install()
      page.once('dialog', (dialog) => dialog.accept())
      const downloaded = page.waitForEvent('download')
      await page.getByRole('link', { name: 'Make my zine', exact: true }).click()
      const file = await downloaded
      assert.equal(inspectFanzineArchive(await file.path()).manifest.title, 'Before update')
      await page.assertVisible(
        page.getByText('Download started · Check your files', { exact: true })
      )
      // The creator may switch to their files to check the download before responding.
      await page.clock.fastForward(30_000)
      const notice = page.getByRole('status').filter({ hasText: 'Download started' })
      await page.assertVisible(notice.getByRole('button', { name: 'I have the file', exact: true }))
      const confirmed = decision === 'confirmed'
      await notice
        .getByRole('button', { name: confirmed ? 'I have the file' : 'Close', exact: true })
        .click()
      await page.assertNotExists(notice)
      const prompts: string[] = []
      page.on('dialog', (dialog) => {
        prompts.push(dialog.message())
        return dialog.dismiss()
      })
      await page.reload()
      await page.assertVisible(page.getByRole('button', { name: 'Start blank', exact: true }))
      await page.assertInputValue(page.getByTestId('editor-title-input'), '')
      assert.lengthOf(prompts, confirmed ? 0 : 1)
      if (!confirmed) assert.include(prompts[0], 'temporary draft')
    })

  test('recovers a guest sign-in handoff after reloading mid-upload without clobbering the account draft', async ({
    visit,
    route,
    db,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    const open = page.getByRole('link', { name: 'Make my zine', exact: true })
    await open.click()
    const title = page.getByLabel('Fanzine title', { exact: true })
    await recoverAccountDraft(page)
    await title.fill('Account project')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    const home = page.getByRole('link', { name: 'Fanzines home', exact: true })
    await home.click()
    await page.getByRole('button', { name: 'Keep browser draft and leave', exact: true }).click()
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))

    await open.click()
    await title.fill('Reloaded handoff')
    await page
      .getByTestId('image-file-input')
      .setInputFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    await page.route(
      '**/zine-assets',
      async (request) => {
        if (request.request().method() !== 'POST') return request.continue()
        started.resolve()
        await release.promise
        await request.continue().catch(() => {})
      },
      { times: 1 }
    )

    try {
      await saveToCloud(page, 'Sign in to save to cloud')
      await started.promise
      await page.assertInputValue(title, 'Reloaded handoff')
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saving…')

      page.once('dialog', (dialog) => dialog.accept())
      const reloaded = page.reload()
      release.resolve()
      await reloaded

      await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
      await page.assertInputValue(title, 'Reloaded handoff')
      await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
      await db.assertCount('zines', 1)

      await home.click()
      await page.getByRole('link', { name: 'Continue draft', exact: true }).click()
      await page.assertInputValue(title, 'Account project')
    } finally {
      release.resolve()
    }
  })

  test('does not duplicate a cloud zine when reloading after POST /zines already committed', async ({
    visit,
    route,
    db,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Committed before reload')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    const committed = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    await page.route(
      '**/zines',
      async (request) => {
        if (request.request().method() !== 'POST') return request.continue()
        await request.fetch()
        committed.resolve()
        await release.promise
        await request.abort('aborted').catch(() => {})
      },
      { times: 1 }
    )

    try {
      await saveToCloud(page, 'Sign in to save to cloud')
      await committed.promise
      await db.assertCount('zines', 1)
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saving…')

      page.once('dialog', (dialog) => dialog.accept())
      // Keep the response in flight until the old document has actually unloaded.
      await page.reload()
      release.resolve()

      await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
      await page.assertInputValue(title, 'Committed before reload')
      await db.assertCount('zines', 1)
    } finally {
      release.resolve()
    }
  })

  test('keeps a failed sign-in handoff recoverable across reload without auto-retrying', async ({
    visit,
    route,
    db,
    assert,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Manual retry handoff')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    let failFirst = true
    let postCount = 0
    await page.route('**/zines', async (request) => {
      if (request.request().method() !== 'POST') return request.continue()
      postCount += 1
      if (failFirst) {
        failFirst = false
        await request.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Temporary failure' }),
        })
        return
      }
      await request.continue()
    })

    await saveToCloud(page, 'Sign in to save to cloud')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    await page.assertVisible(page.getByRole('button', { name: 'Retry cloud save', exact: true }))
    assert.equal(postCount, 1)

    page.once('dialog', (dialog) => dialog.accept())
    await page.reload()

    await page.assertInputValue(title, 'Manual retry handoff')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    await page.assertNotExists(page.getByTestId('local-save-status'))
    await page.assertVisible(page.getByRole('button', { name: 'Retry cloud save', exact: true }))
    assert.equal(postCount, 1)

    await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    assert.equal(postCount, 2)
    await db.assertCount('zines', 1)
  })

  test('does not let another tab consume an in-flight sign-in handoff', async ({
    visit,
    route,
    db,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const editor = route('localized.editor', { locale: 'en' })
    const page = await visit(editor)
    await page.setViewportSize({ width: 1440, height: 900 })
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Tab one handoff')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    await page.route(
      '**/zines',
      async (request) => {
        if (request.request().method() !== 'POST') return request.continue()
        started.resolve()
        await release.promise
        await request.continue().catch(() => {})
      },
      { times: 1 }
    )

    try {
      await saveToCloud(page, 'Sign in to save to cloud')
      await started.promise
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saving…')

      const other = await visit(editor)
      await other.setViewportSize({ width: 1440, height: 900 })
      await other.assertInputValue(other.getByLabel('Fanzine title', { exact: true }), '')
      await other.assertNotExists(other.getByTestId('cloud-save-status'))

      release.resolve()
      await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
      await db.assertCount('zines', 1)
    } finally {
      release.resolve()
    }
  })

  test('does not upload an unclaimed handoff after canceled sign-in and a later /login', async ({
    visit,
    route,
    db,
  }) => {
    const options = { accessDenied: true }
    useFakeGoogleOAuth(options)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByLabel('Fanzine title', { exact: true }).fill('Canceled sign-in draft')
    await saveToCloud(page, 'Sign in to save to cloud')
    await page.assertVisible(page.getByText('You cancelled the Google sign-in.', { exact: true }))

    await page.assertPath('/en/editor')
    await page.assertInputValue(page.getByTestId('editor-title-input'), 'Canceled sign-in draft')
    await page.assertNotExists(page.getByTestId('cloud-save-status'))
    options.accessDenied = false
    page.once('dialog', (dialog) => dialog.accept())
    // flow-allow testing.md: visit would open a new tab and miss a leftover key in this tab.
    await page.goto(route('localized.sessions.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/en' || url.pathname === '/en/editor')
    if (new URL(page.url()).pathname === '/en') {
      await page.getByRole('link', { name: 'Make my zine', exact: true }).click()
    }

    await page.assertInputValue(page.getByTestId('editor-title-input'), '')
    await page.assertNotExists(page.getByTestId('cloud-save-status'))
    await db.assertEmpty('zines')
  })

  test('saves edits made after a committed handoff response was lost before retry', async ({
    visit,
    route,
    db,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Original handoff')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    await page.route(
      '**/zines',
      async (request) => {
        if (request.request().method() !== 'POST') return request.continue()
        await request.fetch()
        await request.abort('connectionfailed')
      },
      { times: 1 }
    )

    await saveToCloud(page, 'Sign in to save to cloud')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    await db.assertCount('zines', 1)

    await title.fill('Edited before retry')
    await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await db.assertCount('zines', 1)

    await page.reload()
    await page.assertInputValue(title, 'Edited before retry')
  })

  test('saves the local side of a stale sign-in retry as an independent copy', async ({
    visit,
    route,
    db,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Handoff v1')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    await page.route(
      '**/zines',
      async (request) => {
        if (request.request().method() !== 'POST') return request.continue()
        await request.fetch()
        await request.abort('connectionfailed')
      },
      { times: 1 }
    )

    await saveToCloud(page, 'Sign in to save to cloud')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    await db.assertCount('zines', 1)

    const other = await visit(route('localized.zines.index', { locale: 'en' }))
    await other.setViewportSize({ width: 1280, height: 800 })
    await other.getByRole('heading', { name: 'Handoff v1', exact: true }).getByRole('link').click()
    const otherTitle = other.getByTestId('editor-title-input')
    await otherTitle.fill('Tab two v2')
    await otherTitle.press('Control+s')
    await other.assertText(other.getByTestId('cloud-save-status'), 'Saved')

    await title.fill('My local edits')
    await page.getByRole('button', { name: 'Retry cloud save', exact: true }).click()
    await page.assertVisible(page.getByTestId('cloud-conflict-modal'))
    await page.getByRole('button', { name: 'Save my edits as a copy', exact: true }).click()
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
    await page.reload()
    await page.assertInputValue(title, 'My local edits')
    await other.reload()
    await other.assertInputValue(otherTitle, 'Tab two v2')
  })

  test('clears an abandoned sign-in handoff after confirming an in-app navigation', async ({
    visit,
    route,
    db,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Abandoned handoff')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    await page.route(
      '**/zines',
      async (request) => {
        if (request.request().method() !== 'POST') return request.continue()
        await request.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Temporary failure' }),
        })
      },
      { times: 1 }
    )

    await saveToCloud(page, 'Sign in to save to cloud')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')

    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
    await page.getByRole('link', { name: 'Make my zine', exact: true }).click()

    await page.assertInputValue(title, '')
    await page.assertNotExists(page.getByTestId('cloud-save-status'))
    await db.assertEmpty('zines')
  })

  test('starts a separate cloud project when replacing a failed handoff with a template', async ({
    visit,
    route,
  }) => {
    useFakeDisk()
    useFakeGoogleOAuth()
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const title = page.getByLabel('Fanzine title', { exact: true })
    await title.fill('Replaced handoff')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    await page.route(
      '**/zines',
      async (request) => {
        if (request.request().method() !== 'POST') return request.continue()
        await request.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Temporary failure' }),
        })
      },
      { times: 1 }
    )

    await saveToCloud(page, 'Sign in to save to cloud')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Save failed')
    await page.assertNotExists(page.getByTestId('local-save-status'))

    await page.getByRole('button', { name: 'Templates', exact: true }).click()
    await page.getByRole('button', { name: 'Start with Photo zine', exact: true }).click()
    await page.getByRole('button', { name: 'Discard changes and start', exact: true }).click()

    await page.assertNotExists(page.getByTestId('cloud-save-status'))
    await page.assertVisible(page.getByText('Save to cloud on first edit', { exact: true }))
    await title.fill('New template draft')
    await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')

    const library = await visit(route('localized.zines.index', { locale: 'en' }))
    await library.assertElementsCount(library.getByRole('article'), 1)
    await library
      .getByRole('heading', { name: 'New template draft', exact: true })
      .getByRole('link')
      .click()
    await library.assertVisible(library.getByText('8 of 8 pages', { exact: true }))
  })
})
