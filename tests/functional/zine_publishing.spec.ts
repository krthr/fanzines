import { test } from '@japa/runner'
import { urlFor } from '@adonisjs/core/services/url_builder'
import { readAsGuest, publicationForm } from '#tests/helpers/publication'
import type { Data } from '../../.adonisjs/client/data.js'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { useFakeDisk } from '#tests/helpers/drive'
import { extractSessionCookies } from '#tests/helpers/posthog_support'
import { library, status } from '#tests/helpers/image_quota'
import { createSolidPngBytes, sizedPng, TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'

const origin = `http://${process.env.HOST}:${process.env.PORT}`

test.group('Zine publishing', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))

  test('requires the review information for {action}')
    .with([
      {
        action: 'Publish without a saved version',
        method: 'POST',
        fields: { expectedRevision: '0' },
      },
      {
        action: 'Update without a publication revision',
        method: 'POST',
        fields: { expectedVersion: '1' },
      },
      { action: 'Unpublish without a publication revision', method: 'DELETE', fields: {} },
    ])
    .run(async ({ assert }, { method, fields }) => {
      const owner = await library()
      const saved = await owner.save()
      const {
        data: { id },
      } = (await saved.json()) as { data: { id: number } }
      if (fields.expectedRevision === undefined) assert.equal(await status(owner.publish(id)), 200)
      const form = new FormData()
      for (const [key, value] of Object.entries(fields)) form.set(key, value)
      const path =
        method === 'POST'
          ? urlFor.post('zine_publications.store', { zine_id: id }).url
          : urlFor.delete('zine_publications.destroy', { zine_id: id }).url
      assert.equal(await status(owner.request(path, method, form)), 422)
    })

  test('denies a {viewer} trying to {action} with the correct review information')
    .with([
      { viewer: 'guest', action: 'update', expected: 401 },
      { viewer: 'guest', action: 'unpublish', expected: 401 },
      { viewer: 'different creator', action: 'update', expected: 404 },
      { viewer: 'different creator', action: 'unpublish', expected: 404 },
    ])
    .run(async ({ assert }, { viewer, action, expected }) => {
      const owner = await library()
      const saved = await owner.save()
      const {
        data: { id },
      } = (await saved.json()) as { data: { id: number } }
      const published = await owner.publish(id)
      const { data } = (await published.json()) as {
        data: Data.ZinePublication.Variants['forSharing']
      }
      const form = new FormData()
      form.set('expectedVersion', String(data.publishedVersion))
      form.set('expectedRevision', String(data.revision))
      form.set('title', 'Unauthorized')
      const { url, method } =
        action === 'update'
          ? urlFor.post('zine_publications.store', { zine_id: id })
          : urlFor.delete('zine_publications.destroy', { zine_id: id })
      if (viewer === 'guest') {
        const { cookieHeader, xsrfToken } = extractSessionCookies(
          await fetch(origin + data.sharePath)
        )
        const result = await fetch(origin + url, {
          method,
          body: form,
          redirect: 'manual',
          headers: {
            'Accept': 'application/json',
            'Cookie': cookieHeader,
            'X-XSRF-TOKEN': xsrfToken,
          },
        })
        assert.equal(result.status, expected)
      } else {
        const other = await library('other@example.com')
        assert.equal(await status(other.request(url, method, form)), expected)
      }
      const reader = await readAsGuest(data.sharePath)
      assert.equal(reader.title, data.title)
    })

  test('rejects Publish when another tab saved before the reviewed version arrived', async ({
    assert,
  }) => {
    const owner = await library()
    const saved = await owner.save()
    const { data: draft } = (await saved.json()) as { data: { id: number; version: number } }
    assert.equal(await status(owner.save(undefined, draft.id, draft.version)), 200)
    assert.equal(await status(owner.publish(draft.id, undefined, { version: draft.version })), 409)
  })

  test('a stale withdrawal cannot disable a link after only the sharing details changed', async ({
    assert,
  }) => {
    const owner = await library()
    const saved = await owner.save()
    const {
      data: { id },
    } = (await saved.json()) as { data: { id: number } }
    const first = await owner.publish(id)
    const { data: reviewed } = (await first.json()) as {
      data: Data.ZinePublication.Variants['forSharing']
    }
    const form = new FormData()
    form.set('title', 'Revised sharing details')
    assert.equal(
      await status(
        owner.publish(id, form, { version: reviewed.publishedVersion, revision: reviewed.revision })
      ),
      200
    )

    assert.equal(await status(owner.unpublish(id, reviewed.revision)), 409)
    const reader = await readAsGuest(reviewed.sharePath)
    assert.equal(reader.title, 'Revised sharing details')
  })

  test('keeps the winning previews when concurrent requests race on {scenario}')
    .with([
      { scenario: 'an existing publication', prePublish: true },
      { scenario: 'a first publication', prePublish: false },
    ])
    .run(async ({ assert }, { prePublish }) => {
      using fake = drive.fake('fs')
      const owner = await library()
      const saved = await owner.save()
      const {
        data: { id },
      } = (await saved.json()) as { data: { id: number } }
      const disk = drive.use()
      const put = disk.put.bind(disk)
      const superseded: string[] = []
      const rejected: string[] = []
      const winner = createSolidPngBytes(0, 0, 255)
      let revision = 0

      if (prePublish) {
        disk.put = async (key, ...rest) => {
          superseded.push(key)
          return put(key, ...rest)
        }
        const initial = await owner.publish(id, publicationForm('Original'))
        assert.equal(initial.status, 200)
        const { data } = (await initial.json()) as {
          data: Data.ZinePublication.Variants['forSharing']
        }
        revision = data.revision
      }

      let competing: Response | undefined
      disk.put = async (key, ...rest) => {
        rejected.push(key)
        disk.put = put
        competing = await owner.publish(id, publicationForm('Winner', winner), { revision })
        return put(key, ...rest)
      }
      const stale = publicationForm('Late update')
      stale.delete('cover')
      const response = await owner.publish(id, stale, { revision })
      assert.equal(competing?.status, 200)
      assert.equal(response.status, 409)

      const { data } = (await competing!.json()) as {
        data: Data.ZinePublication.Variants['forSharing']
      }
      const publication = await readAsGuest(data.sharePath)
      assert.equal(publication.title, 'Winner')
      for (const path of [publication.coverUrl!, publication.ogImageUrl]) {
        const image = await fetch(new URL(path, origin))
        assert.deepEqual(Buffer.from(await image.arrayBuffer()), winner)
      }
      for (const key of [...superseded, ...rejected]) fake.assertMissing(key)
    })

  test('refreshes only the social card when a reviewed update omits the cover', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const saved = await owner.save()
    const {
      data: { id },
    } = (await saved.json()) as { data: { id: number } }
    const first = await owner.publish(id, publicationForm('Original'))
    const { data: initial } = (await first.json()) as {
      data: Data.ZinePublication.Variants['forSharing']
    }
    const card = publicationForm('Updated')
    card.delete('cover')
    const result = await owner.publish(id, card, { revision: initial.revision })
    assert.equal(result.status, 200)
    const { data } = (await result.json()) as { data: Data.ZinePublication.Variants['forSharing'] }
    assert.equal(data.coverUrl, initial.coverUrl)
    assert.notEqual(data.ogImageUrl, initial.ogImageUrl)
    assert.equal(await status(fetch(origin + data.coverUrl)), 200)
  })

  test('keeps the 2 MB reader version and 5 MB charge until the 3 MB replacement can publish', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const owner = await library()
    const original = sizedPng(2)
    const replacement = sizedPng(3)
    const first = await owner.uploadBytes(original)
    const { data: photo } = (await first.json()) as { data: Data.ZineAsset }
    const saved = await owner.save(photo.sha256)
    const {
      data: { id },
    } = (await saved.json()) as { data: { id: number } }
    const published = await owner.publish(id)
    const {
      data: { sharePath },
    } = (await published.json()) as { data: Data.ZinePublication.Variants['forSharing'] }
    const publishedUsage = await owner.quota()
    assert.equal(publishedUsage.usedBytes.raw, original.length)

    const store = drive.use()
    const put = store.put.bind(store)
    let key = ''
    store.put = async (path, ...args) => {
      key = path
      return put(path, ...args)
    }
    const next = await owner.uploadBytes(replacement, 'dot.png', 'image/png', undefined, id)
    store.put = put
    const { data: newer } = (await next.json()) as { data: Data.ZineAsset }
    assert.equal(await status(owner.save(newer.sha256, id)), 200)
    const privateUsage = await owner.quota()
    assert.equal(privateUsage.usedBytes.raw, 5 * 1024 * 1024)

    const update = () => owner.publish(id, undefined, { version: 2, revision: 1 })
    await disk.delete(key)
    assert.equal(await status(update()), 422)
    const unchanged = await readAsGuest(sharePath)
    const reader = await fetch(new URL(unchanged.assetUrls[photo.sha256], origin))
    assert.deepEqual(Buffer.from(await reader.arrayBuffer()), original)
    const rejectedUsage = await owner.quota()
    assert.equal(rejectedUsage.usedBytes.raw, 5 * 1024 * 1024)

    await disk.put(key, replacement)
    assert.equal(await status(update()), 200)
    const updatedUsage = await owner.quota()
    assert.equal(updatedUsage.usedBytes.raw, replacement.length)
    const current = await readAsGuest(sharePath)
    const image = await fetch(new URL(current.assetUrls[newer.sha256], origin))
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), replacement)
  })

  test('keeps the previous reader pages, image and previews if a private save wins during upload', async ({
    assert,
  }) => {
    using fake = drive.fake('fs')
    const owner = await library()
    const { id, hash } = await owner.createImageDraft()
    const first = await owner.publish(id, publicationForm('Original'))
    const { data: reviewed } = (await first.json()) as {
      data: Data.ZinePublication.Variants['forSharing']
    }
    const disk = drive.use()
    const put = disk.put.bind(disk)
    const uploadedKeys: string[] = []
    disk.put = async (key, ...rest) => {
      uploadedKeys.push(key)
      const result = await put(key, ...rest)
      if (uploadedKeys.length === 2) {
        disk.put = put
        assert.equal(await status(owner.save(undefined, id, 1)), 200)
      }
      return result
    }

    const form = publicationForm('Rejected', createSolidPngBytes(0, 0, 255))
    assert.equal(await status(owner.publish(id, form, { revision: reviewed.revision })), 409)
    assert.lengthOf(uploadedKeys, 2)
    for (const key of uploadedKeys) fake.assertMissing(key)

    const publication = await readAsGuest(reviewed.sharePath)
    assert.equal(publication.title, 'Original')
    assert.equal(publication.document.pages[0].elements[1].type, 'image')
    assert.equal(publication.coverUrl, reviewed.coverUrl)
    assert.equal(publication.ogImageUrl, reviewed.ogImageUrl)
    for (const path of [
      publication.assetUrls[hash],
      publication.coverUrl!,
      publication.ogImageUrl,
    ]) {
      const image = await fetch(new URL(path, origin))
      assert.deepEqual(Buffer.from(await image.arrayBuffer()), TINY_PNG_BYTES)
    }
  })
})
