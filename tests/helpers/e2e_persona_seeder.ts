import { BaseSeeder } from '@adonisjs/lucid/seeders'
import Role from '#models/role'
import User from '#models/user'
import { grantManualCompPro, seedDraftZinesForUser } from '#tests/helpers/entitlement_fixtures'

// Copied into the temporary app after Google signup has created and linked each user.
export default class extends BaseSeeder {
  static environment = ['test']

  async run() {
    const pro = await User.findByOrFail('email', 'pro@example.test')
    await grantManualCompPro(pro)
    await seedDraftZinesForUser(pro, 10, 'Studio')
    await seedDraftZinesForUser(await User.findByOrFail('email', 'quota@example.test'), 10)
    const admin = await User.findByOrFail('email', 'admin@example.test')
    await admin.assignRole(await Role.ensureAdmin())
  }
}
