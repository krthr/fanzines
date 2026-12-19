import string from '@adonisjs/core/helpers/string'
import { useFakePostHog } from '#tests/helpers/fake_posthog'
import { DateTime } from 'luxon'
import ace from '@adonisjs/core/services/ace'
import PruneZineAssets from '#commands/prune_zine_assets'
import { test, timeTravel } from '@japa/runner'
import { urlFor } from '@adonisjs/core/services/url_builder'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import { useFakeDisk } from '#tests/helpers/drive'
import limiter from '@adonisjs/limiter/services/main'
import {
  FREE_MAX_ASSET_BYTES_PER_USER as limit,
  FREE_MAX_ZINES_PER_USER,
} from '#values/zine_limits'
import {
  extractInertiaPageFromHtml,
  seedAssetsSummingToBytes,
  seedDraftZinesForUser,
} from '#tests/helpers/entitlement_fixtures'
import { sizedPngBytes, TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'
import { library, status } from '#tests/helpers/image_quota'
import { publicationForm } from '#tests/helpers/publication'
import { setupImageDraft, setupOwnedImage, useR2ImageSigning } from '#tests/helpers/r2_images'
import type { Data } from '../../.adonisjs/client/data.js'

const origin = `http://${process.env.HOST}:${process.env.PORT}`

test.group('Image quota recovery', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))

  group.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })

  test('undo can restore an old owned image after pruning while a sibling still uses the shared original', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const { owner } = await setupImageDraft(disk)
    const { id, hash } = await setupOwnedImage(owner)
    timeTravel(new Date(Date.now() + 70 * 60_000))
    assert.equal(await status(owner.save(undefined, id)), 200)
    const prune = await ace.create(PruneZineAssets, ['--grace-hours=1', '--json'])
    await prune.exec()
    prune.assertSucceeded()
    assert.equal(await status(owner.save(hash, id, 2)), 200)
    const restored = await owner.readImage(id, hash)
    assert.deepEqual(Buffer.from(await restored.arrayBuffer()), TINY_PNG_BYTES)
  })

  test('deleting an older independent fanzine starts its own file grace period', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const { owner } = await setupImageDraft(disk)
    const { id, storageKey } = await setupOwnedImage(owner)
    timeTravel(new Date(Date.now() + 70 * 60_000))
    assert.equal(await status(owner.destroy(id)), 302)
    const prune = await ace.create(PruneZineAssets, ['--grace-hours=1', '--json'])
    await prune.exec()
    prune.assertSucceeded()
    disk.assertExists(storageKey)
  })

  test('{$self} restarts the grace period for the image removed from the reader')
    .with(['republishing', 'unpublishing'])
    .run(async ({ assert }, action) => {
      using disk = drive.fake('fs')
      const shared = await setupImageDraft(disk)
      const { owner } = shared
      const { id, hash, storageKey } = await setupOwnedImage(owner)
      const published = await owner.publish(id)
      const { data } = (await published.json()) as {
        data: Data.ZinePublication.Variants['forSharing']
      }
      const path = urlFor('published_zine_assets.show', { publicId: data.publicId, sha256: hash })
      assert.equal(await status(owner.save(undefined, id)), 200)

      timeTravel('70m')
      assert.equal(await status(fetch(origin + path)), 200)
      const change =
        action === 'republishing'
          ? owner.publish(id, undefined, { version: 2, revision: data.revision })
          : owner.unpublish(id, data.revision)
      assert.equal(await status(change), 200)
      assert.equal(await status(fetch(origin + path)), 404)
      const immediate = await ace.create(PruneZineAssets, ['--grace-hours=1', '--json'])
      await immediate.exec()
      immediate.assertSucceeded()
      disk.assertExists(storageKey)

      timeTravel('70m')
      const later = await ace.create(PruneZineAssets, ['--grace-hours=1', '--json'])
      await later.exec()
      later.assertSucceeded()
      disk.assertMissing(storageKey)
      disk.assertExists(shared.storageKey)
    })

  test('a {mode} protects the last independent file and its original until grace expires')
    .with([
      { mode: 'dry run', dryRun: true },
      { mode: 'cleanup', dryRun: false },
    ])
    .run(async ({ assert }, { dryRun }) => {
      using disk = drive.fake('fs')
      const owner = await library()
      const first = await setupOwnedImage(owner)
      const last = await setupOwnedImage(owner)
      // The upload keeps the original charged while the two fanzines are deleted.
      assert.equal(await status(owner.upload('png', string.uuid())), 200)
      assert.equal(await status(owner.destroy(first.id)), 302)
      timeTravel('1h')
      assert.equal(await status(owner.destroy(last.id)), 302)

      // Only the last deletion is still within its 24-hour grace period.
      timeTravel('23.5h')
      const command = await ace.create(
        PruneZineAssets,
        dryRun ? ['--dry-run', '--json'] : ['--json']
      )
      await command.exec()
      command.assertSucceeded()
      command.assertLog(
        JSON.stringify({
          dryRun,
          graceHours: 24,
          orphanCount: 1,
          deletedCount: dryRun ? 0 : 1,
          reclaimedBytes: first.bytes,
          failedCount: 0,
        })
      )
      disk.assertExists(last.storageKey)
      if (dryRun) {
        disk.assertExists(first.storageKey)
        return
      }
      disk.assertMissing(first.storageKey)

      timeTravel('1h')
      const expired = await ace.create(PruneZineAssets, ['--json'])
      await expired.exec()
      expired.assertSucceeded()
      expired.assertLog(
        JSON.stringify({
          dryRun: false,
          graceHours: 24,
          orphanCount: 2,
          deletedCount: 2,
          reclaimedBytes: last.bytes * 2,
          failedCount: 0,
        })
      )
      disk.assertMissing(last.storageKey)
    })

  test('a live reservation keeps an owned file available for a pending save', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const { owner } = await setupImageDraft(disk)
    const { id, hash } = await setupOwnedImage(owner)
    const editor = string.uuid()
    assert.equal(await status(owner.upload('png', editor)), 200)
    assert.equal(await status(owner.save(undefined, id)), 200)
    timeTravel(new Date(Date.now() + 60_000))
    const prune = await ace.create(PruneZineAssets, ['--grace-hours=0', '--json'])
    await prune.exec()
    prune.assertSucceeded()
    assert.equal(await status(owner.save(hash, id, 2, editor)), 200)
    const image = await owner.readImage(id, hash)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), TINY_PNG_BYTES)
  })

  test('a dry run excludes live reservations even with zero file grace', async () => {
    using disk = drive.fake('fs')
    const { owner, id } = await setupImageDraft(disk)
    await owner.upload('png', string.uuid())
    await owner.destroy(id)
    timeTravel(new Date(Date.now() + 60_000))
    const preview = await ace.create(PruneZineAssets, ['--grace-hours=0', '--dry-run', '--json'])
    await preview.exec()
    preview.assertSucceeded()
    preview.assertLog(
      JSON.stringify({
        dryRun: true,
        graceHours: 0,
        orphanCount: 0,
        deletedCount: 0,
        reclaimedBytes: 0,
        failedCount: 0,
      })
    )
  })

  test('a live upload still saves after deleting the matching fanzine and pruning immediately', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const { owner, id, hash, bytes } = await setupImageDraft(disk)
    const editor = string.uuid()
    assert.equal(await status(owner.upload('png', editor)), 200)
    assert.equal(await status(owner.destroy(id)), 302)
    timeTravel(new Date(Date.now() + 60_000))
    const prune = await ace.create(PruneZineAssets, ['--grace-hours=0', '--json'])
    await prune.exec()
    prune.assertSucceeded()
    const quota = await owner.quota()
    assert.equal(quota.pending?.raw, bytes)
    const retry = await owner.save(hash, undefined, 1, editor)
    assert.equal(retry.status, 200)
    const { data: saved } = (await retry.json()) as { data: { id: number } }
    const image = await owner.readImage(saved.id, hash)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), TINY_PNG_BYTES)
  })

  test('pruning a deleted independent file leaves each matching original readable at its own link', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const shared = await setupImageDraft(disk)
    const { owner, hash } = shared
    const deleted = await setupOwnedImage(owner)
    const sibling = await setupOwnedImage(owner)
    const other = await library('other@example.com')
    const foreign = await setupOwnedImage(other)
    const published = await owner.publish(sibling.id)
    const {
      data: { publicId },
    } = (await published.json()) as { data: Data.ZinePublication }
    const link = urlFor('published_zines.show', { publicId })
    assert.equal(await status(owner.save(undefined, sibling.id)), 200)
    assert.equal(await status(owner.destroy(deleted.id)), 302)
    timeTravel(new Date(Date.now() + 70 * 60_000))
    const prune = await ace.create(PruneZineAssets, ['--grace-hours=1', '--json'])
    await prune.exec()
    prune.assertSucceeded()
    disk.assertMissing(deleted.storageKey)
    assert.equal(await status(owner.readImage(deleted.id, hash)), 404)
    assert.equal(await status(owner.readImage(sibling.id, hash)), 404)
    const page = await fetch(origin + link)
    const {
      props: { publication },
    } = extractInertiaPageFromHtml<{
      publication: Data.ZinePublication.Variants['forReader']
    }>(await page.text())
    assert.include(publication.document.pages[0].elements[1], { src: 'asset://' + hash })
    const reader = await fetch(origin + publication.assetUrls[hash])
    assert.deepEqual(Buffer.from(await reader.arrayBuffer()), TINY_PNG_BYTES)

    const reopen = async (viewer: typeof owner, id: number) => {
      const response = await viewer.readPage(urlFor('zines.edit', { id }))
      const {
        props: { zine },
      } = extractInertiaPageFromHtml<{ zine: Data.Zine.Variants['forEditor'] }>(
        await response.text()
      )
      assert.include(zine.document.pages[0].elements[1], { src: 'asset://' + hash })
      const original = await viewer.request(zine.assetUrls[hash], 'GET')
      assert.deepEqual(Buffer.from(await original.arrayBuffer()), TINY_PNG_BYTES)
    }
    await reopen(owner, shared.id)
    await reopen(other, foreign.id)
    useR2ImageSigning()
    const renewed = await fetch(origin + publication.assetUrls[hash], { redirect: 'manual' })
    assert.equal(
      new URL(renewed.headers.get('location')!).pathname,
      '/test-images/' + sibling.storageKey
    )
  })

  test('only the final project frees shared images, independently of other owners', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { hash, bytes, id } = await owner.createImageDraft()
    const other = await library('other@example.com')
    await other.createImageDraft()
    assert.equal(await status(owner.duplicate(id)), 302)
    const before = await owner.quota()
    assert.equal(before.usedBytes.raw, bytes)
    assert.equal(before.projects[id].reclaimable.formatted, '0B')
    assert.deepEqual(before.projects[id].shared, before.usedBytes)
    assert.equal(await status(owner.destroy(id)), 302)
    const after = await owner.quota()
    const copy = Number(Object.keys(after.projects)[0])
    assert.deepEqual(after.projects[copy].reclaimable, before.usedBytes)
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
    useFakeDisk()
    const owner = await library()
    const { id, bytes, hash } = await owner.createImageDraft()
    const published = await owner.publish(id)
    const { data: publication } = (await published.json()) as {
      data: Data.ZinePublication.Variants['forSharing']
    }
    const before = await owner.quota()
    assert.equal(before.projects[id].reclaimable.formatted, before.usedBytes.formatted)
    assert.equal(await status(owner.save(undefined, id)), 200)
    const snapshotOnly = await owner.quota()
    assert.equal(snapshotOnly.usedBytes.raw, bytes)
    const image = await fetch(
      origin +
        urlFor('published_zine_assets.show', { publicId: publication.publicId, sha256: hash })
    )
    assert.equal(image.status, 200)
    assert.equal(
      await status(owner.publish(id, undefined, { version: 2, revision: publication.revision })),
      200
    )
    const republished = await owner.quota()
    assert.equal(republished.usedBytes.raw, 0)
  })

  test('counts uploads from a failed save and rejects cached or duplicate reuse over the limit', async ({
    assert,
  }) => {
    useFakeDisk()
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
    assert.deepEqual(usage.pending, usage.usedBytes)
    assert.equal(await status(owner.save(pending.data.sha256, id, 2)), 200)
  })

  test('a failed duplicate save retains space across deletion and other editor saves', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id, hash, bytes } = await owner.createImageDraft()
    const editor = string.uuid()
    await seedAssetsSummingToBytes(owner.user, limit - bytes)
    assert.equal(await status(owner.upload('png', editor)), 200)
    assert.equal(await status(owner.save(hash, id, 2, editor)), 409)
    assert.equal(await status(owner.save(hash, id, 1, string.uuid())), 200)
    const before = await owner.quota()
    assert.equal(before.projects[id].reclaimable.raw, 0)
    assert.equal(await status(owner.destroy(id)), 302)
    assert.equal(await status(owner.upload('jpeg')), 422)
    const retry = await owner.save(hash, undefined, 1, editor)
    assert.equal(retry.status, 200)
    const { data } = (await retry.json()) as { data: { id: number } }
    const after = await owner.quota()
    assert.equal(after.projects[data.id].reclaimable.raw, bytes)
  })

  test('a failed preview deletion after unpublishing is retried by pruning', async ({ assert }) => {
    using disk = drive.fake('fs')
    const owner = await library()
    const { id } = await owner.createImageDraft()
    const storage = drive.use()
    const put = storage.put.bind(storage)
    const previews: string[] = []
    storage.put = async (key, ...args) => {
      previews.push(key)
      return put(key, ...args)
    }
    assert.equal(await status(owner.publish(id, publicationForm('Last issue'))), 200)
    assert.lengthOf(previews, 2)
    const remove = storage.delete.bind(storage)
    storage.delete = async (key) => {
      if (key === previews[0]) throw new Error('Temporary storage failure')
      return remove(key)
    }
    assert.equal(await status(owner.unpublish(id)), 200)
    disk.assertExists(previews[0])
    disk.assertMissing(previews[1])
    storage.delete = remove
    const prune = await ace.create(PruneZineAssets, ['--json'])
    await prune.exec()
    prune.assertSucceeded()
    disk.assertMissing(previews[0])
  })

  test('unpublishing a 2 MB image leaves just the editable 3 MB of the original 5 MB', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const mb = 1024 * 1024
    const first = await owner.uploadBytes(sizedPngBytes(2 * mb))
    const { data: original } = (await first.json()) as { data: Data.ZineAsset }
    const saved = await owner.save(original.sha256)
    const {
      data: { id },
    } = (await saved.json()) as { data: Data.Zine }
    const published = await owner.publish(id, publicationForm('Image issue'))
    const { data: live } = (await published.json()) as { data: Data.ZinePublication }
    const second = await owner.uploadBytes(sizedPngBytes(3 * mb))
    const { data: replacement } = (await second.json()) as { data: Data.ZineAsset }
    assert.equal(await status(owner.save(replacement.sha256, id)), 200)
    const before = await owner.quota()
    assert.equal(before.usedBytes.raw, 5 * mb)

    const review = await owner.request(urlFor('zine_publications.show', { zine_id: id }), 'GET')
    assert.include(review.headers.get('cache-control') ?? '', 'no-store')
    const { data } = (await review.json()) as {
      data: Data.ZinePublication.Variants['forWithdrawal']
    }
    assert.equal(data.reclaimable?.raw, 2 * mb)
    assert.equal(await status(owner.unpublish(id)), 200)
    const afterRemoval = await owner.quota()
    assert.equal(afterRemoval.usedBytes.raw, 3 * mb)
    assert.equal(await status(owner.readPage(live.sharePath)), 404)
    assert.equal(await status(owner.readPage(live.coverUrl!)), 404)
    assert.equal(await status(owner.readPage(urlFor('zines.edit', { id }))), 200)
    assert.equal(await status(owner.readImage(id, replacement.sha256)), 200)
  })

  test('deleting a cloud fanzine still releases its draft after creator removal', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id } = await owner.createImageDraft()
    assert.equal(await status(owner.publish(id)), 200)
    assert.equal(await status(owner.unpublish(id)), 200)
    assert.equal(await status(owner.destroy(id)), 302)
    const afterDeletion = await owner.quota()
    assert.equal(afterDeletion.usedBytes.raw, 0)
  })

  test('unpublishing during an Undo save keeps the returning photo reserved until the cover lands', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id, hash, bytes } = await owner.createImageDraft()
    assert.equal(await status(owner.publish(id)), 200)
    assert.equal(await status(owner.save(undefined, id)), 200)
    await seedAssetsSummingToBytes(owner.user, limit - bytes + 1)

    const disk = drive.use()
    const put = disk.put.bind(disk)
    disk.put = async (...args) => {
      disk.put = put
      assert.equal(await status(owner.unpublish(id)), 200)
      const during = await owner.quota()
      assert.equal(during.usedBytes.raw, limit + 1)
      return put(...args)
    }
    const cover = new Blob([TINY_PNG_BYTES], { type: 'image/png' })
    assert.equal(await status(owner.save(hash, id, 2, string.uuid(), cover)), 200)
    assert.equal(await status(owner.readImage(id, hash)), 200)
    const final = await owner.quota()
    assert.equal(final.projects[id].reclaimable.raw, bytes)
  })

  test('unpublishing protects an image still needed by {$self}')
    .with(['the draft', 'another private preview', 'a pending save'])
    .run(async ({ assert }, reference) => {
      useFakeDisk()
      const owner = await library()
      const { id, hash, bytes } = await owner.createImageDraft()
      assert.equal(await status(owner.publish(id)), 200)
      const editor = string.uuid()
      let retainedPath: string | undefined
      if (reference !== 'the draft') assert.equal(await status(owner.save(undefined, id)), 200)
      if (reference === 'another private preview') {
        const other = await owner.createImageDraft()
        const published = await owner.publish(other.id)
        const { data } = (await published.json()) as { data: Data.ZinePublication }
        assert.equal(await status(owner.save(undefined, other.id)), 200)
        await owner.retainPreviousPublication(other.id)
        assert.equal(await status(owner.unpublish(other.id)), 409)
        retainedPath = urlFor('published_zine_assets.show', {
          publicId: data.publicId,
          sha256: hash,
        })
      }
      if (reference === 'a pending save')
        assert.equal(await status(owner.upload('png', editor)), 200)

      const review = await owner.request(urlFor('zine_publications.show', { zine_id: id }), 'GET')
      const { data } = (await review.json()) as {
        data: Data.ZinePublication.Variants['forWithdrawal']
      }
      assert.equal(data.reclaimable?.raw, 0)
      assert.equal(await status(owner.unpublish(id, data.revision)), 200)
      const usage = await owner.quota()
      assert.equal(usage.usedBytes.raw, bytes)
      if (retainedPath) assert.equal(await status(owner.readPage(retainedPath)), 200)
      if (reference === 'a pending save') {
        assert.equal(usage.pending?.raw, bytes)
        assert.equal(await status(owner.save(hash, undefined, 1, editor)), 200)
      }
    })

  test('releases snapshot-only bytes when deleting a previously unpublished project', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id, bytes } = await owner.createImageDraft()
    assert.equal(await status(owner.publish(id)), 200)
    assert.equal(await status(owner.save(undefined, id)), 200)
    await owner.retainPreviousPublication(id)
    const before = await owner.quota()
    assert.equal(before.usedBytes.raw, bytes)
    assert.equal(await status(owner.destroy(id)), 302)
    const after = await owner.quota()
    assert.equal(after.usedBytes.raw, 0)
  })

  test('checks the final cost of a cached swap with outgoing reference count {references}')
    .with([
      { references: 1, expected: 200 },
      { references: 2, expected: 422 },
    ])
    .run(async ({ assert }, { references, expected }) => {
      useFakeDisk()
      const owner = await library()
      const bytes = 10 * 1024 * 1024
      // A lapsed Pro account returns to exactly the Free cap after deleting one project.
      await seedAssetsSummingToBytes(owner.user, limit + bytes)
      const [cached, outgoing] = await owner.user.related('zineAssets').query().limit(2)
      const first = await owner.save(cached.sha256)
      const { data: previous } = (await first.json()) as { data: { id: number } }
      const second = await owner.save(outgoing.sha256)
      const {
        data: { id },
      } = (await second.json()) as { data: { id: number } }
      assert.equal(await status(owner.destroy(previous.id)), 302)
      if (references === 2) assert.equal(await status(owner.duplicate(id)), 302)
      assert.equal(await status(owner.save(cached.sha256, id)), expected)
      const final = await owner.quota()
      assert.equal(final.usedBytes.raw, limit)
      assert.equal(final.projects[id].reclaimable.raw, references === 1 ? bytes : 0)
    })

  test('rejects a stale {$self} after the draft releases its last image')
    .with(['duplicate', 'publish'] as const)
    .run(async ({ assert }, operation) => {
      useFakeDisk()
      const owner = await library()
      const { id, hash } = await owner.createImageDraft()
      const cover = new Blob([TINY_PNG_BYTES], { type: 'image/png' })
      assert.equal(await status(owner.save(hash, id, 1, undefined, cover)), 200)
      const disk = drive.use()
      const copy = disk.copy.bind(disk)
      const put = disk.put.bind(disk)
      const replace = async () => {
        assert.equal(await status(owner.save(undefined, id, 2)), 200)
      }
      if (operation === 'duplicate') {
        disk.copy = async (...args) => {
          await replace()
          return copy(...args)
        }
        assert.equal(await status(owner.duplicate(id)), 409)
      } else {
        disk.put = async (...args) => {
          await replace()
          return put(...args)
        }
        const form = new FormData()
        form.append('cover', cover, 'cover.png')
        assert.equal(await status(owner.publish(id, form, { version: 2 })), 409)
      }
      const after = await owner.quota()
      assert.equal(after.usedBytes.raw, 0)
      assert.equal(after.usedZines, 1)
    })

  test('concurrent identical uploads keep one readable image and one upload event', async ({
    assert,
  }) => {
    const fake = useFakeDisk()
    const analytics = useFakePostHog()
    const owner = await library()
    const disk = drive.use()
    const put = disk.put.bind(disk)
    let winner: Response | undefined
    let discarded = ''
    disk.put = async (...args) => {
      disk.put = put
      discarded = args[0]
      winner = await owner.upload()
      return put(...args)
    }
    const first = await owner.upload()
    assert.equal(first.status, 200)
    assert.equal(winner?.status, 200)
    const asset = (await first.json()) as { data: Data.ZineAsset }
    const other = (await winner!.json()) as { data: Data.ZineAsset }
    assert.equal(asset.data.id, other.data.id)
    fake.assertMissing(discarded)
    assert.lengthOf(
      analytics.events.filter((e) => e.event === 'zine_cloud_asset_uploaded'),
      1
    )
    const saved = await owner.save(asset.data.sha256)
    const { data } = (await saved.json()) as { data: { id: number } }
    const image = await owner.readImage(data.id, asset.data.sha256)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), TINY_PNG_BYTES)
    const quota = await owner.quota()
    assert.equal(quota.usedBytes.raw, TINY_PNG_BYTES.length)
  })

  test('starts the pruning grace period on release even for old uploads', async ({ assert }) => {
    const fake = useFakeDisk()
    const owner = await library()
    const { id, hash } = await owner.createImageDraft()
    const asset = await owner.user.related('zineAssets').query().where('sha256', hash).firstOrFail()
    await asset.merge({ createdAt: DateTime.now().minus({ hours: 48 }) }).save()
    assert.equal(await status(owner.destroy(id)), 302)
    for (const flags of [['--dry-run', '--json'], ['--json']]) {
      const prune = await ace.create(PruneZineAssets, flags)
      await prune.exec()
      prune.assertSucceeded()
      prune.assertLog(
        JSON.stringify({
          dryRun: flags.includes('--dry-run'),
          graceHours: 24,
          orphanCount: 0,
          deletedCount: 0,
          reclaimedBytes: 0,
          failedCount: 0,
        })
      )
    }
    fake.assertExists(asset.storageKey)
    assert.equal(await status(owner.save(hash)), 200)
  })

  test('rechecks remaining capacity after a competing upload finishes during storage I/O', async ({
    assert,
  }) => {
    useFakeDisk()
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
    useFakeDisk()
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
    useFakeDisk()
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
