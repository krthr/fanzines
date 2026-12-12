import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { urlFor } from '@adonisjs/core/services/url_builder'
import limiter from '@adonisjs/limiter/services/main'
import billingConfig from '#config/billing'
import { UserFactory } from '#database/factories/user_factory'
import PolarGatewayService from '#services/polar_gateway_service'
import {
  grantCanceledAnnualInGracePeriod,
  grantProAnnual,
  grantProLifetime,
} from '#tests/helpers/entitlement_fixtures'
import { FakePolarGatewayService, signPolarWebhookRequest } from '#tests/helpers/fake_polar_gateway'

test.group('Annual to lifetime upgrade', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  // WebKit rejects the default test cookie domain when it includes the HTTP port.
  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )
  group.each.setup(() => () => limiter.clear(['memory']))

  test('shows the separate annual renewal before checkout and waits for lifetime confirmation', async ({
    visit,
    route,
    browserContext,
    swap,
  }) => {
    const user = await UserFactory.create()
    await grantProAnnual(user)
    await browserContext.loginAs(user)
    // Stub Polar checkout with a link back to the URL supplied by the app.
    const polar = new FakePolarGatewayService()
    swap(PolarGatewayService, polar)
    const page = await visit(route('localized.pro_pages.show', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    const origin = new URL(page.url()).origin
    await page.route('https://sandbox.polar.sh/checkout/**', async (intercepted) => {
      const url = new URL(polar.checkouts[0].request.successUrl)
      await intercepted.fulfill({
        contentType: 'text/html',
        body: `<a href="${origin}${url.pathname}${url.search}">Return to Fanzines</a>`,
      })
    })

    const banner = page.getByTestId('pro-status-banner')
    const card = page.getByTestId('plan-card-once')
    const upgrade = { name: 'Upgrade to Lifetime ($29.99 once)', exact: true }
    await page.assertTextContains(banner, 'Pro Annual renews separately on')
    await page.assertVisible(banner.getByRole('button', upgrade))
    await page.assertTextContains(card, 'Cancel it in Polar to avoid another annual charge.')
    await page.assertVisible(card.getByRole('button', { name: 'Manage billing', exact: true }))
    await card.getByRole('button', upgrade).click()
    await page.getByRole('link', { name: 'Return to Fanzines', exact: true }).click()

    await page.waitForURL(
      (url) => url.pathname === '/en/zines' && !url.searchParams.has('checkout')
    )
    const returned = page.getByTestId('checkout-return-banner')
    await page.assertTextContains(returned, 'Awaiting confirmation of Pro Lifetime ($29.99 once)')
    await page.assertTextContains(returned, 'Pro Annual renews separately on')
    await page.assertVisible(returned.getByRole('button', { name: 'Refresh status', exact: true }))
    await page.assertNotExists(page.getByTestId('zines-lifetime-link'))

    const body = JSON.stringify({
      type: 'order.paid',
      data: {
        id: 'ord_upgrade',
        product_id: billingConfig.products.once,
        customer: { external_id: String(user.id) },
      },
    })
    await browserContext.request.post(urlFor.post('receive_polar_webhook').url, {
      headers: signPolarWebhookRequest(body),
      data: body,
    })

    await returned
      .getByText('Pro Lifetime is active ($29.99 once)', { exact: true })
      .waitFor({ timeout: 10_000 })
    await page.assertTextContains(returned, 'Check renewal in Polar and cancel it separately')
    await page.assertNotExists(
      returned.getByRole('button', { name: 'Refresh status', exact: true })
    )
  })

  test('shows an already disabled renewal at checkout and while the upgrade is pending', async ({
    visit,
    route,
    browserContext,
  }) => {
    const user = await UserFactory.create()
    await grantCanceledAnnualInGracePeriod(user)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.pro_pages.show', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.assertTextContains(
      page.getByTestId('pro-status-banner'),
      'Annual renewal is already off.'
    )
    await page.assertTextContains(page.getByTestId('plan-card-once'), 'Pro Annual ends on')

    const returned = await visit(
      `${route('localized.zines.index', { locale: 'en' })}?checkout=lifetime-upgrade`
    )
    const banner = returned.getByTestId('checkout-return-banner')
    await returned.assertTextContains(banner, 'Annual renewal is already off.')
    await banner.getByRole('button', { name: 'Refresh status', exact: true }).click()
    await returned.assertTextContains(banner, 'Awaiting confirmation of Pro Lifetime')
  })

  test('offers the billing portal when lifetime is already confirmed on return', async ({
    visit,
    route,
    browserContext,
    swap,
  }) => {
    const user = await UserFactory.create()
    await grantProLifetime(user)
    await browserContext.loginAs(user)
    // Stub the Polar customer portal and its external navigation.
    swap(PolarGatewayService, new FakePolarGatewayService())
    const page = await visit(`${route('zines.index')}?checkout=lifetime-upgrade`)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.route('https://sandbox.polar.sh/portal/**', (intercepted) =>
      intercepted.fulfill({ status: 200, body: 'Portal de Polar' })
    )
    const banner = page.getByTestId('checkout-return-banner')
    await page.assertTextContains(banner, 'Pro de por vida activo (pago único de $29.99)')
    await page.assertTextContains(banner, 'Revisa la renovación en Polar')
    await banner.getByRole('button', { name: 'Gestionar facturación', exact: true }).click()
    await page.waitForURL('https://sandbox.polar.sh/portal/**')
  })
})
