import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { UserFactory } from '#database/factories/user_factory'
import {
  grantCanceledAnnualInGracePeriod,
  grantManualCompPro,
  grantProLifetime,
  seedAssetsSummingToBytes,
  seedDraftZinesForUser,
} from '#tests/helpers/entitlement_fixtures'

test.group('My fanzines dashboard', (group) => {
  group.each.setup(() => testUtils.db().truncate())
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
      { resource: 'Fanzines', count: 8, bytes: 40 * 1024 * 1024 - 1, warning: 'Almost full' },
      { resource: 'Storage', count: 7, bytes: 40 * 1024 * 1024, warning: 'Almost full' },
      { resource: 'Fanzines', count: 10, bytes: 0, warning: 'Limit reached' },
      { resource: 'Storage', count: 1, bytes: 50 * 1024 * 1024, warning: 'Limit reached' },
    ])
    .run(async ({ browserContext, visit, route }, { resource, count, bytes, warning }) => {
      const user = await UserFactory.create()
      await seedDraftZinesForUser(user, count)
      await seedAssetsSummingToBytes(user, bytes)
      await browserContext.loginAs(user)
      const page = await visit(route('localized.zines.index', { locale: 'en' }))
      await page.setViewportSize({ width: 320, height: 640 })
      await page.assertVisible(page.getByRole('heading', { name: 'Seeded Zine #1', exact: true }))
      await page.assertTextContains(
        page.getByRole('meter', { name: resource, exact: true }),
        warning
      )
      const other = resource === 'Storage' ? 'Fanzines' : 'Storage'
      await page.assertNotExists(
        page.getByRole('meter', { name: other, exact: true }).getByText(/Almost full|Limit reached/)
      )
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
    await grantCanceledAnnualInGracePeriod(user)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    const account = page.getByRole('complementary', { name: 'Plan and billing', exact: true })
    await page.assertTextContains(account, 'Cancels on')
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
    await page.assertNotExists(page.getByRole('button', { name: 'Manage billing', exact: true }))
  })

  test('uses Pro limits and keeps billing available without an upgrade for lifetime access', async ({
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
    const account = page.getByRole('complementary', { name: 'Plan and billing', exact: true })
    await page.assertVisible(account.getByText('Pro Lifetime', { exact: true }))
    await page.assertVisible(account.getByRole('button', { name: 'Manage billing', exact: true }))
    await page.assertNotExists(account.getByRole('link'))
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
})
