// flow-allow cryptography.md: Polar Standard Webhooks requires HMAC-SHA256 verification over "{id}.{timestamp}.{rawBody}"
import { createHmac } from 'node:crypto'
import { DateTime } from 'luxon'
import { safeEqual } from '@adonisjs/core/helpers'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import billingConfig from '#config/billing'
import InvalidWebhookSignatureException from '#exceptions/invalid_webhook_signature_exception'
import BillingWebhookEvent from '#models/billing_webhook_event'
import User from '#models/user'
import UserEntitlement from '#models/user_entitlement'
import {
  polarOrderWebhookDataValidator,
  polarSubscriptionWebhookDataValidator,
  polarWebhookEnvelopeValidator,
} from '#validators/billing'
import { BillingKind, BillingKindSlug } from '#values/billing_kind'
import { EntitlementStatus } from '#values/entitlement_status'
import { UserPlan } from '#values/user_plan'
import type {
  PolarOrderPayload,
  PolarSubscriptionEventType,
  PolarSubscriptionPayload,
  PolarWebhookEvent,
  PolarWebhookHeaders,
  PolarWebhookProcessResult,
} from '../../types/billing.js'

const WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300
const POSITIVE_INTEGER_PATTERN = /^[1-9]\d*$/
const INTEGER_TIMESTAMP_PATTERN = /^\d+$/
const SUBSCRIPTION_EVENT_TYPES = new Set<string>([
  'subscription.active',
  'subscription.updated',
  'subscription.canceled',
  'subscription.uncanceled',
  'subscription.revoked',
])

export default class BillingEntitlementSyncService {
  async verifyWebhook(
    rawBody: string,
    headers: PolarWebhookHeaders,
    nowSeconds: number = Math.floor(Date.now() / 1000)
  ): Promise<{ webhookId: string; event: PolarWebhookEvent }> {
    const secret = billingConfig.webhookSecret
    if (!secret) {
      logger.error('Polar webhook secret is not configured')
      throw new InvalidWebhookSignatureException()
    }

    const webhookId = headers.webhookId?.trim()
    const webhookTimestamp = headers.webhookTimestamp?.trim()
    const webhookSignature = headers.webhookSignature?.trim()
    if (!rawBody || !webhookId || !webhookTimestamp || !webhookSignature) {
      logger.warn(
        {
          hasBody: Boolean(rawBody),
          hasWebhookId: Boolean(webhookId),
          hasTimestamp: Boolean(webhookTimestamp),
          hasSignature: Boolean(webhookSignature),
        },
        'Rejected Polar webhook missing required headers or body'
      )
      throw new InvalidWebhookSignatureException()
    }

    if (!INTEGER_TIMESTAMP_PATTERN.test(webhookTimestamp)) {
      logger.warn({ webhookId }, 'Rejected Polar webhook with non-integer timestamp')
      throw new InvalidWebhookSignatureException()
    }

    const timestampSeconds = Number.parseInt(webhookTimestamp, 10)
    if (Math.abs(nowSeconds - timestampSeconds) > WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS) {
      logger.warn(
        { webhookId, skewSeconds: Math.abs(nowSeconds - timestampSeconds) },
        'Rejected Polar webhook outside timestamp tolerance'
      )
      throw new InvalidWebhookSignatureException()
    }

    const v1Signatures = webhookSignature
      .split(/\s+/)
      .filter((entry) => entry.startsWith('v1,'))
      .map((entry) => entry.slice(3))
      .filter((sig) => sig.length > 0)

    if (v1Signatures.length === 0) {
      logger.warn({ webhookId }, 'Rejected Polar webhook without v1 signature')
      throw new InvalidWebhookSignatureException()
    }

    const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`
    const candidateKeys = this.#deriveWebhookKeys(secret)
    const isValid = candidateKeys.some((key) => {
      // flow-allow cryptography.md: Polar Standard Webhooks mandates HMAC-SHA256 base64 digest
      const expected = createHmac('sha256', key).update(signedContent, 'utf8').digest('base64')
      return v1Signatures.some((sig) => safeEqual(expected, sig))
    })

    if (!isValid) {
      logger.warn({ webhookId }, 'Rejected Polar webhook with invalid signature')
      throw new InvalidWebhookSignatureException()
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(rawBody)
    } catch {
      logger.warn({ webhookId }, 'Rejected malformed Polar webhook JSON')
      throw new InvalidWebhookSignatureException()
    }

    let event: PolarWebhookEvent
    try {
      event = await polarWebhookEnvelopeValidator.validate(parsed)
    } catch (error) {
      logger.warn({ webhookId, err: error }, 'Rejected malformed Polar webhook envelope')
      throw new InvalidWebhookSignatureException()
    }

    return { webhookId, event }
  }

  async applyPolarWebhookEvent(
    webhookId: string,
    event: PolarWebhookEvent
  ): Promise<PolarWebhookProcessResult> {
    let orderPayload: PolarOrderPayload | null = null
    let subscriptionPayload: PolarSubscriptionPayload | null = null

    if (event.type === 'order.paid' || event.type === 'order.refunded') {
      try {
        orderPayload = await polarOrderWebhookDataValidator.validate(event.data)
      } catch (error) {
        logger.warn(
          { webhookId, eventType: event.type, err: error },
          'Ignoring Polar order webhook with invalid payload shape'
        )
        return { applied: false, reason: 'invalid_payload' }
      }
    } else if (SUBSCRIPTION_EVENT_TYPES.has(event.type)) {
      try {
        subscriptionPayload = await polarSubscriptionWebhookDataValidator.validate(event.data)
      } catch (error) {
        logger.warn(
          { webhookId, eventType: event.type, err: error },
          'Ignoring Polar subscription webhook with invalid payload shape'
        )
        return { applied: false, reason: 'invalid_payload' }
      }
    }

    const eventTimestamp = this.#parseEventTimestamp(event.timestamp)

    let recordedWebhookEvent = false
    try {
      const result = await db.transaction(async (trx) => {
        const existingEvent = await BillingWebhookEvent.query({ client: trx })
          .where('provider', billingConfig.provider)
          .where('providerEventId', webhookId)
          .first()
        if (existingEvent) {
          return { applied: false, reason: 'duplicate' } as const
        }

        await BillingWebhookEvent.create(
          {
            provider: billingConfig.provider,
            providerEventId: webhookId,
            eventType: event.type,
            processedAt: DateTime.now(),
          },
          { client: trx }
        )
        recordedWebhookEvent = true

        if (event.type === 'order.paid' && orderPayload) {
          return this.#applyOrderPaid(orderPayload, eventTimestamp, trx)
        }

        if (event.type === 'order.refunded' && orderPayload) {
          return this.#applyOrderRefunded(orderPayload, eventTimestamp, trx)
        }

        if (SUBSCRIPTION_EVENT_TYPES.has(event.type) && subscriptionPayload) {
          return this.#applySubscriptionEvent(
            event.type as PolarSubscriptionEventType,
            subscriptionPayload,
            eventTimestamp,
            trx
          )
        }

        return { applied: false, reason: 'ignored_event' } as const
      })

      logger.info(
        {
          webhookId,
          eventType: event.type,
          applied: result.applied,
          ...(result.reason ? { reason: result.reason } : {}),
        },
        'Processed Polar webhook event'
      )

      return result
    } catch (error) {
      if (!recordedWebhookEvent && this.#isDuplicateWebhookConstraintError(error)) {
        logger.info(
          { webhookId, eventType: event.type, applied: false, reason: 'duplicate' },
          'Processed Polar webhook event'
        )
        return { applied: false, reason: 'duplicate' }
      }

      throw error
    }
  }

  #deriveWebhookKeys(secret: string): Buffer[] {
    const keys: Buffer[] = []
    const stripped = secret.startsWith('whsec_')
      ? secret.slice('whsec_'.length)
      : secret.startsWith('polar_whs_')
        ? secret.slice('polar_whs_'.length)
        : secret

    const decoded = Buffer.from(stripped, 'base64')
    if (
      decoded.length > 0 &&
      decoded.toString('base64').replace(/=+$/, '') === stripped.replace(/=+$/, '')
    ) {
      keys.push(decoded)
    }

    // Support legacy Polar webhook secrets whose HMAC key is the raw UTF-8 string
    keys.push(Buffer.from(secret, 'utf8'))
    return keys
  }

  #isDuplicateWebhookConstraintError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false
    }

    const code = (error as { code?: unknown }).code
    const isUniqueCode = code === 'SQLITE_CONSTRAINT_UNIQUE' || code === '23505'
    if (!isUniqueCode) {
      return false
    }

    const constraint = (error as { constraint?: unknown }).constraint
    const message = String((error as { message?: unknown }).message ?? '')
    return (
      constraint === 'billing_webhook_events_provider_event_unique' ||
      message.includes('billing_webhook_events')
    )
  }

  async #resolveUserId(
    payload: {
      customer_id?: string | null
      customer?: { id?: string | null; external_id?: string | null } | null
    },
    trx: TransactionClientContract,
    options: { subscriptionId?: string | null; orderId?: string | null } = {}
  ): Promise<number | null> {
    const externalId = payload.customer?.external_id?.trim()
    if (externalId && POSITIVE_INTEGER_PATTERN.test(externalId)) {
      const candidateId = Number.parseInt(externalId, 10)
      const user = await User.query({ client: trx }).where('id', candidateId).select('id').first()
      if (user) {
        return user.id
      }
    }

    if (options.subscriptionId) {
      const bySub = await UserEntitlement.query({ client: trx })
        .where('providerSubscriptionId', options.subscriptionId)
        .select('userId')
        .first()
      if (bySub) {
        return bySub.userId
      }
    }

    if (options.orderId) {
      const byOrder = await UserEntitlement.query({ client: trx })
        .where('providerOrderId', options.orderId)
        .select('userId')
        .first()
      if (byOrder) {
        return byOrder.userId
      }
    }

    const customerId = payload.customer_id ?? payload.customer?.id
    if (customerId) {
      const byCustomer = await UserEntitlement.query({ client: trx })
        .where('providerCustomerId', customerId)
        .select('userId')
        .first()
      if (byCustomer) {
        return byCustomer.userId
      }
    }

    return null
  }

  #parseEventTimestamp(raw: string | undefined): DateTime | null {
    if (!raw) {
      return null
    }

    const parsed = DateTime.fromISO(raw, { zone: 'utc' })
    return parsed.isValid ? parsed : null
  }

  #isOlderThanLastWebhook(
    existing: UserEntitlement | null,
    eventTimestamp: DateTime | null
  ): boolean {
    if (!eventTimestamp || !existing?.lastWebhookEventAt) {
      return false
    }

    return eventTimestamp < existing.lastWebhookEventAt
  }

  #advanceLastWebhookEventAt(entitlement: UserEntitlement, eventTimestamp: DateTime | null) {
    if (!eventTimestamp) {
      return
    }

    if (entitlement.lastWebhookEventAt && eventTimestamp <= entitlement.lastWebhookEventAt) {
      return
    }

    entitlement.lastWebhookEventAt = eventTimestamp
  }

  async #applyOrderPaid(
    order: PolarOrderPayload,
    eventTimestamp: DateTime | null,
    trx: TransactionClientContract
  ): Promise<PolarWebhookProcessResult> {
    const onceProductId = billingConfig.products.once
    if (!onceProductId || order.product_id !== onceProductId) {
      return { applied: false, reason: 'ignored_product' }
    }

    const userId = await this.#resolveUserId(order, trx, { orderId: order.id })
    if (!userId) {
      logger.warn({ orderId: order.id }, 'Ignoring Polar order.paid for unknown user')
      return { applied: false, reason: 'unknown_user' }
    }

    const existing = await UserEntitlement.forUser(userId, trx)
    if (
      existing?.providerOrderId === order.id &&
      (existing.status === EntitlementStatus.EXPIRED ||
        existing.billingKind !== BillingKind.LIFETIME)
    ) {
      logger.info(
        {
          userId,
          orderId: order.id,
          billingKind: existing.billingKind,
          status: existing.status,
        },
        'Ignoring Polar order.paid for an already refunded order'
      )
      return { applied: false, reason: 'stale_event' }
    }

    if (
      existing?.billingKind === BillingKind.LIFETIME &&
      this.#isOlderThanLastWebhook(existing, eventTimestamp)
    ) {
      logger.info(
        {
          userId,
          orderId: order.id,
          eventType: 'order.paid',
          eventTimestamp: eventTimestamp?.toISO(),
          lastWebhookEventAt: existing.lastWebhookEventAt?.toISO(),
        },
        'Ignoring stale Polar order webhook older than last applied event'
      )
      return { applied: false, reason: 'stale_event' }
    }

    const wasPro = existing?.hasActivePro() ?? false
    const wasLifetime = existing?.billingKind === BillingKind.LIFETIME
    const entitlement = existing ?? new UserEntitlement()

    if (!existing) {
      entitlement.useTransaction(trx)
    }
    entitlement.userId = userId
    entitlement.plan = UserPlan.PRO
    entitlement.billingKind = BillingKind.LIFETIME
    entitlement.status = EntitlementStatus.ACTIVE
    entitlement.provider = billingConfig.provider
    entitlement.providerCustomerId =
      order.customer_id ?? order.customer?.id ?? entitlement.providerCustomerId ?? null
    entitlement.providerOrderId = order.id
    entitlement.currentPeriodEnd = null
    entitlement.cancelAtPeriodEnd = false
    if (wasLifetime) {
      this.#advanceLastWebhookEventAt(entitlement, eventTimestamp)
    } else {
      entitlement.lastWebhookEventAt = eventTimestamp
    }
    await entitlement.save()

    if (!wasPro) {
      this.#scheduleAnalytics(trx, userId, 'plan_upgraded', {
        billing_kind: BillingKindSlug[BillingKind.LIFETIME],
        event_type: 'order.paid',
      })
    }

    return { applied: true }
  }

  async #applyOrderRefunded(
    order: PolarOrderPayload,
    eventTimestamp: DateTime | null,
    trx: TransactionClientContract
  ): Promise<PolarWebhookProcessResult> {
    if (order.status !== 'refunded') {
      return { applied: false, reason: 'ignored_event' }
    }

    const onceProductId = billingConfig.products.once
    if (order.product_id && (!onceProductId || order.product_id !== onceProductId)) {
      return { applied: false, reason: 'ignored_product' }
    }

    const userId = await this.#resolveUserId(order, trx, { orderId: order.id })
    if (!userId) {
      logger.warn({ orderId: order.id }, 'Ignoring Polar order.refunded for unknown user')
      return { applied: false, reason: 'unknown_user' }
    }

    const existing = await UserEntitlement.forUser(userId, trx)
    if (existing?.billingKind === BillingKind.LIFETIME && existing.providerOrderId === order.id) {
      const wasPro = existing.hasActivePro()
      existing.status = EntitlementStatus.EXPIRED
      this.#advanceLastWebhookEventAt(existing, eventTimestamp)
      await existing.save()

      if (wasPro) {
        this.#scheduleAnalytics(trx, userId, 'plan_revoked', {
          billing_kind: BillingKindSlug[BillingKind.LIFETIME],
          event_type: 'order.refunded',
        })
      }

      return { applied: true }
    }

    if (!onceProductId || order.product_id !== onceProductId) {
      return { applied: false, reason: 'ignored_product' }
    }

    if (existing?.billingKind === BillingKind.LIFETIME && existing.hasActivePro()) {
      return { applied: false, reason: 'ignored_event' }
    }

    if (
      existing?.billingKind === BillingKind.LIFETIME &&
      this.#isOlderThanLastWebhook(existing, eventTimestamp)
    ) {
      logger.info(
        {
          userId,
          orderId: order.id,
          eventType: 'order.refunded',
          eventTimestamp: eventTimestamp?.toISO(),
          lastWebhookEventAt: existing.lastWebhookEventAt?.toISO(),
        },
        'Ignoring stale Polar order.refunded webhook older than last applied event'
      )
      return { applied: false, reason: 'stale_event' }
    }

    // Preserve an active Annual subscription when an out-of-order Lifetime refund
    // arrives before order.paid, recording only providerOrderId without touching
    // the Annual stream's lastWebhookEventAt.
    if (existing && existing.hasActivePro()) {
      if (existing.providerOrderId === order.id) {
        return { applied: false, reason: 'ignored_event' }
      }

      existing.providerOrderId = order.id
      existing.providerCustomerId =
        order.customer_id ?? order.customer?.id ?? existing.providerCustomerId ?? null
      await existing.save()
      return { applied: true }
    }

    const wasLifetime = existing?.billingKind === BillingKind.LIFETIME
    const entitlement = existing ?? new UserEntitlement()
    if (!existing) {
      entitlement.useTransaction(trx)
    }
    entitlement.userId = userId
    entitlement.plan = UserPlan.PRO
    entitlement.billingKind = BillingKind.LIFETIME
    entitlement.status = EntitlementStatus.EXPIRED
    entitlement.provider = billingConfig.provider
    entitlement.providerCustomerId =
      order.customer_id ?? order.customer?.id ?? entitlement.providerCustomerId ?? null
    entitlement.providerOrderId = order.id
    entitlement.currentPeriodEnd = null
    entitlement.cancelAtPeriodEnd = false
    if (wasLifetime) {
      this.#advanceLastWebhookEventAt(entitlement, eventTimestamp)
    } else {
      entitlement.lastWebhookEventAt = eventTimestamp
    }
    await entitlement.save()

    return { applied: true }
  }

  async #applySubscriptionEvent(
    eventType:
      | 'subscription.active'
      | 'subscription.updated'
      | 'subscription.canceled'
      | 'subscription.uncanceled'
      | 'subscription.revoked',
    subscription: PolarSubscriptionPayload,
    eventTimestamp: DateTime | null,
    trx: TransactionClientContract
  ): Promise<PolarWebhookProcessResult> {
    const annualProductId = billingConfig.products.annual
    if (!annualProductId || subscription.product_id !== annualProductId) {
      return { applied: false, reason: 'ignored_product' }
    }

    const userId = await this.#resolveUserId(subscription, trx, {
      subscriptionId: subscription.id,
    })
    if (!userId) {
      logger.warn(
        { subscriptionId: subscription.id, eventType },
        'Ignoring Polar subscription event for unknown user'
      )
      return { applied: false, reason: 'unknown_user' }
    }

    const existing = await UserEntitlement.forUser(userId, trx)
    if (existing?.billingKind === BillingKind.LIFETIME && existing.hasActivePro()) {
      return { applied: false, reason: 'protected_lifetime' }
    }

    if (
      eventType !== 'subscription.active' &&
      eventType !== 'subscription.uncanceled' &&
      existing?.providerSubscriptionId &&
      existing.providerSubscriptionId !== subscription.id &&
      existing.hasActivePro()
    ) {
      return { applied: false, reason: 'ignored_event' }
    }

    if (this.#isOlderThanLastWebhook(existing, eventTimestamp)) {
      logger.info(
        {
          userId,
          subscriptionId: subscription.id,
          eventType,
          eventTimestamp: eventTimestamp?.toISO(),
          lastWebhookEventAt: existing?.lastWebhookEventAt?.toISO(),
        },
        'Ignoring stale Polar subscription webhook older than last applied event'
      )
      return { applied: false, reason: 'stale_event' }
    }

    const wasPro = existing?.hasActivePro() ?? false
    const entitlement = existing ?? new UserEntitlement()

    const parsedPeriodEnd = subscription.current_period_end
      ? DateTime.fromISO(subscription.current_period_end)
      : null
    const nextPeriodEnd =
      parsedPeriodEnd && parsedPeriodEnd.isValid
        ? parsedPeriodEnd
        : (entitlement.currentPeriodEnd ?? null)

    const nextStatus = this.#resolveSubscriptionStatus(eventType, subscription.status, entitlement)
    const nextCancelAtPeriodEnd =
      eventType === 'subscription.canceled'
        ? true
        : eventType === 'subscription.revoked' || eventType === 'subscription.uncanceled'
          ? false
          : Boolean(subscription.cancel_at_period_end)

    entitlement.useTransaction(trx)
    entitlement.userId = userId
    entitlement.plan = UserPlan.PRO
    entitlement.billingKind = BillingKind.ANNUAL
    entitlement.status = nextStatus
    entitlement.provider = billingConfig.provider
    entitlement.providerCustomerId =
      subscription.customer_id ??
      subscription.customer?.id ??
      entitlement.providerCustomerId ??
      null
    entitlement.providerSubscriptionId = subscription.id
    entitlement.currentPeriodEnd = nextPeriodEnd
    entitlement.cancelAtPeriodEnd = nextCancelAtPeriodEnd
    this.#advanceLastWebhookEventAt(entitlement, eventTimestamp)
    await entitlement.save()

    const isNowPro = entitlement.hasActivePro()
    if (!wasPro && isNowPro) {
      this.#scheduleAnalytics(trx, userId, 'plan_upgraded', {
        billing_kind: BillingKindSlug[BillingKind.ANNUAL],
        event_type: eventType,
      })
    } else if (wasPro && !isNowPro) {
      this.#scheduleAnalytics(trx, userId, 'plan_revoked', {
        billing_kind: BillingKindSlug[BillingKind.ANNUAL],
        event_type: eventType,
      })
    }

    return { applied: true }
  }

  #resolveSubscriptionStatus(
    eventType:
      | 'subscription.active'
      | 'subscription.updated'
      | 'subscription.canceled'
      | 'subscription.uncanceled'
      | 'subscription.revoked',
    remoteStatus: string | null | undefined,
    existing: UserEntitlement
  ): EntitlementStatus {
    if (eventType === 'subscription.active' || eventType === 'subscription.uncanceled') {
      return EntitlementStatus.ACTIVE
    }

    if (eventType === 'subscription.canceled') {
      return EntitlementStatus.CANCELED
    }

    if (eventType === 'subscription.revoked') {
      return EntitlementStatus.EXPIRED
    }

    if (remoteStatus === 'active' || remoteStatus === 'trialing') {
      return EntitlementStatus.ACTIVE
    }

    if (remoteStatus === 'canceled') {
      return EntitlementStatus.CANCELED
    }

    if (
      remoteStatus === 'revoked' ||
      remoteStatus === 'unpaid' ||
      remoteStatus === 'incomplete_expired'
    ) {
      return EntitlementStatus.EXPIRED
    }

    return existing.$isPersisted ? existing.status : EntitlementStatus.EXPIRED
  }

  #scheduleAnalytics(
    trx: TransactionClientContract,
    userId: number,
    event: 'plan_upgraded' | 'plan_revoked',
    properties: { billing_kind: string; event_type: string }
  ) {
    trx.after('commit', async () => {
      try {
        const posthog = await app.container.make('posthog')
        if (!posthog) {
          return
        }

        posthog.capture({
          distinctId: String(userId),
          event,
          properties: {
            app: 'fanzines',
            surface: 'server',
            ...properties,
          },
        })
      } catch (error) {
        logger.error({ err: error, event, userId }, 'failed to capture billing analytics event')
      }
    })
  }
}
