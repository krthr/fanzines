import type { HttpContext } from '@adonisjs/core/http'
import UserEntitlement from '#models/user_entitlement'
import ProPricingTransformer from '#transformers/pro_pricing_transformer'
import UserPlanTransformer from '#transformers/user_plan_transformer'
import { showProValidator } from '#validators/billing'
import ProPricing from '../pricing/pro_pricing.js'

export default class ProPagesController {
  async show({ auth, inertia, request, response }: HttpContext) {
    const { headers } = await request.validateUsing(showProValidator)
    const user = auth.user
    if (user) inertia.encryptHistory()
    response.header('Cache-Control', 'private, no-store')

    return inertia.render('pro', {
      prices: async () =>
        ProPricingTransformer.transform(await ProPricing.forCountry(headers['cf-ipcountry'])),
      plan: async () => {
        if (!user) return null
        const entitlement =
          (await UserEntitlement.forUser(user.id)) ?? UserEntitlement.defaultFreeFor(user.id)
        return UserPlanTransformer.transform(entitlement)
      },
    })
  }
}
