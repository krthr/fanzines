import { DateTime } from 'luxon'
import ace from '@adonisjs/core/services/ace'
import PruneZineAssets from '#commands/prune_zine_assets'
import { test } from '@japa/runner'
import { urlFor } from '@adonisjs/core/services/url_builder'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import {
  FREE_MAX_ASSET_BYTES_PER_USER as limit,
  FREE_MAX_ZINES_PER_USER,
} from '#values/zine_limits'
import {
  seedAssetsSummingToBytes,
  seedDraftZinesForUser,
} from '#tests/helpers/entitlement_fixtures'
import { TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'
import { library, status } from '#tests/helpers/image_quota'
import type { Data } from '../../.adonisjs/client/data.js'

const origin = `http://${process.env.HOST}:${process.env.PORT}`

test.group('Image quota recovery', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))
  group.each.setup(() => {
    drive.fake('fs')
    return () => drive.restore('fs')
  })

  test('only the final project frees shared images, independently of other owners', async ({
    assert,
  }) => {
    const owner = await library()
    const { hash, bytes, id } = await owner.createImageDraft()
    const other = await library('other@example.com')
    await other.createImageDraft()
    assert.equal(await status(owner.duplicate(id)), 302)
    const before = await owner.quota()
    assert.equal(before.usedBytes.raw, bytes)
    assert.equal(before.projects[id].reclaimable, '0B')
    assert.equal(before.projects[id].shared, before.usedBytes.formatted)
    assert.equal(await status(owner.destroy(id)), 302)
    const after = await owner.quota()
    const copy = Number(Object.keys(after.projects)[0])
    assert.equal(after.projects[copy].reclaimable, before.usedBytes.formatted)
    assert.isNull(after.projects[copy].shared)
    assert.equal(await status(owner.destroy(copy)), 302)
    const releasedQuota = await owner.quota()
    assert.equal(releasedQuota.usedBytes.raw, 0)
    const otherQuota = await other.quota()
    assert.equal(otherQuota.usedBytes.raw, bytes)
    assert.equal(await status(owner.save(hash)), 200)
    const reactivated = await owner.quota()
    assert.equal(reactivated.usedBytes.raw, bytes)
  })

  test('keeps snapshot-only bytes until republishing the edited draft', async ({ assert }) => {
    const owner = await library()
    const { id, bytes, hash } = await owner.createImageDraft()
    const published = await owner.publish(id)
    const { data: publication } = (await published.json()) as { data: Data.ZinePublication }
    const before = await owner.quota()
    assert.equal(before.projects[id].reclaimable, before.usedBytes.formatted)
    assert.equal(await status(owner.save(undefined, id)), 200)
    const snapshotOnly = await owner.quota()
    assert.equal(snapshotOnly.usedBytes.raw, bytes)
    const image = await fetch(
      origin +
        urlFor('published_zine_assets.show', { publicId: publication.publicId, sha256: hash })
    )
    assert.equal(image.status, 200)
    assert.equal(await status(owner.publish(id)), 200)
    const republished = await owner.quota()
    assert.equal(republished.usedBytes.raw, 0)
  })

  test('counts uploads from a failed save and rejects cached or duplicate reuse over the limit', async ({
    assert,
  }) => {
    const owner = await library()
    const { id, hash } = await owner.createImageDraft()
    assert.equal(await status(owner.save(undefined, id)), 200)
    const afterRemoval = await owner.quota()
    assert.equal(afterRemoval.usedBytes.raw, 0)
    const uploaded = await owner.upload('jpeg')
    const pending = (await uploaded.json()) as { data: Data.ZineAsset }
    await seedAssetsSummingToBytes(owner.user, limit - pending.data.bytes.raw)
    assert.equal(await status(owner.save(pending.data.sha256, id, 1)), 409)
    const failed = await owner.save(hash, id, 2)
    assert.equal(failed.status, 422)
    const error = (await failed.json()) as { quota: string }
    assert.equal(error.quota, 'images')
    assert.equal(await status(owner.upload()), 422)
    assert.equal(await status(owner.upload('jpeg')), 200)
    const usage = await owner.quota()
    assert.equal(usage.usedBytes.raw, limit)
    assert.equal(usage.pending, usage.usedBytes.formatted)
    assert.equal(await status(owner.save(pending.data.sha256, id, 2)), 200)
  })

  test('rechecks remaining capacity after a competing upload finishes during storage I/O', async ({
    assert,
  }) => {
    const owner = await library()
    await seedAssetsSummingToBytes(owner.user, limit - TINY_PNG_BYTES.length)
    const disk = drive.use()
    const put = disk.put.bind(disk)
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    disk.put = async (...args) => {
      started.resolve()
      await resume.promise
      return put(...args)
    }
    const first = owner.upload()
    await started.promise
    disk.put = put
    try {
      assert.equal(await status(owner.upload('jpeg')), 200)
    } finally {
      resume.resolve()
    }
    assert.equal(await status(first), 422)
    assert.equal(await status(owner.upload()), 422)
  })

  test('a fresh upload of a pruned hash survives deletion of the old file', async ({ assert }) => {
    const owner = await library()
    const { id, hash, bytes } = await owner.createImageDraft()
    assert.equal(await status(owner.destroy(id)), 302)
    const old = DateTime.now().minus({ hours: 48 }).toSQL()
    await owner.user
      .related('zineAssets')
      .query()
      .where('sha256', hash)
      .update({ createdAt: old, releasedAt: old })

    const disk = drive.use()
    const remove = disk.delete.bind(disk)
    disk.delete = async (key) => {
      disk.delete = remove
      assert.equal(await status(owner.upload()), 200)
      return remove(key)
    }
    const prune = await ace.create(PruneZineAssets, ['--json'])
    await prune.exec()
    prune.assertSucceeded()
    const usage = await owner.quota()
    assert.equal(usage.usedBytes.raw, bytes)
    const saved = await owner.save(hash)
    const { data } = (await saved.json()) as { data: { id: number } }
    const image = await owner.readImage(data.id, hash)
    assert.equal(image.status, 200)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), TINY_PNG_BYTES)
  })

  test('releases the draft slot separately from pending image storage', async ({ assert }) => {
    const owner = await library()
    const created = await owner.save()
    const { data } = (await created.json()) as { data: { id: number } }
    await seedDraftZinesForUser(owner.user, FREE_MAX_ZINES_PER_USER - 1)
    await seedAssetsSummingToBytes(owner.user, limit)
    assert.equal(await status(owner.save()), 422)
    assert.equal(await status(owner.destroy(data.id)), 302)
    assert.equal(await status(owner.save()), 200)
    assert.equal(await status(owner.upload()), 422)
  })
})
