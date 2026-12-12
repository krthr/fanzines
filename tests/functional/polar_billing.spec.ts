import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { urlFor } from '@adonisjs/core/services/url_builder'
import limiter from '@adonisjs/limiter/services/main'
import billingConfig from '#config/billing'
import UserEntitlement from '#models/user_entitlement'
import PolarGatewayService from '#services/polar_gateway_service'
import { BillingKind } from '#values/billing_kind'
import { EntitlementStatus } from '#values/entitlement_status'
import { UserPlan } from '#values/user_plan'
import {
  extractInertiaPageFromHtml,
  grantProAnnual,
  grantProLifetime,
} from '#tests/helpers/entitlement_fixtures'
import { FakePolarGatewayService, signPolarWebhookRequest } from '#tests/helpers/fake_polar_gateway'
import { useFakePostHog } from '#tests/helpers/fake_posthog'
import type { ZinesIndexTestProps } from '#tests/helpers/types'
import { signInTestUser } from '#tests/helpers/zine_fixtures'

const baseOrigin = `http://${process.env.HOST ?? '127.0.0.1'}:${process.env.PORT}`

test.group('Polar.sh checkouts and customer portal', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => limiter.clear(['memory']))

  test('redirects guests away from billing checkout and portal', async ({ assert }) => {
    const guestRes = await fetch(`${baseOrigin}${urlFor('localized.home', { locale: 'en' })}`)
    const cookieJar = new Map<string, string>()
    for (const raw of guestRes.headers.getSetCookie()) {
      const [pair] = raw.split(';')
      const eq = pair.indexOf('=')
      if (eq > 0) {
        cookieJar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
      }
    }
    const xsrf = cookieJar.get('XSRF-TOKEN')
    const guestHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'Cookie': [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
      ...(xsrf ? { 'X-XSRF-TOKEN': decodeURIComponent(xsrf) } : {}),
    }

    const checkoutRes = await fetch(`${baseOrigin}${urlFor.post('billing_checkouts.store').url}`, {
      method: 'POST',
      headers: guestHeaders,
      body: JSON.stringify({ plan: 'annual' }),
      redirect: 'manual',
    })
    assert.equal(checkoutRes.status, 302)
    assert.include(checkoutRes.headers.get('location') ?? '', '/login')

    const portalRes = await fetch(
      `${baseOrigin}${urlFor.post('billing_portal_sessions.store').url}`,
      {
        method: 'POST',
        headers: guestHeaders,
        redirect: 'manual',
      }
    )
    assert.equal(portalRes.status, 302)
    assert.include(portalRes.headers.get('location') ?? '', '/login')
  })

  test('rejects invalid checkout plan values with 422', async ({ assert, swap }) => {
    const fakeGateway = new FakePolarGatewayService()
    // Swap wraps the external Polar HTTP API
    swap(PolarGatewayService, fakeGateway)
    const { headers } = await signInTestUser(baseOrigin, 'invalid-plan@example.com')

    const res = await fetch(`${baseOrigin}${urlFor.post('billing_checkouts.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'monthly' }),
    })

    assert.equal(res.status, 422)
    assert.lengthOf(fakeGateway.checkouts, 0)
  })

  test('creates an annual Polar checkout session and returns an Inertia external location', async ({
    assert,
    swap,
  }) => {
    const fakeGateway = new FakePolarGatewayService()
    // Swap wraps the external Polar HTTP API
    swap(PolarGatewayService, fakeGateway)
    const fakePostHog = useFakePostHog()
    const { user, headers } = await signInTestUser(baseOrigin, 'checkout-annual@example.com')
    fakePostHog.events = []

    const res = await fetch(`${baseOrigin}${urlFor.post('billing_checkouts.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', 'X-Inertia': 'true' },
      body: JSON.stringify({ plan: 'annual' }),
      redirect: 'manual',
    })

    assert.equal(res.status, 409)
    assert.lengthOf(fakeGateway.checkouts, 1)
    assert.equal(res.headers.get('x-inertia-location'), fakeGateway.checkouts[0].response.url)
    assert.equal(fakeGateway.checkouts[0].request.userId, user.id)
    assert.equal(fakeGateway.checkouts[0].request.productId, billingConfig.products.annual)
    assert.include(fakeGateway.checkouts[0].request.successUrl, 'checkout=success')
    assert.isTrue(
      fakePostHog.events.some(
        (event) => event.event === 'checkout_started' && event.properties?.plan === 'annual'
      )
    )
  })

  test('allows an active Annual subscriber to check out the Lifetime unlock', async ({
    assert,
    swap,
  }) => {
    const fakeGateway = new FakePolarGatewayService()
    // Swap wraps the external Polar HTTP API
    swap(PolarGatewayService, fakeGateway)
    const { user, headers } = await signInTestUser(baseOrigin, 'annual-to-once@example.com')
    await grantProAnnual(user)

    const res = await fetch(`${baseOrigin}${urlFor.post('billing_checkouts.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', 'X-Inertia': 'true' },
      body: JSON.stringify({ plan: 'once' }),
      redirect: 'manual',
    })

    assert.equal(res.status, 409)
    assert.lengthOf(fakeGateway.checkouts, 1)
    assert.equal(fakeGateway.checkouts[0].request.productId, billingConfig.products.once)
  })

  test('prevents an active Annual subscriber from buying Annual again', async ({
    assert,
    swap,
  }) => {
    const fakeGateway = new FakePolarGatewayService()
    // Swap wraps the external Polar HTTP API
    swap(PolarGatewayService, fakeGateway)
    const { user, headers } = await signInTestUser(baseOrigin, 'dup-annual@example.com')
    await grantProAnnual(user)

    const res = await fetch(`${baseOrigin}${urlFor.post('billing_checkouts.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'annual' }),
      redirect: 'manual',
    })

    assert.equal(res.status, 302)
    assert.lengthOf(fakeGateway.checkouts, 0)
  })

  test('prevents an active Lifetime holder from buying any plan again', async ({
    assert,
    swap,
  }) => {
    const fakeGateway = new FakePolarGatewayService()
    // Swap wraps the external Polar HTTP API
    swap(PolarGatewayService, fakeGateway)
    const { user, headers } = await signInTestUser(baseOrigin, 'dup-lifetime@example.com')
    await grantProLifetime(user)

    const res = await fetch(`${baseOrigin}${urlFor.post('billing_checkouts.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'once' }),
      redirect: 'manual',
    })

    assert.equal(res.status, 302)
    assert.lengthOf(fakeGateway.checkouts, 0)
  })

  test('returns 503 JSON when the Polar checkout API is unavailable', async ({ assert, swap }) => {
    const fakeGateway = new FakePolarGatewayService()
    fakeGateway.shouldFail = true
    // Swap wraps the external Polar HTTP API
    swap(PolarGatewayService, fakeGateway)
    const { headers } = await signInTestUser(baseOrigin, 'gateway-down@example.com')

    const res = await fetch(`${baseOrigin}${urlFor.post('billing_checkouts.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'once' }),
    })

    assert.equal(res.status, 503)
    const body = (await res.json()) as { code: string }
    assert.equal(body.code, 'E_BILLING_UNAVAILABLE')
  })

  test('redirects back without calling Polar when a free user opens the billing portal', async ({
    assert,
    swap,
  }) => {
    const fakeGateway = new FakePolarGatewayService()
    // Swap wraps the external Polar HTTP API
    swap(PolarGatewayService, fakeGateway)
    const { headers } = await signInTestUser(baseOrigin, 'portal-free@example.com')

    const res = await fetch(`${baseOrigin}${urlFor.post('billing_portal_sessions.store').url}`, {
      method: 'POST',
      headers,
      redirect: 'manual',
    })

    assert.equal(res.status, 302)
    assert.lengthOf(fakeGateway.portalSessions, 0)
  })

  test('creates a Polar customer portal session for a Polar subscriber', async ({
    assert,
    swap,
  }) => {
    const fakeGateway = new FakePolarGatewayService()
    // Swap wraps the external Polar HTTP API
    swap(PolarGatewayService, fakeGateway)
    const { user, headers } = await signInTestUser(baseOrigin, 'portal-pro@example.com')
    await grantProAnnual(user)

    const res = await fetch(`${baseOrigin}${urlFor.post('billing_portal_sessions.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'X-Inertia': 'true' },
      redirect: 'manual',
    })

    assert.equal(res.status, 409)
    assert.lengthOf(fakeGateway.portalSessions, 1)
    assert.equal(fakeGateway.portalSessions[0].request.externalCustomerId, String(user.id))
    assert.equal(
      res.headers.get('x-inertia-location'),
      fakeGateway.portalSessions[0].response.customerPortalUrl
    )
  })
})

test.group('Polar.sh webhooks and entitlement sync', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => limiter.clear(['memory']))

  test('rejects unsigned webhook requests with 403 without CSRF blocking', async ({ assert }) => {
    const res = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'order.paid', data: {} }),
    })

    assert.equal(res.status, 403)
    const body = (await res.json()) as { code: string }
    assert.equal(body.code, 'E_INVALID_WEBHOOK_SIGNATURE')
  })

  test('rejects tampered webhook payloads with 403', async ({ assert }) => {
    const originalBody = JSON.stringify({ type: 'order.paid', data: { id: 'ord_1' } })
    const headers = signPolarWebhookRequest(originalBody)

    const res = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'order.paid', data: { id: 'ord_tampered' } }),
    })

    assert.equal(res.status, 403)
  })

  test('rejects webhook signatures older than the 5-minute replay window', async ({ assert }) => {
    const rawBody = JSON.stringify({ type: 'order.paid', data: { id: 'ord_stale' } })
    const staleTimestamp = Math.floor(Date.now() / 1000) - 600
    const headers = signPolarWebhookRequest(rawBody, { timestampSeconds: staleTimestamp })

    const res = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers,
      body: rawBody,
    })

    assert.equal(res.status, 403)
  })

  test('grants Lifetime Pro on signed order.paid for the one-time product and unlocks Pro quota', async ({
    assert,
  }) => {
    const fakePostHog = useFakePostHog()
    const { user, headers: userHeaders } = await signInTestUser(
      baseOrigin,
      'once-buyer@example.com'
    )
    fakePostHog.events = []

    const rawBody = JSON.stringify({
      type: 'order.paid',
      data: {
        id: 'ord_lifetime_1',
        status: 'paid',
        billing_reason: 'purchase',
        customer_id: 'cst_lifetime_1',
        product_id: billingConfig.products.once,
        subscription_id: null,
        customer: {
          id: 'cst_lifetime_1',
          email: user.email,
          external_id: String(user.id),
        },
      },
    })

    const webhookRes = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(rawBody),
      body: rawBody,
    })

    assert.equal(webhookRes.status, 202)
    assert.deepEqual(await webhookRes.json(), { received: true, applied: true })

    const indexRes = await fetch(
      `${baseOrigin}${urlFor('localized.zines.index', { locale: 'en' })}`,
      {
        headers: { Cookie: userHeaders.Cookie, Accept: 'text/html' },
      }
    )
    const page = extractInertiaPageFromHtml<ZinesIndexTestProps>(await indexRes.text())
    assert.equal(page.props.plan?.plan, 'pro')
    assert.equal(page.props.plan?.billingKind, 'lifetime')
    assert.equal(page.props.plan?.maxZines, 200)
    assert.isTrue(
      fakePostHog.events.some(
        (event) => event.event === 'plan_upgraded' && event.properties?.billing_kind === 'lifetime'
      )
    )
  })

  test('accepts legacy UTF-8 Polar webhook signatures', async ({ assert }) => {
    const { user } = await signInTestUser(baseOrigin, 'legacy-sig@example.com')
    const rawBody = JSON.stringify({
      type: 'order.paid',
      data: {
        id: 'ord_legacy_1',
        status: 'paid',
        product_id: billingConfig.products.once,
        customer_id: 'cst_legacy_1',
        customer: { external_id: String(user.id) },
      },
    })

    const res = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(rawBody, { mode: 'legacy' }),
      body: rawBody,
    })

    assert.equal(res.status, 202)
    const entitlement = await UserEntitlement.forUser(user.id)
    assert.equal(entitlement?.billingKind, BillingKind.LIFETIME)
    assert.isTrue(entitlement?.hasActivePro())
  })

  test('processes duplicate webhook deliveries idempotently without re-applying', async ({
    assert,
    db,
  }) => {
    const fakePostHog = useFakePostHog()
    const { user } = await signInTestUser(baseOrigin, 'idempotent@example.com')
    fakePostHog.events = []

    const rawBody = JSON.stringify({
      type: 'order.paid',
      data: {
        id: 'ord_dup_1',
        status: 'paid',
        product_id: billingConfig.products.once,
        customer_id: 'cst_dup_1',
        customer: { external_id: String(user.id) },
      },
    })
    const webhookHeaders = signPolarWebhookRequest(rawBody, { webhookId: 'msg_same_delivery_1' })

    const firstRes = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: webhookHeaders,
      body: rawBody,
    })
    const secondRes = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: webhookHeaders,
      body: rawBody,
    })

    assert.equal(firstRes.status, 202)
    assert.deepEqual(await firstRes.json(), { received: true, applied: true })
    assert.equal(secondRes.status, 202)
    assert.deepEqual(await secondRes.json(), { received: true, applied: false })
    await db.assertCount('billing_webhook_events', 1)
    assert.lengthOf(
      fakePostHog.events.filter((event) => event.event === 'plan_upgraded'),
      1
    )
  })

  test('ignores order.paid for unknown products and for annual subscription orders', async ({
    assert,
  }) => {
    const { user } = await signInTestUser(baseOrigin, 'ignored-order@example.com')

    for (const [idx, productId] of ['prod_unrelated', billingConfig.products.annual].entries()) {
      const rawBody = JSON.stringify({
        type: 'order.paid',
        data: {
          id: `ord_ignore_${idx}`,
          status: 'paid',
          product_id: productId,
          customer: { external_id: String(user.id) },
        },
      })

      const res = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
        method: 'POST',
        headers: signPolarWebhookRequest(rawBody),
        body: rawBody,
      })

      assert.equal(res.status, 202)
      assert.deepEqual(await res.json(), { received: true, applied: false })
    }

    assert.isNull(await UserEntitlement.forUser(user.id))
  })

  test('syncs annual subscription lifecycle across active, canceled, and revoked webhooks', async ({
    assert,
  }) => {
    const fakePostHog = useFakePostHog()
    const { user } = await signInTestUser(baseOrigin, 'sub-lifecycle@example.com')
    fakePostHog.events = []
    const periodEndIso = DateTime.now().plus({ days: 365 }).toISO()!

    const activeBody = JSON.stringify({
      type: 'subscription.active',
      data: {
        id: 'sub_annual_1',
        status: 'active',
        customer_id: 'cst_sub_1',
        product_id: billingConfig.products.annual,
        current_period_end: periodEndIso,
        cancel_at_period_end: false,
        customer: { id: 'cst_sub_1', external_id: String(user.id) },
      },
    })
    const activeRes = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(activeBody),
      body: activeBody,
    })
    assert.equal(activeRes.status, 202)
    let entitlement = await UserEntitlement.forUser(user.id)
    assert.equal(entitlement?.plan, UserPlan.PRO)
    assert.equal(entitlement?.billingKind, BillingKind.ANNUAL)
    assert.equal(entitlement?.status, EntitlementStatus.ACTIVE)
    assert.isTrue(entitlement?.hasActivePro())

    const canceledBody = JSON.stringify({
      type: 'subscription.canceled',
      data: {
        id: 'sub_annual_1',
        status: 'canceled',
        customer_id: 'cst_sub_1',
        product_id: billingConfig.products.annual,
        current_period_end: periodEndIso,
        cancel_at_period_end: true,
        customer: { id: 'cst_sub_1', external_id: String(user.id) },
      },
    })
    const canceledRes = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(canceledBody),
      body: canceledBody,
    })
    assert.equal(canceledRes.status, 202)
    entitlement = await UserEntitlement.forUser(user.id)
    assert.equal(entitlement?.status, EntitlementStatus.CANCELED)
    assert.isTrue(entitlement?.cancelAtPeriodEnd)
    assert.isTrue(entitlement?.hasActivePro())

    const uncanceledBody = JSON.stringify({
      type: 'subscription.uncanceled',
      data: {
        id: 'sub_annual_1',
        status: 'active',
        customer_id: 'cst_sub_1',
        product_id: billingConfig.products.annual,
        current_period_end: periodEndIso,
        cancel_at_period_end: false,
        customer: { id: 'cst_sub_1', external_id: String(user.id) },
      },
    })
    const uncanceledRes = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(uncanceledBody),
      body: uncanceledBody,
    })
    assert.equal(uncanceledRes.status, 202)
    entitlement = await UserEntitlement.forUser(user.id)
    assert.equal(entitlement?.status, EntitlementStatus.ACTIVE)
    assert.isFalse(entitlement?.cancelAtPeriodEnd)
    assert.isTrue(entitlement?.hasActivePro())

    const revokedBody = JSON.stringify({
      type: 'subscription.revoked',
      data: {
        id: 'sub_annual_1',
        status: 'revoked',
        customer_id: 'cst_sub_1',
        product_id: billingConfig.products.annual,
        current_period_end: periodEndIso,
        cancel_at_period_end: false,
        customer: { id: 'cst_sub_1', external_id: String(user.id) },
      },
    })
    const revokedRes = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(revokedBody),
      body: revokedBody,
    })
    assert.equal(revokedRes.status, 202)
    entitlement = await UserEntitlement.forUser(user.id)
    assert.equal(entitlement?.status, EntitlementStatus.EXPIRED)
    assert.isFalse(entitlement?.hasActivePro())
    assert.isTrue(fakePostHog.events.some((event) => event.event === 'plan_upgraded'))
    assert.isTrue(fakePostHog.events.some((event) => event.event === 'plan_revoked'))
  })

  test('protects active Lifetime Pro when an older annual subscription is revoked', async ({
    assert,
  }) => {
    const { user } = await signInTestUser(baseOrigin, 'protect-lifetime@example.com')
    await grantProLifetime(user)

    const revokedBody = JSON.stringify({
      type: 'subscription.revoked',
      data: {
        id: 'sub_old_annual',
        status: 'revoked',
        customer_id: 'cst_old',
        product_id: billingConfig.products.annual,
        current_period_end: DateTime.now().plus({ days: 5 }).toISO(),
        cancel_at_period_end: false,
        customer: { external_id: String(user.id) },
      },
    })

    const res = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(revokedBody),
      body: revokedBody,
    })

    assert.equal(res.status, 202)
    assert.deepEqual(await res.json(), { received: true, applied: false })

    const entitlement = await UserEntitlement.forUser(user.id)
    assert.equal(entitlement?.billingKind, BillingKind.LIFETIME)
    assert.isTrue(entitlement?.hasActivePro())
  })

  test('ignores revocation from a previous subscription when a newer annual subscription is active', async ({
    assert,
  }) => {
    const { user } = await signInTestUser(baseOrigin, 'stale-sub@example.com')
    const entitlement = await grantProAnnual(user)
    entitlement.providerSubscriptionId = 'sub_newer_active'
    await entitlement.save()

    const oldRevokedBody = JSON.stringify({
      type: 'subscription.revoked',
      data: {
        id: 'sub_older_replaced',
        status: 'revoked',
        customer_id: 'cst_stale',
        product_id: billingConfig.products.annual,
        current_period_end: DateTime.now().plus({ days: 5 }).toISO(),
        cancel_at_period_end: false,
        customer: { external_id: String(user.id) },
      },
    })

    const res = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(oldRevokedBody),
      body: oldRevokedBody,
    })

    assert.equal(res.status, 202)
    assert.deepEqual(await res.json(), { received: true, applied: false })

    const refreshed = await UserEntitlement.forUser(user.id)
    assert.equal(refreshed?.providerSubscriptionId, 'sub_newer_active')
    assert.isTrue(refreshed?.hasActivePro())
  })

  test('revokes Lifetime Pro on full order.refunded and preserves it on partial refund', async ({
    assert,
  }) => {
    const { user } = await signInTestUser(baseOrigin, 'refund-lifetime@example.com')
    const entitlement = await grantProLifetime(user)
    entitlement.providerOrderId = 'ord_refundable_1'
    await entitlement.save()

    const partialBody = JSON.stringify({
      type: 'order.refunded',
      data: {
        id: 'ord_refundable_1',
        status: 'partially_refunded',
        product_id: billingConfig.products.once,
        customer: { external_id: String(user.id) },
      },
    })
    const partialRes = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(partialBody),
      body: partialBody,
    })
    assert.equal(partialRes.status, 202)
    const afterPartial = await UserEntitlement.forUser(user.id)
    assert.isTrue(afterPartial?.hasActivePro())

    const fullBody = JSON.stringify({
      type: 'order.refunded',
      data: {
        id: 'ord_refundable_1',
        status: 'refunded',
        product_id: billingConfig.products.once,
        customer: { external_id: String(user.id) },
      },
    })
    const fullRes = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(fullBody),
      body: fullBody,
    })
    assert.equal(fullRes.status, 202)
    assert.deepEqual(await fullRes.json(), { received: true, applied: true })
    const afterFull = await UserEntitlement.forUser(user.id)
    assert.isFalse(afterFull?.hasActivePro())
  })

  test('acknowledges webhooks for unknown users without creating orphan entitlements', async ({
    assert,
    db,
  }) => {
    const rawBody = JSON.stringify({
      type: 'order.paid',
      data: {
        id: 'ord_ghost_user',
        status: 'paid',
        product_id: billingConfig.products.once,
        customer: { external_id: '999999' },
      },
    })

    const res = await fetch(`${baseOrigin}${urlFor.post('receive_polar_webhook').url}`, {
      method: 'POST',
      headers: signPolarWebhookRequest(rawBody),
      body: rawBody,
    })

    assert.equal(res.status, 202)
    assert.deepEqual(await res.json(), { received: true, applied: false })
    await db.assertCount('user_entitlements', 0)
  })
})
