import string from '@adonisjs/core/helpers/string'
import { useFakePostHog } from '#tests/helpers/fake_posthog'
import ace from '@adonisjs/core/services/ace'
import PruneZineAssets from '#commands/prune_zine_assets'
import { test, timeTravel } from '@japa/runner'
import { urlFor } from '@adonisjs/core/services/url_builder'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import { uploadWithKey, useFakeDisk } from '#tests/helpers/drive'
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
import {
  TINY_PNG_BYTES,
  sizedPng,
  createSampleZineDocument,
  createJpegWithExifBytes,
} from '#tests/helpers/zine_fixtures'
import { library, status } from '#tests/helpers/image_quota'
import {
  setupImageDraft,
  setupLegacyImage,
  setupOwnedImage,
  useR2ImageSigning,
} from '#tests/helpers/r2_images'
import type { Data } from '../../.adonisjs/client/data.js'

const origin = `http://${process.env.HOST}:${process.env.PORT}`

test.group('Image quota recovery', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))

  group.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })

  test('three placements cost 2 MB per creation, including retries, until independent deletion', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const photo = sizedPng(2)
    const first = string.uuid()
    const second = string.uuid()
    const uploads = await Promise.all(
      [first, second, first].map((key, index) =>
        owner.uploadBytes(photo, `photo-${index}.png`, 'image/png', key)
      )
    )
    for (const upload of uploads) assert.equal(upload.status, 200)
    const { data: image } = (await uploads[0].json()) as { data: Data.ZineAsset }
    const pending = await owner.quota()
    assert.equal(pending.pending?.raw, 4 * 1024 * 1024)
    assert.equal(pending.usedBytes.raw, 4 * 1024 * 1024)

    const document = createSampleZineDocument({ assetSha256: image.sha256 })
    for (const page of document.pages.slice(1, 3)) {
      page.elements.push({ ...document.pages[0].elements[1], id: page.id, rotation: 30 })
    }
    const form = new FormData()
    form.set('handoffKey', first)
    form.set('uploadSession', first)
    form.set('document', JSON.stringify(document))
    const saved = await owner.request(urlFor.post('zines.store').url, 'POST', form)
    assert.equal(saved.status, 200)
    const { data: a } = (await saved.json()) as { data: { id: number } }
    const partial = await owner.quota()
    assert.equal(partial.pending?.raw, photo.length)
    assert.equal(partial.projects[a.id].reclaimable.raw, photo.length)
    const sibling = await owner.save(image.sha256, undefined, 1, second, undefined, second)
    const { data: b } = (await sibling.json()) as { data: { id: number } }
    assert.equal(await status(owner.save(image.sha256, a.id)), 200)
    const complete = await owner.quota()
    assert.isNull(complete.pending)
    assert.equal(complete.usedBytes.raw, 4 * 1024 * 1024)
    assert.equal(await status(owner.destroy(a.id)), 302)
    const afterDeletion = await owner.quota()
    assert.equal(afterDeletion.usedBytes.raw, photo.length)
    const response = await owner.readImage(b.id, image.sha256)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), photo)
  })

  test('rejects uploads with {invalid} before reserving space')
    .with([
      { invalid: 'no editor', editor: undefined, destination: undefined },
      { invalid: 'a malformed editor', editor: 'invalid', destination: undefined },
      { invalid: 'a malformed destination', editor: string.uuid(), destination: '1.2' },
    ])
    .run(async ({ assert }, { editor, destination }) => {
      useFakeDisk()
      const owner = await library()
      const form = new FormData()
      if (editor) form.set('uploadSession', editor)
      if (destination) form.set('zineId', destination)
      form.set('file', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'photo.png')
      const response = await owner.request(urlFor.post('zine_assets.store').url, 'POST', form)
      assert.equal(response.status, 422)
      const usage = await owner.quota()
      assert.equal(usage.usedBytes.raw, 0)
    })

  test('an image on first save needs a creation attempt', async ({ assert }) => {
    useFakeDisk()
    const owner = await library()
    const { hash } = await owner.createImageDraft()
    const form = new FormData()
    form.set('document', JSON.stringify(createSampleZineDocument({ assetSha256: hash })))
    const response = await owner.request(urlFor.post('zines.store').url, 'POST', form)
    assert.equal(response.status, 422)
    const usage = await owner.quota()
    assert.equal(usage.usedZines, 1)
  })

  test('unused foreign metadata cannot be silently dropped on save', async ({ assert }) => {
    useFakeDisk()
    const owner = await library()
    const { hash } = await owner.createImageDraft()
    const other = await library('other@example.com')
    const doc = createSampleZineDocument({ assetSha256: hash })
    doc.pages[0].elements.pop()
    const form = new FormData()
    form.set('document', JSON.stringify(doc))
    form.set('uploadSession', string.uuid())
    const response = await other.request(urlFor.post('zines.store').url, 'POST', form)
    assert.equal(response.status, 422)
    const usage = await other.quota()
    assert.equal(usage.usedZines, 0)
  })

  test('a creation rejects {mismatch} without consuming an unrelated upload')
    .with([
      { mismatch: 'another attempt', editor: false, creation: false },
      { mismatch: 'a mismatched creation key', editor: true, creation: false },
      { mismatch: 'a mismatched upload session', editor: false, creation: true },
    ])
    .run(async ({ assert }, { editor, creation }) => {
      useFakeDisk()
      const owner = await library()
      const key = string.uuid()
      const other = string.uuid()
      const uploaded = await owner.upload('png', key)
      const { data: image } = (await uploaded.json()) as { data: Data.ZineAsset }
      assert.equal(
        await status(
          owner.save(
            image.sha256,
            undefined,
            1,
            editor ? key : other,
            undefined,
            creation ? key : other
          )
        ),
        422
      )
      const before = await owner.quota()
      assert.equal(before.usedZines, 0)
      assert.equal(before.pending?.raw, image.bytes.raw)
      assert.equal(await status(owner.save(image.sha256, undefined, 1, key)), 200)
      assert.equal(await status(owner.save(image.sha256, undefined, 1, other)), 422)
    })

  test('a duplicate cannot lose the only file of a newly saved fanzine', async ({ assert }) => {
    useFakeDisk()
    const owner = await library()
    const { id, hash, bytes } = await owner.createImageDraft()
    assert.equal(await status(owner.duplicate(id)), 302)
    const both = await owner.quota()
    assert.equal(both.usedBytes.raw, bytes * 2)
    assert.equal(await status(owner.destroy(id)), 302)
    const after = await owner.quota()
    const copy = Number(Object.keys(after.projects)[0])
    timeTravel('25h')
    const prune = await ace.create(PruneZineAssets, ['--json'])
    await prune.exec()
    prune.assertSucceeded()
    prune.assertLog(
      JSON.stringify({
        dryRun: false,
        graceHours: 24,
        orphanCount: 1,
        deletedCount: 1,
        reclaimedBytes: bytes,
        failedCount: 0,
      })
    )
    const response = await owner.readImage(copy, hash)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), TINY_PNG_BYTES)
  })

  test('re-uploading a placed legacy image keeps its charge and reader original unchanged', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const { owner, id, hash, bytes } = await setupImageDraft(disk)
    const published = await owner.publish(id)
    const {
      data: { publicId },
    } = (await published.json()) as { data: Data.ZinePublication.Variants['forSharing'] }
    assert.equal(await status(owner.upload('png', undefined, id)), 200)
    assert.equal(await status(owner.save(hash, id)), 200)
    const usage = await owner.quota()
    assert.equal(usage.usedBytes.raw, bytes)
    assert.equal(usage.projects[id].reclaimable.raw, bytes)
    const image = await fetch(
      origin + urlFor('published_zine_assets.show', { publicId, sha256: hash })
    )
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), TINY_PNG_BYTES)
  })

  test('an expired creation releases pending bytes and permits a fresh upload', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const editor = string.uuid()
    assert.equal(await status(owner.upload('png', editor)), 200)
    timeTravel('25h')
    const prune = await ace.create(PruneZineAssets, ['--json'])
    await prune.exec()
    prune.assertSucceeded()
    const after = await owner.quota()
    assert.equal(after.usedBytes.raw, 0)
    assert.isNull(after.pending)
    assert.equal(await status(owner.upload('png', editor)), 200)
    const retry = await owner.quota()
    assert.equal(retry.pending?.raw, TINY_PNG_BYTES.length)
  })

  test('a committed creation key cannot reserve a new image', async ({ assert }) => {
    useFakeDisk()
    const owner = await library()
    const key = string.uuid()
    assert.equal(await status(owner.save(undefined, undefined, 1, key)), 200)
    assert.equal(await status(owner.upload('png', key)), 422)
    const usage = await owner.quota()
    assert.equal(usage.usedBytes.raw, 0)
  })

  test('a failed source read cannot create an empty duplicate', async ({ assert }) => {
    using disk = drive.fake('fs')
    const owner = await library()
    const original = await setupOwnedImage(owner)
    await disk.delete(original.storageKey)
    assert.equal(await status(owner.duplicate(original.id)), 422)
    const usage = await owner.quota()
    assert.equal(usage.usedZines, 1)
    assert.equal(usage.usedBytes.raw, original.bytes)
  })

  test('an interrupted duplicate removes its copied cover and preserves the source', async ({
    assert,
  }) => {
    const fake = useFakeDisk()
    const owner = await library()
    const { id, hash, bytes } = await owner.createImageDraft()
    const cover = new Blob([TINY_PNG_BYTES], { type: 'image/png' })
    assert.equal(await status(owner.save(hash, id, 1, undefined, cover)), 200)
    const disk = drive.use()
    const copy = disk.copy.bind(disk)
    let copiedCover = ''
    disk.copy = async (from, to, ...options) => {
      if (copiedCover) throw new Error('Simulated storage interruption')
      copiedCover = to
      return copy(from, to, ...options)
    }
    assert.equal(await status(owner.duplicate(id)), 500)
    assert.isNotEmpty(copiedCover)
    fake.assertMissing(copiedCover)
    const usage = await owner.quota()
    assert.equal(usage.usedZines, 1)
    assert.equal(usage.usedBytes.raw, bytes)
    assert.equal(await status(owner.readImage(id, hash)), 200)
  })

  test('a foreign upload destination cannot be used even with a valid editor session', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id } = await owner.createImageDraft()
    const other = await library('different@example.com')
    assert.equal(await status(other.upload('png', string.uuid(), id)), 404)
    const quota = await other.quota()
    assert.equal(quota.usedBytes.raw, 0)
  })

  test('metadata changes and renaming do not reserve a second copy', async ({ assert }) => {
    useFakeDisk()
    const owner = await library()
    const original = createJpegWithExifBytes()
    const changed = original.slice()
    changed[15] ^= 1
    const first = await owner.uploadBytes(original, 'a.jpg', 'image/jpeg')
    const { data: image } = (await first.json()) as { data: Data.ZineAsset }
    const retry = await owner.uploadBytes(changed, 'b.jpg', 'image/jpeg')
    const { data: same } = (await retry.json()) as { data: Data.ZineAsset }
    assert.equal(image.sha256, same.sha256)
    assert.isBelow(image.bytes.raw, original.length)
    const usage = await owner.quota()
    assert.equal(usage.pending?.raw, image.bytes.raw)
  })

  test('a missing pending file cannot replace the last confirmed canvas', async ({ assert }) => {
    using disk = drive.fake('fs')
    const owner = await library()
    const { id, hash } = await owner.createImageDraft()
    const { key, response: uploaded } = await uploadWithKey(() =>
      owner.upload('jpeg', undefined, id)
    )
    const { data: image } = (await uploaded.json()) as { data: Data.ZineAsset }
    await disk.delete(key)
    assert.equal(await status(owner.save(image.sha256, id)), 422)
    assert.equal(await status(owner.readImage(id, hash)), 200)
    assert.equal(await status(owner.upload('jpeg', undefined, id)), 200)
    assert.equal(await status(owner.save(image.sha256, id)), 200)
    assert.equal(await status(owner.readImage(id, image.sha256)), 200)
  })

  test('a conflict copy at capacity cannot spend another editor’s pending space', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const saved = await owner.save()
    const { data: draft } = (await saved.json()) as { data: { id: number } }
    const original = string.uuid()
    const second = string.uuid()
    const uploaded = await owner.upload('png', original, draft.id)
    const { data: image } = (await uploaded.json()) as { data: Data.ZineAsset }
    assert.equal(await status(owner.upload('png', second, draft.id)), 200)
    await seedAssetsSummingToBytes(owner.user, limit - image.bytes.raw)

    const copy = string.uuid()
    const form = new FormData()
    form.set('uploadSession', copy)
    form.set('source[id]', String(draft.id))
    form.set('source[editor]', original)
    form.set('file', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'photo.png')
    const transfer = () => owner.request(urlFor.post('zine_assets.store').url, 'POST', form)
    assert.equal(await status(transfer()), 422)

    // Once the other tab drops the photo, only the copying editor still reserves it.
    assert.equal(await status(owner.save(undefined, draft.id, 1, second)), 200)
    const beforeRetry = await owner.quota()
    assert.equal(beforeRetry.usedBytes.raw, limit)
    assert.equal(await status(transfer()), 200)
    assert.equal(await status(owner.save(image.sha256, undefined, 1, copy)), 200)
    const afterRetry = await owner.quota()
    assert.equal(afterRetry.usedBytes.raw, limit)
    assert.equal(afterRetry.usedZines, 2)
  })

  test('a reservation that will survive deletion is excluded from reclaimable storage', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id, bytes } = await owner.createImageDraft()
    assert.equal(await status(owner.upload('png', string.uuid(), id)), 200)
    const usage = await owner.quota()
    assert.equal(usage.projects[id].reclaimable.raw, 0)
    assert.equal(usage.usedBytes.raw, bytes)
    await owner.destroy(id)
    const after = await owner.quota()
    assert.equal(after.pending?.raw, bytes)
  })

  test('retrying a legacy reservation after another tab removes the photo does not need extra space', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const { owner, id, hash, bytes } = await setupImageDraft(disk)
    await seedAssetsSummingToBytes(owner.user, limit - bytes)
    const key = string.uuid()
    assert.equal(await status(owner.upload('png', key, id)), 200)
    assert.equal(await status(owner.save(undefined, id)), 200)
    assert.equal(await status(owner.upload('png', key, id)), 200)
    assert.equal(await status(owner.save(hash, id, 2, key)), 200)
    const usage = await owner.quota()
    assert.equal(usage.usedBytes.raw, limit)
    assert.equal(usage.projects[id].reclaimable.raw, bytes)
  })

  test('an expired legacy reservation releases its charge even when another fanzine owns a copy', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const { owner, id, bytes } = await setupImageDraft(disk)
    const copy = await owner.createImageDraft()
    await owner.upload('png', string.uuid(), id)
    await owner.destroy(id)
    const pending = await owner.quota()
    assert.equal(pending.pending?.raw, bytes)
    timeTravel('25h')
    const prune = await ace.create(PruneZineAssets, ['--json'])
    await prune.exec()
    prune.assertSucceeded()
    const final = await owner.quota()
    assert.equal(final.usedBytes.raw, bytes)
    assert.isNull(final.pending)
    assert.equal(await status(owner.readImage(copy.id, copy.hash)), 200)
  })

  test('a lost legacy reader image cannot overwrite an intact private edit', async ({ assert }) => {
    using disk = drive.fake('fs')
    const { owner, id, hash, storageKey } = await setupImageDraft(disk)
    assert.equal(await status(owner.publish(id)), 200)
    const uploaded = await owner.upload('jpeg', undefined, id)
    const { data: image } = (await uploaded.json()) as { data: Data.ZineAsset }
    assert.equal(await status(owner.save(image.sha256, id)), 200)
    await disk.delete(storageKey)
    assert.equal(await status(owner.save(hash, id, 2)), 422)
    assert.equal(await status(owner.readImage(id, image.sha256)), 200)
  })

  test('duplicating an image at capacity leaves only the readable original', async ({ assert }) => {
    useFakeDisk()
    const owner = await library()
    const { id, hash, bytes } = await owner.createImageDraft()
    await seedAssetsSummingToBytes(owner.user, limit - bytes)
    assert.equal(await status(owner.duplicate(id)), 422)
    const usage = await owner.quota()
    assert.equal(usage.usedZines, 1)
    assert.equal(usage.usedBytes.raw, limit)
    assert.equal(await status(owner.readImage(id, hash)), 200)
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

  test('republishing restarts the grace period for the image removed from the reader', async ({
    assert,
  }) => {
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
    assert.equal(
      await status(owner.publish(id, undefined, { version: 2, revision: data.revision })),
      200
    )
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
      const { owner, id } = await setupImageDraft(disk)
      const first = await setupOwnedImage(owner)
      const last = await setupOwnedImage(owner)
      assert.equal(await status(owner.destroy(first.id)), 302)
      timeTravel('1h')
      assert.equal(await status(owner.destroy(id)), 302)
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
    assert.equal(await status(owner.upload('png', editor, id)), 200)
    assert.equal(await status(owner.save(undefined, id)), 200)
    timeTravel(new Date(Date.now() + 60_000))
    const prune = await ace.create(PruneZineAssets, ['--grace-hours=0', '--json'])
    await prune.exec()
    prune.assertSucceeded()
    assert.equal(await status(owner.save(hash, id, 2, editor)), 200)
    const image = await owner.readImage(id, hash)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), TINY_PNG_BYTES)
  })

  test('a dry run excludes live reservations even with zero file grace', async ({ assert }) => {
    useFakeDisk()
    const owner = await library()
    const { id } = await owner.createImageDraft()
    assert.equal(await status(owner.upload('png', string.uuid(), id)), 200)
    assert.equal(await status(owner.destroy(id)), 302)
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
    const { hash, bytes, id } = await setupLegacyImage(owner)
    const other = await library('other@example.com')
    await other.createImageDraft()
    await setupLegacyImage(owner)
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
    assert.equal(await status(owner.save(hash)), 422)
    assert.equal(await status(owner.upload()), 200)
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
    const uploaded = await owner.upload('jpeg', undefined, id)
    const pending = (await uploaded.json()) as { data: Data.ZineAsset }
    await seedAssetsSummingToBytes(owner.user, limit - pending.data.bytes.raw)
    assert.equal(await status(owner.save(pending.data.sha256, id, 1)), 409)
    const failed = await owner.save(hash, id, 2)
    assert.equal(failed.status, 422)
    const error = (await failed.json()) as { quota: string }
    assert.equal(error.quota, 'images')
    assert.equal(await status(owner.upload()), 422)
    assert.equal(await status(owner.upload('jpeg', undefined, id)), 200)
    const usage = await owner.quota()
    assert.equal(usage.usedBytes.raw, limit)
    assert.deepEqual(usage.pending, usage.usedBytes)
    assert.equal(await status(owner.save(pending.data.sha256, id, 2)), 200)
  })

  test('a failed save retains its own reservation across other editor saves and deletion', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id, hash, bytes } = await owner.createImageDraft()
    const editor = string.uuid()
    await seedAssetsSummingToBytes(owner.user, limit - 2 * bytes)
    assert.equal(await status(owner.upload('png', editor)), 200)
    assert.equal(await status(owner.save(hash, id, 2, editor)), 409)
    assert.equal(await status(owner.save(hash, id, 1, string.uuid())), 200)
    const before = await owner.quota()
    assert.equal(before.projects[id].reclaimable.raw, bytes)
    assert.equal(await status(owner.upload('jpeg')), 422)
    assert.equal(await status(owner.destroy(id)), 302)
    const afterDeletion = await owner.quota()
    assert.equal(afterDeletion.usedBytes.raw, limit - bytes)
    const retry = await owner.save(hash, undefined, 1, editor)
    assert.equal(retry.status, 200)
    const { data } = (await retry.json()) as { data: { id: number } }
    const after = await owner.quota()
    assert.equal(after.projects[data.id].reclaimable.raw, bytes)
  })

  test('releases snapshot-only bytes when deleting an unpublished project', async ({ assert }) => {
    useFakeDisk()
    const owner = await library()
    const { id, bytes } = await owner.createImageDraft()
    assert.equal(await status(owner.publish(id)), 200)
    assert.equal(await status(owner.save(undefined, id)), 200)
    assert.equal(await status(owner.unpublish(id)), 200)
    const before = await owner.quota()
    assert.equal(before.usedBytes.raw, bytes)
    assert.equal(await status(owner.destroy(id)), 302)
    const after = await owner.quota()
    assert.equal(after.usedBytes.raw, 0)
  })

  test('a cached swap over capacity is allowed only if the outgoing file is released ({published})')
    .with([
      { published: false, expected: 200 },
      { published: true, expected: 422 },
    ])
    .run(async ({ assert }, { published, expected }) => {
      useFakeDisk()
      const owner = await library()
      const jpeg = await owner.upload('jpeg')
      const { data: cached } = (await jpeg.json()) as { data: Data.ZineAsset }
      const saved = await owner.save(cached.sha256)
      const {
        data: { id },
      } = (await saved.json()) as { data: { id: number } }
      const png = await owner.upload('png', undefined, id)
      const { data: outgoing } = (await png.json()) as { data: Data.ZineAsset }
      assert.equal(await status(owner.save(outgoing.sha256, id)), 200)
      if (published) assert.equal(await status(owner.publish(id, undefined, { version: 2 })), 200)
      await seedAssetsSummingToBytes(owner.user, limit)
      assert.equal(await status(owner.save(cached.sha256, id, 2)), expected)
      const final = await owner.quota()
      const retained = published ? outgoing : cached
      assert.equal(final.usedBytes.raw, limit + retained.bytes.raw)
      assert.equal(await status(owner.readImage(id, retained.sha256)), 200)
    })

  test('simultaneous restores in different fanzines can spend the remaining allowance only once', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const a = await owner.createImageDraft()
    const b = await owner.createImageDraft()
    for (const draft of [a, b]) assert.equal(await status(owner.save(undefined, draft.id)), 200)
    await seedAssetsSummingToBytes(owner.user, limit - a.bytes)
    const restored = await Promise.all(
      [a, b].map(({ hash, id }) => status(owner.save(hash, id, 2)))
    )
    assert.deepEqual(restored.sort(), [200, 422])
    const usage = await owner.quota()
    assert.equal(usage.usedBytes.raw, limit)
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
          disk.copy = copy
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
    const { owner, id, hash, storageKey } = await setupImageDraft(fake)
    timeTravel('48h')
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
    fake.assertExists(storageKey)
    assert.equal(await status(owner.save(hash)), 422)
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
    timeTravel('48h')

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
