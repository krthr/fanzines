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
    const active =
      !client && this.$preloaded.entitlement !== undefined
        ? (this.entitlement ?? UserEntitlement.defaultFreeFor(this.id))
        : await UserEntitlement.forUserOrDefault(this.id, client)

    return {
      plan: active.effectivePlan(),
      isPro: active.hasActivePro(),
      maxZines: active.maxZines(),
      maxAssetBytes: active.maxAssetBytes(),
    }
  }

  async isAdmin() {
    return this.hasRole(Roles.ADMIN)
  }
}
