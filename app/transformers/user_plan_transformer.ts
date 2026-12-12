import { inject } from '@adonisjs/core'
import string from '@adonisjs/core/helpers/string'
import { HttpContext } from '@adonisjs/core/http'
import { BaseTransformer } from '@adonisjs/core/transformers'
import billingConfig from '#config/billing'
import type UserEntitlement from '#models/user_entitlement'
import { BillingKindSlug } from '#values/billing_kind'
import { EntitlementStatusSlug } from '#values/entitlement_status'
import { UserPlanSlug } from '#values/user_plan'

export default class UserPlanTransformer extends BaseTransformer<UserEntitlement> {
  @inject()
  toObject({ i18n }: HttpContext) {
    const isPro = this.resource.hasActivePro()
    const effectivePlan = this.resource.effectivePlan()
    const effectiveStatus = this.resource.effectiveStatus()
    const maxZines = this.resource.maxZines()
    const maxAssetBytes = this.resource.maxAssetBytes()

    return {
      plan: UserPlanSlug[effectivePlan],
      isPro,
      billingKind:
        isPro && this.resource.billingKind ? BillingKindSlug[this.resource.billingKind] : null,
      status: EntitlementStatusSlug[effectiveStatus],
      cancelAtPeriodEnd: isPro ? Boolean(this.resource.cancelAtPeriodEnd) : false,
      currentPeriodEnd:
        isPro && this.resource.currentPeriodEnd
          ? {
              raw: this.resource.currentPeriodEnd.toISO(),
              formatted: i18n.formatDate(this.resource.currentPeriodEnd, { dateStyle: 'medium' }),
            }
          : null,
      maxZines,
      maxBytes: {
        raw: maxAssetBytes,
        formatted: string.bytes.format(maxAssetBytes) ?? '50 MB',
      },
      canManageBilling:
        this.resource.$isPersisted && this.resource.provider === billingConfig.provider,
    }
  }
}
