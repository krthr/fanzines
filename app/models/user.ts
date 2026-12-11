import { hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import { UserSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { withSocialIdentity } from '@adonisplus/persona/social'
import { withRoles } from '@adonisplus/permissions'
import Role from '#models/role'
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
  @hasMany(() => Zine)
  declare zines: HasMany<typeof Zine>

  @hasMany(() => ZineAsset)
  declare zineAssets: HasMany<typeof ZineAsset>

  @hasMany(() => ZinePublication)
  declare zinePublications: HasMany<typeof ZinePublication>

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
