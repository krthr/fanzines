import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import MigrateZineAssets from '#commands/migrate_zine_assets'
import { UserFactory } from '#database/factories/user_factory'
import ZineAsset from '#models/zine_asset'
import { seedDraftZinesForUser } from '#tests/helpers/entitlement_fixtures'
import { library } from '#tests/helpers/image_quota'
import { setupPublishedZine, TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'

test.group('Command zines:migrate-assets-to-r2', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })

  test('reports pending files without copying by default', async () => {
    using local = drive.fake('fs')
    using r2 = drive.fake('r2')
    const { zine } = await setupPublishedZine()
    zine.coverKey = `zine-covers/${zine.userId}/draft.png`
    await zine.save()
    await local.put(zine.coverKey, TINY_PNG_BYTES)

    const command = await ace.create(MigrateZineAssets, [])
    await command.exec()

    command.assertExitCode(1)
    command.assertLogMatches(/Copied 0, verified 0, pending 1, failed 0/)
    r2.assertMissing(zine.coverKey)
  })

  test('copies recorded images, covers and social previews once, preserving keys and bytes', async ({
    assert,
  }) => {
    using local = drive.fake('fs')
    using r2 = drive.fake('r2')
    const owner = await library()
    await owner.createImageDraft()
    const asset = await ZineAsset.findByOrFail('userId', owner.user.id)
    const { zine, publication } = await setupPublishedZine()
    zine.coverKey = `zine-covers/${zine.userId}/draft.png`
    await zine.save()
    publication.coverKey = `zine-published/${publication.publicId}/cover.png`
    publication.ogImageKey = `zine-published/${publication.publicId}/og.png`
    await publication.save()
    const keys = [zine.coverKey, publication.coverKey, publication.ogImageKey]
    for (const key of keys) await local.put(key, TINY_PNG_BYTES)
    await local.put('zine-assets/unused.png', TINY_PNG_BYTES)

    const command = await ace.create(MigrateZineAssets, ['--copy'])
    await command.exec()

    command.assertSucceeded()
    command.assertLogMatches(/Copied 4, verified 4, pending 0, failed 0/)
    r2.assertMissing('zine-assets/unused.png')
    for (const key of [asset.storageKey, ...keys]) {
      local.assertExists(key)
      assert.deepEqual(await r2.getBytes(key), await local.getBytes(key))
    }

    const retry = await ace.create(MigrateZineAssets, ['--copy'])
    await retry.exec()
    retry.assertSucceeded()
    retry.assertLogMatches(/Copied 0, verified 4, pending 0, failed 0/)
  })

  test('verifies matching files in read-only mode without changing either copy', async ({
    assert,
  }) => {
    using local = drive.fake('fs')
    using r2 = drive.fake('r2')
    const { zine } = await setupPublishedZine()
    zine.coverKey = `zine-covers/${zine.userId}/draft.png`
    await zine.save()
    await local.put(zine.coverKey, TINY_PNG_BYTES)
    await r2.put(zine.coverKey, TINY_PNG_BYTES)

    const command = await ace.create(MigrateZineAssets, [])
    await command.exec()

    command.assertSucceeded()
    command.assertLogMatches(/Copied 0, verified 1, pending 0, failed 0/)
    assert.equal(Buffer.compare(await local.getBytes(zine.coverKey), TINY_PNG_BYTES), 0)
    assert.equal(Buffer.compare(await r2.getBytes(zine.coverKey), TINY_PNG_BYTES), 0)
  })

  test('rejects equal-length conflicting files without overwriting them in {mode} mode')
    .with([
      { mode: 'read-only', args: [] },
      { mode: 'copy', args: ['--copy'] },
    ])
    .run(async ({ assert }, { args }) => {
      using local = drive.fake('fs')
      using r2 = drive.fake('r2')
      const { zine } = await setupPublishedZine()
      zine.coverKey = `zine-covers/${zine.userId}/draft.png`
      await zine.save()
      await local.put(zine.coverKey, TINY_PNG_BYTES)
      const different = Buffer.from(TINY_PNG_BYTES).reverse()
      await r2.put(zine.coverKey, different)

      const command = await ace.create(MigrateZineAssets, args)
      await command.exec()

      command.assertExitCode(1)
      command.assertLogMatches(/R2 contents differ/)
      command.assertLogMatches(/Copied 0, verified 0, pending 0, failed 1/)
      assert.equal(Buffer.compare(await local.getBytes(zine.coverKey), TINY_PNG_BYTES), 0)
      assert.equal(Buffer.compare(await r2.getBytes(zine.coverKey), different), 0)
    })

  test('copies and verifies the 101st cover after a full batch', async ({ assert }) => {
    using local = drive.fake('fs')
    using r2 = drive.fake('r2')
    const owner = await UserFactory.create()
    await seedDraftZinesForUser(owner, 101)
    const drafts = await owner.related('zines').query().orderBy('id')
    for (const draft of drafts) {
      draft.coverKey = `zine-covers/${owner.id}/${draft.id}.png`
      await draft.save()
      await local.put(draft.coverKey, TINY_PNG_BYTES)
    }

    const command = await ace.create(MigrateZineAssets, ['--copy'])
    await command.exec()

    command.assertSucceeded()
    command.assertLogMatches(/Copied 101, verified 101, pending 0, failed 0/)
    const lastKey = drafts[100].coverKey!
    assert.equal(Buffer.compare(await r2.getBytes(lastKey), TINY_PNG_BYTES), 0)
  })

  test('rejects an empty publication {field} before copying')
    .with([
      { field: 'coverKey', filename: 'cover.png' },
      { field: 'ogImageKey', filename: 'og.png' },
    ] as const)
    .run(async ({}, { field, filename }) => {
      using local = drive.fake('fs')
      using r2 = drive.fake('r2')
      const { publication } = await setupPublishedZine()
      const key = `zine-published/${publication.publicId}/${filename}`
      publication[field] = key
      await publication.save()
      await local.put(key, Buffer.alloc(0))

      const command = await ace.create(MigrateZineAssets, ['--copy'])
      await command.exec()

      command.assertExitCode(1)
      command.assertLogMatches(/Empty or corrupt local file/)
      command.assertLogMatches(/Copied 0, verified 0, pending 0, failed 1/)
      local.assertExists(key)
      r2.assertMissing(key)
    })

  test('reports a missing local file and continues copying other files', async () => {
    using local = drive.fake('fs')
    using r2 = drive.fake('r2')
    const { publication } = await setupPublishedZine()
    publication.coverKey = `zine-published/${publication.publicId}/missing.png`
    publication.ogImageKey = `zine-published/${publication.publicId}/og.png`
    await publication.save()
    await local.put(publication.ogImageKey, TINY_PNG_BYTES)

    const command = await ace.create(MigrateZineAssets, ['--copy'])
    await command.exec()

    command.assertExitCode(1)
    command.assertLogMatches(/Missing local file .*missing.png/)
    command.assertLogMatches(/Copied 1, verified 1, pending 0, failed 1/)
    r2.assertExists(publication.ogImageKey)
  })

  test('rejects a local upload whose bytes no longer match its asset identifier', async () => {
    using local = drive.fake('fs')
    using r2 = drive.fake('r2')
    const owner = await library()
    await owner.createImageDraft()
    const asset = await ZineAsset.findByOrFail('userId', owner.user.id)
    await local.put(asset.storageKey, 'corrupt')

    const command = await ace.create(MigrateZineAssets, ['--copy'])
    await command.exec()

    command.assertExitCode(1)
    command.assertLogMatches(/corrupt local file/)
    r2.assertMissing(asset.storageKey)
  })
})
