import type { HttpContext } from '@adonisjs/core/http'
import UserEntitlement from '#models/user_entitlement'
import UserPlanTransformer from '#transformers/user_plan_transformer'

export default class ProPagesController {
  async show({ auth, inertia }: HttpContext) {
    const user = auth.user
    if (!user) {
      return inertia.render('pro', {
        plan: null,
      })
    }

    inertia.encryptHistory()

    return inertia.render('pro', {
      plan: async () => {
        const entitlement =
          (await UserEntitlement.forUser(user.id)) ?? UserEntitlement.defaultFreeFor(user.id)
        return UserPlanTransformer.transform(entitlement)
      },
    })
  }
}
