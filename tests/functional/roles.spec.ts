import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Role from '#models/role'
import { UserFactory } from '#database/factories/user_factory'
import { permissions } from '#start/permissions'
import { Roles } from '#values/roles'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'

test.group('Admin role and permissions', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('seeds the admin role idempotently with all active permissions', async ({ assert, db }) => {
    await testUtils.db().seed()
    await testUtils.db().seed()

    await db.assertCount('roles', 1)

    const adminRole = await Role.findByOrFail('name', Roles.ADMIN)
    assert.deepEqual(adminRole.permissions, permissions.active())
  })

  test('grants admin access only to users assigned the admin role', async ({ assert }) => {
    await testUtils.db().seed()
    const adminRole = await Role.findByOrFail('name', Roles.ADMIN)

    const adminUser = await UserFactory.create()
    await adminUser.assignRole(adminRole)

    const regularUser = await UserFactory.create()

    assert.isTrue(await adminUser.isAdmin())
    assert.isFalse(await regularUser.isAdmin())

    const adminAccess = await permissions.createAccessFor(adminUser)
    const regularAccess = await permissions.createAccessFor(regularUser)

    assert.isTrue(adminAccess.allows('admin.access'))
    assert.isTrue(regularAccess.denies('admin.access'))
  })

  test('cascades deletes to social identities and user roles in SQLite', async ({ db }) => {
    await testUtils.db().seed()
    const adminRole = await Role.findByOrFail('name', Roles.ADMIN)
    const user = await UserFactory.create()
    await user.assignRole(adminRole)

    const socialUser = useFakeGoogleOAuth({
      user: {
        id: 'google-cascade-1',
        email: user.email,
      },
    })
    await user.linkSocialIdentity('google', socialUser)

    await db.assertCount('social_identities', 1)
    await db.assertCount('user_roles', 1)

    await user.delete()

    await db.assertEmpty('social_identities')
    await db.assertEmpty('user_roles')
  })
})
