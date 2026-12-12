import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { UserFactory } from '#database/factories/user_factory'
import {
  grantCanceledAnnualInGracePeriod,
  grantManualCompPro,
  grantProLifetime,
  seedAssetsSummingToBytes,
  seedDraftZinesForUser,
} from '#tests/helpers/entitlement_fixtures'
import { createDraftZineForUser } from '#tests/helpers/zine_fixtures'

test.group('My fanzines dashboard', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))
  // WebKit rejects the default Japa cookie domain when it includes the test server port.
  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )

  test('offers a single creation link and templates for an empty Free library', async ({
    browserContext,
    visit,
    route,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('zines.index'))
    await page.setViewportSize({ width: 375, height: 812 })
    await page.assertVisible(page.getByRole('link', { name: 'Nuevo fanzine', exact: true }))
    await page.assertVisible(page.getByRole('link', { name: 'Ver plantillas', exact: true }))
    await page.assertVisible(page.getByText('Gratis', { exact: true }))
    await page.assertTextContains(
      page.getByRole('meter', { name: 'Fanzines', exact: true }),
      '0 / 10'
    )
    await page.assertTextContains(
      page.getByRole('meter', { name: 'Espacio', exact: true }),
      '0B / 50MB'
    )
    await page.assertNotExists(page.getByText('Casi al límite', { exact: true }))
  })

  test('warns only about {resource} ({warning}) on a populated Free dashboard')
    .with([
      {
        resource: 'Fanzines',
        count: 8,
        bytes: 40 * 1024 * 1024 - 1,
        warning: 'Almost full',
        percent: '80',
        value: '8 / 10',
      },
      {
        resource: 'Storage',
        count: 7,
        bytes: 40 * 1024 * 1024,
        warning: 'Almost full',
        percent: '80',
        value: '40MB / 50MB',
      },
      {
        resource: 'Fanzines',
        count: 10,
        bytes: 0,
        warning: 'Limit reached',
        percent: '100',
        value: '10 / 10',
      },
      {
        resource: 'Storage',
        count: 1,
        bytes: 50 * 1024 * 1024,
        warning: 'Limit reached',
        percent: '100',
        value: '50MB / 50MB',
      },
    ])
    .run(
      async (
        { assert, browserContext, visit, route },
        { resource, count, bytes, warning, percent, value }
      ) => {
        const user = await UserFactory.create()
        await seedDraftZinesForUser(user, count)
        await seedAssetsSummingToBytes(user, bytes)
        await browserContext.loginAs(user)
        const page = await visit(route('localized.zines.index', { locale: 'en' }))
        await page.setViewportSize({ width: 320, height: 640 })
        await page.assertVisible(page.getByRole('heading', { name: 'Seeded Zine #1', exact: true }))
        const meter = page.getByRole('meter', { name: resource, exact: true })
        await page.assertTextContains(meter, warning)
        assert.equal(await meter.getAttribute('aria-valuenow'), percent)
        assert.equal(await meter.getAttribute('aria-valuetext'), value)
        const other = resource === 'Storage' ? 'Fanzines' : 'Storage'
        await page.assertNotExists(
          page
            .getByRole('meter', { name: other, exact: true })
            .getByText(/Almost full|Limit reached/)
        )
      }
    )

  test('omits the upgrade link from the initial pending checkout HTML', async ({
    assert,
    browserContext,
    route,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const response = await browserContext.request.get(
      route('localized.zines.index', { locale: 'en' }),
      {
        params: { checkout: 'success' },
      }
    )
    assert.equal(response.status(), 200)
    const html = await response.text()
    assert.notInclude(html, 'data-testid="zines-upgrade-link"')
    assert.include(html, 'data-testid="checkout-return-banner"')
  })

  test('hides the upgrade link until the pending checkout notice is dismissed', async ({
    browserContext,
    visit,
    route,
  }) => {
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(`${route('localized.zines.index', { locale: 'en' })}?checkout=success`)
    await page.setViewportSize({ width: 390, height: 844 })
    const banner = page.getByTestId('checkout-return-banner')
    await page.assertVisible(banner.getByRole('button', { name: 'Refresh status', exact: true }))
    const upgrade = page.getByRole('link', { name: 'Upgrade to Pro', exact: true })
    await page.assertNotExists(upgrade)
    await banner.getByRole('button', { name: 'Close', exact: true }).click()
    await page.assertVisible(upgrade)
    await upgrade.click()
    await page.assertPath(route('localized.pro_pages.show', { locale: 'en' }))
  })

  test('retains the cancellation date and billing options during annual access', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    await grantCanceledAnnualInGracePeriod(user, {
      currentPeriodEnd: DateTime.local(2099, 6, 15, 12),
    })
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const account = page.getByRole('complementary', { name: 'Plan and billing', exact: true })
    await page.assertVisible(account.getByText('Cancels on Jun 15, 2099', { exact: true }))
    await page.assertVisible(account.getByRole('button', { name: 'Manage billing', exact: true }))
    await page.assertVisible(account.getByRole('link', { name: 'Switch to Lifetime', exact: true }))
  })

  test('warns on account-wide Pro usage even when the library spans many pages', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    await grantManualCompPro(user)
    await seedDraftZinesForUser(user, 160)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const count = page.getByRole('meter', { name: 'Fanzines', exact: true })
    await page.assertTextContains(count, '160 / 200')
    await page.assertTextContains(count, 'Almost full')
  })

  test('omits the billing portal for complimentary Pro access', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    await grantManualCompPro(user)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const account = page.getByRole('complementary', { name: 'Plan and billing', exact: true })
    await page.assertVisible(account.getByText('Pro Lifetime', { exact: true }))
    await page.assertNotExists(account.getByRole('button', { name: 'Manage billing', exact: true }))
  })

  test('keeps billing available without an upgrade for lifetime access', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    await grantProLifetime(user)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const account = page.getByRole('complementary', { name: 'Plan and billing', exact: true })
    await page.assertVisible(account.getByText('Pro Lifetime', { exact: true }))
    await page.assertVisible(account.getByRole('button', { name: 'Manage billing', exact: true }))
    await page.assertNotExists(account.getByRole('link'))
  })

  test('uses Pro limits without warning at the Free caps for lifetime access', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    await grantProLifetime(user)
    await seedDraftZinesForUser(user, 10)
    await seedAssetsSummingToBytes(user, 50 * 1024 * 1024)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.assertTextContains(
      page.getByRole('meter', { name: 'Fanzines', exact: true }),
      '10 / 200'
    )
    await page.assertTextContains(
      page.getByRole('meter', { name: 'Storage', exact: true }),
      '50MB / 1GB'
    )
    await page.assertNotExists(page.getByText(/Almost full|Limit reached/))
  })

  test('flashes an English confirmation when renaming a zine from the English dashboard', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    const zine = await createDraftZineForUser(user, 'Issue Zero')
    await browserContext.loginAs(user)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.getByTestId(`zine-menu-${zine.id}`).click()
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    await page.getByLabel('Fanzine title', { exact: true }).fill('Issue One')
    await page.getByRole('button', { name: 'Save name', exact: true }).click()

    await page.assertVisible(page.getByRole('heading', { name: 'Issue One', exact: true }))
    await page.assertVisible(page.getByText('Fanzine renamed', { exact: true }))
    await page.assertNotExists(page.getByText('Fanzine renombrado', { exact: true }))
  })

  test('preserves the zine document locale when renaming from a different UI locale', async ({
    browserContext,
    visit,
    route,
    db,
  }) => {
    const user = await UserFactory.create()
    const zine = await createDraftZineForUser(user, 'Edición uno', { locale: 'es' })
    await browserContext.loginAs(user)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.getByTestId(`zine-menu-${zine.id}`).click()
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    await page.getByLabel('Fanzine title', { exact: true }).fill('Edición dos')
    await page.getByRole('button', { name: 'Save name', exact: true }).click()

    await page.assertVisible(page.getByRole('heading', { name: 'Edición dos', exact: true }))
    await db.assertHas('zines', { id: zine.id, title: 'Edición dos', locale: 'es' })
  })

  test('flashes an English confirmation when duplicating a zine from the English dashboard', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    const zine = await createDraftZineForUser(user, 'Edición uno', { locale: 'es' })
    await browserContext.loginAs(user)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.getByTestId(`zine-menu-${zine.id}`).click()
    await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click()

    await page.assertVisible(page.getByText('Fanzine duplicated', { exact: true }))
    await page.assertNotExists(page.getByText('Fanzine duplicado', { exact: true }))
  })

  test('uses the UI locale for the copy title when duplicating a zine without a document locale', async ({
    browserContext,
    visit,
    route,
  }) => {
    const user = await UserFactory.create()
    const zine = await createDraftZineForUser(user, 'Loose Sketch', { locale: null })
    await browserContext.loginAs(user)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.getByTestId(`zine-menu-${zine.id}`).click()
    await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click()

    await page.assertVisible(page.getByRole('heading', { name: 'Loose Sketch (copy)', exact: true }))
    await page.assertNotExists(
      page.getByRole('heading', { name: 'Loose Sketch (copia)', exact: true })
    )
  })

  test('flashes an English quota error when duplicating at the Free draft limit from the English dashboard', async ({
    browserContext,
    visit,
    route,
    db,
  }) => {
    const user = await UserFactory.create()
    const zine = await createDraftZineForUser(user, 'Capped Zine')
    await seedDraftZinesForUser(user, 9)
    await browserContext.loginAs(user)

    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.getByTestId(`zine-menu-${zine.id}`).click()
    await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click()

    await page.assertVisible(
      page.getByText('You have reached the maximum of 10 saved fanzines.', { exact: true })
    )
    await page.assertNotExists(
      page.getByText('Alcanzaste el límite de 10 fanzines guardados.', { exact: true })
    )
    await db.assertCount('zines', 10)
  })
})
