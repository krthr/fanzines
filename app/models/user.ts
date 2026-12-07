import { UserSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { withSocialIdentity } from '@adonisplus/persona/social'
import { withRoles } from '@adonisplus/permissions'
import Role from '#models/role'
import { Roles } from '#values/roles'

export default class User extends compose(
  UserSchema,
  withSocialIdentity(),
  withRoles({
    roleModel: () => Role,
    pivotTable: 'user_roles',
  })
) {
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
