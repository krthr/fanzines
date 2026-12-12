import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { UserFactory } from '#database/factories/user_factory'
import Role from '#models/role'
import { openFailedDraft, openSavedDraft } from '#tests/helpers/cloud_editor'
import { createDraftZineForUser } from '#tests/helpers/zine_fixtures'

test.group('Language switching', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(async ({ context }) => {
    await context.browserContext.initiateSession({ domain: process.env.HOST })
    await context.browserContext.route('**/sw.js*', (request) => request.abort())
  })
  group.each.teardown(() => limiter.clear(['memory']))

  test('keeps the saved document when switching language at {width}px')
    .with([{ width: 390 }, { width: 1023 }, { width: 1024 }, { width: 1440 }])
    .run(async ({ browserContext, visit, route }, { width }) => {
      const author = await UserFactory.create()
      const draft = await createDraftZineForUser(author, 'Night train')
      await browserContext.loginAs(author)
      const page = await visit(route('zines.edit', { id: draft.id }))
      await page.setViewportSize({ width, height: 844 })
      const trigger =
        width < 1024
          ? page.getByTestId('editor-file-menu')
          : page.getByRole('button', { name: 'Idioma: Español', exact: true })
      await trigger.click()
      await page.getByRole('menuitem', { name: 'English', exact: true }).click()
      await page.assertPath(route('localized.zines.edit', { locale: 'en', id: draft.id }))
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.assertInputValue(page.getByTestId('editor-title-input'), draft.title)
    })

  test('switches to Spanish only after the first cloud save finishes at {width}px')
    .with([{ width: 390 }, { width: 1280 }])
    .run(async ({ browserContext, visit, route, assert }, { width }) => {
      // @ts-ignore
      using fakeDisk = drive.fake('fs')
      await browserContext.loginAs(await UserFactory.create())
      const page = await visit(route('localized.editor', { locale: 'en' }))
      const title = page.getByTestId('editor-title-input')
      await title.fill('First save')
      await page.setViewportSize({ width, height: 844 })
      const trigger =
        width < 1024
          ? page.getByTestId('editor-file-menu')
          : page.getByRole('button', { name: 'Language: English', exact: true })
      const spanish = page.getByRole('menuitem', { name: 'Español', exact: true })
      const resume = Promise.withResolvers<void>()
      await page.route(
        '**/zines',
        async (request) => {
          await resume.promise
          await request.continue()
        },
        { times: 1 }
      )
      try {
        await Promise.all([
          page.waitForRequest('**/zines'),
          page.getByRole('button', { name: 'Save to cloud', exact: true }).click(),
        ])
        if (width < 1024) await trigger.click()
        await page.assertDisabled(width < 1024 ? spanish : trigger)
      } finally {
        resume.resolve()
      }
      await page.assertText(page.getByTestId('cloud-save-status'), 'Saved')
      const savedPath = new URL(page.url()).pathname
      if (width >= 1024) await trigger.click()
      await spanish.click()
      await page.assertPathMatches(/^\/zines\/\d+\/edit$/)
      assert.equal(new URL(page.url()).pathname, savedPath.slice('/en'.length))
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.assertInputValue(title, 'First save')
    })

  test('blocks switching until pending canvas text is committed and saved', async (ctx) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const { page, status } = await openSavedDraft(ctx)
    const language = page.getByRole('button', { name: 'Language: English', exact: true })
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const text = page.getByLabel('Edit the zine text', { exact: true })
    await text.fill('Original text')
    await text.press('Control+Enter')
    await page.assertText(status, 'Unsaved')
    await page.assertText(status, 'Saved')
    await page.keyboard.press('Enter')
    await text.fill('Still typing')
    await page.assertDisabled(language)
    await text.press('Control+Enter')
    await page.assertText(status, 'Saved')
    await language.click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()
    await page.assertVisible(page.getByRole('button', { name: 'Langue: Français', exact: true }))
  })

  test('blocks switching after a failed autosave on desktop and phone', async (ctx) => {
    const { page, title } = await openFailedDraft(ctx)
    await page.assertDisabled(page.getByRole('button', { name: 'Language: English', exact: true }))
    await page.assertInputValue(title, 'Keep this title')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByTestId('editor-file-menu').click()
    await page.assertDisabled(page.getByRole('menuitem', { name: 'Français', exact: true }))
  })

  test('blocks switching while a dismissed conflict still needs resolution', async (ctx) => {
    // @ts-ignore
    using fakeDisk = drive.fake('fs')
    const { page, title, editorPath } = await openSavedDraft(ctx)
    const other = await ctx.visit(editorPath)
    const otherTitle = other.getByTestId('editor-title-input')
    await otherTitle.fill('New revision')
    await otherTitle.press('Control+s')
    await other.assertText(other.getByTestId('cloud-save-status'), 'Saved')
    await title.fill('My revision')
    await title.press('Control+s')
    await page.assertVisible(page.getByTestId('cloud-conflict-modal'))
    await page.keyboard.press('Escape')
    await page.assertDisabled(page.getByRole('button', { name: 'Language: English', exact: true }))
    await page.assertInputValue(title, 'My revision')
  })

  test('recovers the guest draft without repeating the new draft action', async ({
    visit,
    route,
  }) => {
    const page = await visit(`${route('localized.editor', { locale: 'en' })}?draft=new`)
    const title = page.getByTestId('editor-title-input')
    await title.fill('Guest edition')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.getByRole('button', { name: 'Language: English', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()
    await page.assertPath(route('localized.editor', { locale: 'fr' }))
    await page.assertInputValue(title, 'Guest edition')
    await page.assertNotExists(page.getByRole('dialog'))
  })

  test('keeps the active template category while translating the gallery', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.templates', { locale: 'en' }))
    await page.setViewportSize({ width: 760, height: 900 })
    await page.getByRole('button', { name: 'Drawing', exact: true }).click()
    await page
      .getByRole('banner')
      .getByRole('button', { name: 'Language: English', exact: true })
      .click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()
    await page.assertPath(route('localized.templates', { locale: 'fr' }))
    await page.assertVisible(
      page.getByRole('button', { name: 'Dessin', pressed: true, exact: true })
    )
    await page.assertNotExists(page.getByTestId('template-card-photo-zine'))
  })

  test('translates a failed template download when changing language', async ({ visit, route }) => {
    const page = await visit(route('localized.templates', { locale: 'en' }))
    await page.route('**/jspdf.js*', (request) => request.abort('connectionfailed'), { times: 1 })
    await page.getByRole('button', { name: 'Download blank A4 PDF', exact: true }).click()
    const alert = page.getByRole('alert')
    await page.assertText(alert, 'Could not generate the blank template PDF. Please try again.')
    await page
      .getByRole('banner')
      .getByRole('button', { name: 'Language: English', exact: true })
      .click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()
    await page.assertPath(route('localized.templates', { locale: 'fr' }))
    await page.assertText(alert, 'Impossible de générer le gabarit PDF. Réessayez.')
  })

  test('keeps only the selected sign-up plan on a phone', async ({ visit, route, assert }) => {
    const page = await visit(`${route('accounts.create')}?plan=once&other=ignored`)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Idioma: Español', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Português (Brasil)', exact: true }).click()
    await page.assertPath(route('localized.accounts.create', { locale: 'pt-br' }))
    assert.equal(new URL(page.url()).search, '?plan=once')
    await page.assertVisible(
      page.getByText(
        'Depois de entrar, você poderá revisar o plano Pro Vitalício antes de pagar.',
        { exact: true }
      )
    )
  })

  test('keeps only the library page and page size in the account menu', async ({
    assert,
    browserContext,
    visit,
    route,
  }) => {
    const author = await UserFactory.create()
    await createDraftZineForUser(author, 'First edition')
    await createDraftZineForUser(author, 'Second edition')
    await browserContext.loginAs(author)
    const page = await visit(`${route('zines.index')}?page=2&perPage=1&other=ignored`)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Cuenta', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()
    await page.assertPath(route('localized.zines.index', { locale: 'fr' }))
    assert.equal(new URL(page.url()).search, '?page=2&perPage=1')
    await page.assertVisible(page.getByRole('heading', { name: 'First edition', exact: true }))
    await page.assertNotExists(page.getByRole('heading', { name: 'Second edition', exact: true }))
  })

  test('avoids unrelated locale links in the admin account menu and footer', async ({
    browserContext,
    visit,
    route,
  }) => {
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.ensureAdmin())
    await browserContext.loginAs(admin)
    const page = await visit(`${route('admin_zines.index')}?q=press&status=draft`)
    await page.getByRole('button', { name: 'Cuenta', exact: true }).click()
    await page.assertVisible(page.getByRole('menuitem', { name: 'Moderación', exact: true }))
    await page.assertNotExists(page.getByRole('menuitem', { name: 'English', exact: true }))
    const footer = page.getByRole('contentinfo')
    await page.assertNotExists(footer.getByText('English', { exact: true }))
    await page.assertNotExists(footer.getByRole('button', { name: 'Idioma: Español', exact: true }))
    await page.assertQueryString({ q: 'press', status: 'draft' })
  })
})
