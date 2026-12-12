import { DateTime } from 'luxon'
import { belongsTo, column } from '@adonisjs/lucid/orm'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { UserEntitlementSchema } from '#database/schema'
import User from '#models/user'
import { BillingKind } from '#values/billing_kind'
import { EntitlementStatus } from '#values/entitlement_status'
import { UserPlan } from '#values/user_plan'
import {
  FREE_MAX_ASSET_BYTES_PER_USER,
  FREE_MAX_ZINES_PER_USER,
  PRO_MAX_ASSET_BYTES_PER_USER,
  PRO_MAX_ZINES_PER_USER,
} from '#values/zine_limits'

export default class UserEntitlement extends UserEntitlementSchema {
  @column({
    consume: (value: unknown): boolean => Boolean(value),
  })
  declare cancelAtPeriodEnd: boolean

  @column({
    prepare: (value: DateTime | null | undefined): string | null => {
      if (!value) {
        return null
      }

      return value.toUTC().toISO()
    },
    consume: (value: unknown): DateTime | null => {
      if (!value) {
        return null
      }

      if (DateTime.isDateTime(value)) {
        return value.isValid ? value.toUTC() : null
      }

      if (value instanceof Date) {
        const parsed = DateTime.fromJSDate(value, { zone: 'utc' })
        return parsed.isValid ? parsed : null
      }

      if (typeof value !== 'string') {
        return null
      }

      const iso = DateTime.fromISO(value, { zone: 'utc' })
      if (iso.isValid) {
        return iso
      }

      const sql = DateTime.fromSQL(value, { zone: 'utc' })
      return sql.isValid ? sql : null
    },
  })
  declare lastWebhookEventAt: DateTime | null

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  static async forUser(
    userId: number,
    client?: TransactionClientContract
  ): Promise<UserEntitlement | null> {
    const query = client ? UserEntitlement.query({ client }) : UserEntitlement.query()
    return query.where('userId', userId).first()
  }

  static defaultFreeFor(userId: number): UserEntitlement {
    const entitlement = new UserEntitlement()
    entitlement.userId = userId
    entitlement.plan = UserPlan.FREE
    entitlement.billingKind = null
    entitlement.status = EntitlementStatus.ACTIVE
    entitlement.provider = null
    entitlement.providerCustomerId = null
    entitlement.providerSubscriptionId = null
    entitlement.providerOrderId = null
    entitlement.currentPeriodEnd = null
    entitlement.cancelAtPeriodEnd = false
    entitlement.lastWebhookEventAt = null
    return entitlement
  }

  hasActivePro(at: DateTime = DateTime.now()): boolean {
    if (this.plan !== UserPlan.PRO) {
      return false
    }

    if (this.billingKind === BillingKind.LIFETIME) {
      return this.status === EntitlementStatus.ACTIVE
    }

    if (this.status === EntitlementStatus.EXPIRED) {
      return false
    }

    if (this.billingKind === BillingKind.ANNUAL) {
      if (!this.currentPeriodEnd) {
        return false
      }

      return this.currentPeriodEnd > at
    }

    if (this.currentPeriodEnd) {
      return this.currentPeriodEnd > at
    }

    return this.status === EntitlementStatus.ACTIVE
  }

  effectivePlan(at: DateTime = DateTime.now()): UserPlan {
    return this.hasActivePro(at) ? UserPlan.PRO : UserPlan.FREE
  }

  effectiveStatus(at: DateTime = DateTime.now()): EntitlementStatus {
    if (this.plan === UserPlan.PRO && !this.hasActivePro(at)) {
      return EntitlementStatus.EXPIRED
    }

    return this.status
  }

  maxZines(at: DateTime = DateTime.now()): number {
    return this.hasActivePro(at) ? PRO_MAX_ZINES_PER_USER : FREE_MAX_ZINES_PER_USER
  }

  maxAssetBytes(at: DateTime = DateTime.now()): number {
    return this.hasActivePro(at) ? PRO_MAX_ASSET_BYTES_PER_USER : FREE_MAX_ASSET_BYTES_PER_USER
  }
}
