import { hasMany, hasOne } from '@adonisjs/lucid/orm'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { HasMany, HasOne } from '@adonisjs/lucid/types/relations'
import { UserSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { withSocialIdentity } from '@adonisplus/persona/social'
import { withRoles } from '@adonisplus/permissions'
import Role from '#models/role'
import UserEntitlement from '#models/user_entitlement'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import ZinePublication from '#models/zine_publication'
import { Roles } from '#values/roles'

export default class User extends compose(
  UserSchema,
  withSocialIdentity(),
  withRoles({
    roleModel: () => Role,
    pivotTable: 'user_roles',
  })
) {
  @hasOne(() => UserEntitlement)
  declare entitlement: HasOne<typeof UserEntitlement>

  @hasMany(() => Zine)
  declare zines: HasMany<typeof Zine>

  @hasMany(() => ZineAsset)
  declare zineAssets: HasMany<typeof ZineAsset>

  @hasMany(() => ZinePublication)
  declare zinePublications: HasMany<typeof ZinePublication>

  async limits(client?: TransactionClientContract) {
    const entitlement =
      !client && this.$preloaded.entitlement !== undefined
        ? this.entitlement
        : await UserEntitlement.forUser(this.id, client)
    const active = entitlement ?? UserEntitlement.defaultFreeFor(this.id)

    return {
      plan: active.effectivePlan(),
      isPro: active.hasActivePro(),
      maxZines: active.maxZines(),
      maxAssetBytes: active.maxAssetBytes(),
    }
  }

  get initials() {
    const [first, last] = this.fullName ? this.fullName.split(' ') : this.email.split('@')
    if (first && last) {
      return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
    }

    return `${first.slice(0, 2)}`.toUpperCase()
  }

  async isAdmin() {
    return this.hasRole(Roles.ADMIN)
  }
}
