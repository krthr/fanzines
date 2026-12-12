import { inject } from '@adonisjs/core'
import { HttpContext } from '@adonisjs/core/http'
import type User from '#models/user'
import { BaseTransformer } from '@adonisjs/core/transformers'

export default class UserTransformer extends BaseTransformer<User> {
  toObject() {
    return this.pick(this.resource, [
      'id',
      'fullName',
      'email',
      'createdAt',
      'updatedAt',
      'initials',
    ])
  }

  forCatalog() {
    return this.pick(this.resource, ['id', 'fullName', 'email'])
  }

  @inject()
  forAdmin({ i18n }: HttpContext) {
    return {
      ...this.forCatalog(),
      isPro: this.whenLoaded(this.resource.entitlement).value?.hasActivePro() ?? false,
      zineCount: Number(this.resource.$extras.zines_count),
      joined: {
        raw: this.resource.createdAt.toISO(),
        formatted: i18n.formatDate(this.resource.createdAt, { dateStyle: 'medium' }),
      },
    }
  }
}
