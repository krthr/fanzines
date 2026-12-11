import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import PruneZineAssets from '#commands/prune_zine_assets'
import { UserFactory } from '#database/factories/user_factory'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import ZinePublication from '#models/zine_publication'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { ZineVisibility } from '#values/zine_visibility'
import { TINY_PNG_BYTES, createSampleZineDocument } from '#tests/helpers/zine_fixtures'

test.group('Command zines:prune-assets', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })

  test('prunes only unreferenced assets older than the grace window', async ({ db }) => {
    using fakeDisk = drive.fake('fs')
    const user = await UserFactory.create()

    const oldTime = DateTime.now().minus({ hours: 48 })
    const recentTime = DateTime.now().minus({ hours: 1 })

    const orphanOld = await ZineAsset.create({
      userId: user.id,
      sha256: '1'.repeat(64),
      storageKey: `zine-assets/${user.id}/${'1'.repeat(64)}.png`,
      mimeType: 'image/png',
      bytes: TINY_PNG_BYTES.byteLength,
      createdAt: oldTime,
    })

    const orphanRecent = await ZineAsset.create({
      userId: user.id,
      sha256: '2'.repeat(64),
      storageKey: `zine-assets/${user.id}/${'2'.repeat(64)}.png`,
      mimeType: 'image/png',
      bytes: TINY_PNG_BYTES.byteLength,
      createdAt: recentTime,
    })

    const usedInDraft = await ZineAsset.create({
      userId: user.id,
      sha256: '3'.repeat(64),
      storageKey: `zine-assets/${user.id}/${'3'.repeat(64)}.png`,
      mimeType: 'image/png',
      bytes: TINY_PNG_BYTES.byteLength,
      createdAt: oldTime,
    })

    const usedInPub = await ZineAsset.create({
      userId: user.id,
      sha256: '4'.repeat(64),
      storageKey: `zine-assets/${user.id}/${'4'.repeat(64)}.png`,
      mimeType: 'image/png',
      bytes: TINY_PNG_BYTES.byteLength,
      createdAt: oldTime,
    })

    for (const asset of [orphanOld, orphanRecent, usedInDraft, usedInPub]) {
      await drive.use().put(asset.storageKey, TINY_PNG_BYTES)
    }

    const zine = await Zine.create({
      userId: user.id,
      title: 'Keep me',
      format: 'mini-8',
      paperSize: 'a4',
      schemaVersion: 1,
      version: 1,
      document: createSampleZineDocument({ assetSha256: usedInDraft.sha256 }),
      elementCount: 2,
      filledPageCount: 1,
    })
    await zine.related('assets').sync([usedInDraft.id])

    const pub = await ZinePublication.create({
      zineId: zine.id,
      userId: user.id,
      publicId: 'prune-test-pub-id-01',
      status: ZinePublicationStatus.ACTIVE,
      visibility: ZineVisibility.UNLISTED,
      publishedVersion: 1,
      title: 'Published',
      allowDownloadFanzine: false,
      document: createSampleZineDocument({ assetSha256: usedInPub.sha256 }),
      publishedAt: DateTime.now(),
    })
    await pub.related('assets').sync([usedInPub.id])

    // Dry-run does not delete
    const dryRun = await ace.create(PruneZineAssets, ['--dry-run', '--json'])
    await dryRun.exec()
    dryRun.assertSucceeded()
    await db.assertModelExists(orphanOld)
    fakeDisk.assertExists(orphanOld.storageKey)

    // Actual run deletes only orphanOld
    const command = await ace.create(PruneZineAssets, ['--grace-hours=24', '--json'])
    await command.exec()
    command.assertSucceeded()

    await db.assertModelMissing(orphanOld)
    fakeDisk.assertMissing(orphanOld.storageKey)

    await db.assertModelExists(orphanRecent)
    await db.assertModelExists(usedInDraft)
    await db.assertModelExists(usedInPub)
    fakeDisk.assertExists(orphanRecent.storageKey)
    fakeDisk.assertExists(usedInDraft.storageKey)
    fakeDisk.assertExists(usedInPub.storageKey)
  })
})
