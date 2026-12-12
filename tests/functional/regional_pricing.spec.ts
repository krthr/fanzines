import { mkdtempDisposable, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { urlFor } from '@adonisjs/core/services/url_builder'
import limiter from '@adonisjs/limiter/services/main'
import billingConfig from '#config/billing'
import PolarGatewayService from '#services/polar_gateway_service'
import { extractInertiaPageFromHtml, useTestProPricing } from '#tests/helpers/entitlement_fixtures'
import { FakePolarGatewayService } from '#tests/helpers/fake_polar_gateway'
import { signInTestUser } from '#tests/helpers/zine_fixtures'
import type { ProPrice } from '../../types/billing.js'

const baseOrigin = `http://${process.env.HOST ?? '127.0.0.1'}:${process.env.PORT}`

test.group('Regional Pro prices', (group) => {
  group.setup(useTestProPricing)
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))
  group.each.setup(() => {
    const { pricingFile, trustCloudflareHeaders } = billingConfig
    return () => {
      billingConfig.pricingFile = pricingFile
      billingConfig.trustCloudflareHeaders = trustCloudflareHeaders
    }
  })

  test('shows {currency} for {country} with trusted headers set to {trust}')
    .with([
      { country: 'CO', trust: true, currency: 'COP', annual: 'COP 19,900', once: 'COP 59,900' },
      { country: 'JP', trust: true, currency: 'JPY', annual: '¥1,100', once: '¥3,300' },
      { country: 'ES', trust: true, currency: 'EUR', annual: '€9.99', once: '€29.99' },
      ...['XX', 'T1', 'CA', 'CO,BR'].map((country) => ({
        country,
        trust: true,
        currency: 'USD',
        annual: '$9.99',
        once: '$29.99',
      })),
      { country: 'CO', trust: false, currency: 'USD', annual: '$9.99', once: '$29.99' },
    ])
    .run(async ({ assert }, row) => {
      billingConfig.trustCloudflareHeaders = row.trust
      const proUrl = baseOrigin + urlFor('localized.pro_pages.show', { locale: 'en' })
      const response = await fetch(proUrl, { headers: { 'CF-IPCountry': row.country } })
      assert.equal(response.status, 200)
      assert.include(response.headers.get('cache-control') ?? '', 'no-store')
      const { props } = extractInertiaPageFromHtml<{
        prices: Record<'annual' | 'once', { raw: ProPrice; formatted: string }>
      }>(await response.text())
      for (const plan of ['annual', 'once'] as const) {
        assert.equal(props.prices[plan].raw.currency, row.currency)
        assert.equal(props.prices[plan].formatted.replaceAll('\u00a0', ' '), row[plan])
      }
    })

  test('ignores client price and country fields for {plan} with trust set to {trust}')
    .with([
      { plan: 'annual', trust: true, currency: 'COP', amount: 1990000 },
      { plan: 'once', trust: true, currency: 'COP', amount: 5990000 },
      { plan: 'once', trust: false, currency: 'USD', amount: 2999 },
    ])
    .run(async ({ assert, swap }, row) => {
      billingConfig.trustCloudflareHeaders = row.trust
      const polar = new FakePolarGatewayService()
      // Replace the external Polar checkout API.
      swap(PolarGatewayService, polar)
      const { headers } = await signInTestUser(baseOrigin, 'regional@example.com')
      const response = await fetch(baseOrigin + urlFor.post('billing_checkouts.store').url, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          'X-Inertia': 'true',
          'CF-IPCountry': 'CO',
          'CF-Connecting-IP': '203.0.113.7',
        },
        body: JSON.stringify({
          plan: row.plan,
          country: 'IN',
          currency: 'INR',
          amount: 1,
          headers: { 'cf-ipcountry': 'IN' },
        }),
        redirect: 'manual',
      })
      assert.equal(response.status, 409)
      const checkout = polar.checkouts[0].request
      const expected = [{ currency: row.currency, amount: row.amount }]
      if (row.trust) expected.push({ currency: 'USD', amount: row.plan === 'annual' ? 999 : 2999 })
      assert.deepEqual(checkout.prices, expected)
      assert.equal(checkout.customerIpAddress, row.trust ? '203.0.113.7' : undefined)
    })

  test('removing a market invalidates an open quote and shows the default on refresh', async ({
    assert,
    swap,
  }) => {
    // flow-allow testing.md: use a disposable directory for live edits without changing the app catalog or installing a filesystem plugin
    await using directory = await mkdtempDisposable(join(tmpdir(), 'pro-pricing-'))
    billingConfig.pricingFile = pathToFileURL(join(directory.path, 'pro.json'))
    const fallback = { currency: 'USD', annual: 925, once: 2900 }
    const market = { countries: ['CA'], currency: 'USD', annual: 700, once: 2100 }
    await writeFile(
      billingConfig.pricingFile,
      JSON.stringify({ default: fallback, markets: [market] })
    )
    // Replace the external Polar checkout API.
    swap(PolarGatewayService, new FakePolarGatewayService())
    const { headers } = await signInTestUser(baseOrigin, 'catalog@example.com')
    const visitor = { 'Cookie': headers.Cookie, 'CF-IPCountry': 'CA' }
    const proUrl = baseOrigin + urlFor('localized.pro_pages.show', { locale: 'en' })
    const initial = await fetch(proUrl, { headers: visitor })
    const { props } = extractInertiaPageFromHtml<{ prices: { annual: { raw: ProPrice } } }>(
      await initial.text()
    )
    assert.deepEqual(props.prices.annual.raw, { currency: 'USD', amount: 700 })

    await writeFile(billingConfig.pricingFile, JSON.stringify({ default: fallback, markets: [] }))
    const response = await fetch(baseOrigin + urlFor.post('billing_checkouts.store').url, {
      method: 'POST',
      headers: { ...headers, ...visitor, 'Content-Type': 'application/json', 'Referer': proUrl },
      body: JSON.stringify({ plan: 'annual', expectedPrice: props.prices.annual.raw }),
      redirect: 'manual',
    })
    assert.equal(response.status, 302)
    assert.equal(new URL(response.headers.get('location')!, baseOrigin).href, proUrl)
    const refreshed = await fetch(proUrl, { headers: visitor })
    const updated = extractInertiaPageFromHtml<{ prices: { annual: { formatted: string } } }>(
      await refreshed.text()
    )
    assert.equal(updated.props.prices.annual.formatted, '$9.25')
  })
})
