import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { urlFor } from '@adonisjs/core/services/url_builder'
import billingConfig from '#config/billing'
import UserEntitlement from '#models/user_entitlement'
import PolarGatewayService from '#services/polar_gateway_service'
import env from '#start/env'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'

export default class BillingPortalSessionsController {
  @inject()
  async store(
    { auth, i18n, inertia, response, session }: HttpContext,
    polarGateway: PolarGatewayService
  ) {
    const user = auth.getUserOrFail()
    const entitlement = await UserEntitlement.forUser(user.id)

    if (!entitlement || entitlement.provider !== billingConfig.provider) {
      session.flash('error', i18n.t('billing.errors.noBillingAccount'))
      return response.redirect().back()
    }

    const locale: AppLocale =
      i18n.locale in LOCALE_BY_CODE ? (i18n.locale as AppLocale) : DEFAULT_LOCALE
    const zinesPath =
      locale === DEFAULT_LOCALE
        ? urlFor('zines.index')
        : urlFor('localized.zines.index', { locale })
    const returnUrl = new URL(zinesPath, env.get('APP_URL')).toString()

    const portalSession = await polarGateway.createCustomerPortalSession({
      externalCustomerId: String(user.id),
      returnUrl,
      locale: LOCALE_BY_CODE[locale].language,
    })

    return inertia.location(portalSession.customerPortalUrl)
  }
}
