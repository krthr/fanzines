import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { UserFactory } from '#database/factories/user_factory'
import Role from '#models/role'
import { Roles } from '#values/roles'
import { grantProAnnual } from '#tests/helpers/entitlement_fixtures'

test.group('Site header', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )

  test('keeps guest navigation available without a second editor action on {name}')
    .with([
      { name: 'localized.home' as const, width: 320 },
      { name: 'localized.templates' as const, width: 760 },
      { name: 'localized.pro_pages.show' as const, width: 1280 },
    ])
    .run(async ({ visit, route }, { name, width }) => {
      const page = await visit(route(name, { locale: 'en' }))
      await page.setViewportSize({ width, height: 800 })
      const header = page.getByRole('banner')
      await page.assertVisible(header.getByRole('link', { name: 'Templates', exact: true }))
      await page.assertVisible(header.getByRole('link', { name: 'Guide', exact: true }))
      await page.assertVisible(header.getByRole('link', { name: 'Pro', exact: true }))
      await page.assertVisible(header.getByRole('link', { name: 'Log in', exact: true }))
      await page.assertVisible(
        header.getByRole('button', { name: 'Language: English', exact: true })
      )
      await page.assertNotExists(header.getByRole('link', { name: 'Open editor', exact: true }))
      await page.assertNotExists(header.getByRole('button', { name: 'Account', exact: true }))
    })

  test('leaves Nuevo fanzine as the only editor entry on the dashboard', async ({
    browserContext,
    visit,
    route,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('home'))
    await page.setViewportSize({ width: 320, height: 640 })
    await page.getByRole('link', { name: 'Mis fanzines', exact: true }).click()
    await page.assertPath(route('zines.index'))
    await page.assertNotExists(page.getByRole('link', { name: 'Abrir editor', exact: true }))
    await page.getByRole('link', { name: 'Nuevo fanzine', exact: true }).click()
    await page.assertPath(route('editor'))
  })

  test('keeps moderation out of a regular member’s account menu', async ({
    browserContext,
    visit,
    route,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.assertVisible(page.getByRole('menu', { name: 'Account', exact: true }))
    await page.assertNotExists(page.getByText('Moderation', { exact: true }))
  })

  test('moves focus through member actions and returns it on Escape', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.home', { locale: 'en' }))
    const account = page.getByRole('button', { name: 'Account', exact: true })
    await account.press('Enter')
    await page.assertVisible(page.getByRole('menu', { name: 'Account', exact: true }))
    const focused = page.locator(':focus')
    await page.assertVisible(
      page.getByRole('menuitem', { name: 'Plan and billing', exact: true }).and(focused)
    )
    assert.equal(await account.getAttribute('aria-expanded'), 'true')
    await page.keyboard.press('ArrowUp')
    await page.assertVisible(
      page.getByRole('menuitem', { name: 'Log out', exact: true }).and(focused)
    )
    await page.keyboard.press('Escape')
    await page.assertNotExists(page.getByRole('menu'))
    await page.assertVisible(account.and(focused))
    assert.equal(await account.getAttribute('aria-expanded'), 'false')
  })

  test('continues tabbing from the account trigger after leaving the menu', async ({
    browserContext,
    visit,
    route,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.guide', { locale: 'en' }))
    await page.getByRole('button', { name: 'Account', exact: true }).press('Space')
    await page.assertVisible(page.getByRole('menu'))
    // On macOS, WebKit includes links in the tab order with Option-Tab.
    const needsOption =
      process.platform === 'darwin' && page.context().browser()?.browserType().name() === 'webkit'
    await page.keyboard.press(needsOption ? 'Alt+Tab' : 'Tab')
    await page.assertNotExists(page.getByRole('menu'))
    await page.assertVisible(
      page
        .getByRole('banner')
        .getByRole('link', { name: 'Open editor', exact: true })
        .and(page.locator(':focus'))
    )
  })

  test('opens the localized plan controls without starting a billing session', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    await grantProAnnual(user)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.templates', { locale: 'en' }))
    await page.assertNotExists(
      page.getByRole('banner').getByRole('link', { name: 'Pro', exact: true })
    )
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Plan and billing', exact: true }).click()
    await page.assertPath(route('localized.pro_pages.show', { locale: 'en' }))
    await page.assertVisible(page.getByTestId('pro-manage-billing-btn'))
    await page.assertNotExists(page.getByRole('menu'))
  })

  test('lets an admin reach moderation from the account menu', async ({
    browserContext,
    visit,
    route,
  }) => {
    await testUtils.db().seed()
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.findByOrFail('name', Roles.ADMIN))
    await browserContext.loginAs(admin)
    const page = await visit(route('home'))
    await page.setViewportSize({ width: 568, height: 320 })
    await page.getByRole('button', { name: 'Cuenta', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Moderación', exact: true }).click()
    await page.assertPath(route('admin_zine_publications.index'))
  })

  test('switches dashboard language to {language} from the account menu')
    .with([
      { language: 'English', locale: 'en', account: 'Account' },
      { language: 'Français', locale: 'fr', account: 'Compte' },
      { language: 'Português (Brasil)', locale: 'pt-br', account: 'Conta' },
    ])
    .run(async ({ browserContext, visit, route }, { language, locale, account }) => {
      await browserContext.loginAs(await UserFactory.create())
      const page = await visit(route('zines.index'))
      await page.setViewportSize({ width: 360, height: 640 })
      await page.getByRole('button', { name: 'Cuenta', exact: true }).click()
      await page.getByRole('menuitem', { name: language, exact: true }).click()
      await page.assertPath(route('localized.zines.index', { locale }))
      await page.assertVisible(page.getByRole('button', { name: account, exact: true }))
      await page.assertNotExists(page.getByRole('menu'))
    })

  test('dismisses the account menu on an outside tap', async ({ browser, route }) => {
    await using context = await browser.newContext({
      baseURL: `http://${process.env.HOST}:${process.env.PORT}`,
      hasTouch: true,
      viewport: { width: 320, height: 568 },
    })
    await context.initiateSession({ domain: process.env.HOST })
    await context.loginAs(await UserFactory.create())
    const page = await context.visit(route('zines.index'))
    await page.getByRole('button', { name: 'Cuenta', exact: true }).tap()
    await page.assertVisible(page.getByRole('menu', { name: 'Cuenta', exact: true }))
    await page.getByRole('heading', { name: 'Mis fanzines', exact: true }).tap()
    await page.assertNotExists(page.getByRole('menu'))
  })

  test('lets an admin tap the last account action on a landscape phone', async ({
    browser,
    route,
  }) => {
    await testUtils.db().seed()
    const admin = await UserFactory.create()
    await admin.assignRole(await Role.findByOrFail('name', Roles.ADMIN))
    await using context = await browser.newContext({
      baseURL: `http://${process.env.HOST}:${process.env.PORT}`,
      hasTouch: true,
      viewport: { width: 568, height: 320 },
    })
    await context.initiateSession({ domain: process.env.HOST })
    await context.loginAs(admin)
    const page = await context.visit(route('zines.index'))
    await page.getByRole('button', { name: 'Cuenta', exact: true }).tap()
    await page.getByRole('menuitem', { name: 'Salir', exact: true }).tap()
    await page.assertPath(route('home'))
    await page.assertVisible(page.getByRole('link', { name: 'Entrar', exact: true }))
  })
})
