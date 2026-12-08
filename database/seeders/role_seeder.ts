import { BaseSeeder } from '@adonisjs/lucid/seeders'
import Role from '#models/role'
import { permissions } from '#start/permissions'
import { Roles } from '#values/roles'

export default class extends BaseSeeder {
  async run() {
    const admin = await Role.firstOrCreate({ name: Roles.ADMIN })
    await admin.syncPermissions(permissions.active())
  }
}
