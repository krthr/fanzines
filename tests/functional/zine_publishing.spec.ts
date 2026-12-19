import { test } from '@japa/runner'
import Role from '#models/role'
import { urlFor } from '@adonisjs/core/services/url_builder'
import { readAsGuest, publicationForm } from '#tests/helpers/publication'
import type { Data } from '../../.adonisjs/client/data.js'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { useFakeDisk } from '#tests/helpers/drive'
import { extractSessionCookies } from '#tests/helpers/posthog_support'
import { library, status } from '#tests/helpers/image_quota'
import { createSolidPngBytes, TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'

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
      {
        action: 'Unpublish without a publication revision',
        method: 'DELETE',
        fields: { confirmRemoval: 'true' },
      },
      {
        action: 'Unpublish from a client that only expects to disable the link',
        method: 'DELETE',
        fields: { expectedRevision: '1' },
      },
    ])
    .run(async ({ assert }, { method, fields }) => {
      const owner = await library()
      const saved = await owner.save()
      const {
        data: { id },
      } = (await saved.json()) as { data: { id: number } }
      if (method === 'DELETE' || fields.expectedRevision === undefined)
        assert.equal(await status(owner.publish(id)), 200)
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
      if (action === 'unpublish') form.set('confirmRemoval', 'true')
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

  test('only the creator can review storage and publication state before removal', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id } = await owner.createImageDraft()
    assert.equal(await status(owner.publish(id)), 200)
    const path = urlFor('zine_publications.show', { zine_id: id })
    const other = await library('other@example.com')
    assert.equal(await status(other.request(path, 'GET')), 404)
    assert.equal(
      await status(fetch(origin + path, { headers: { Accept: 'application/json' } })),
      401
    )
  })

  test('takedown and restoration keep the private snapshot and its image charge', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id, hash, bytes } = await owner.createImageDraft()
    const published = await owner.publish(id, publicationForm('Moderated'))
    const { data } = (await published.json()) as {
      data: Data.ZinePublication.Variants['forSharing']
    }
    assert.equal(await status(owner.save(undefined, id)), 200)
    const moderator = await library('moderator@example.com')
    await moderator.user.assignRole(await Role.ensureAdmin())
    const path = urlFor.post('zine_moderations.store', { id: data.id }).url
    const image = urlFor('published_zine_assets.show', { publicId: data.publicId, sha256: hash })
    for (const action of ['take_down', 'restore']) {
      const form = new FormData()
      form.set('action', action)
      assert.equal(await status(moderator.request(path, 'POST', form)), 302)
      const current = await owner.request(urlFor('zine_publications.show', { zine_id: id }), 'GET')
      const { data: review } = (await current.json()) as {
        data: Data.ZinePublication.Variants['forWithdrawal']
      }
      assert.equal(await status(owner.unpublish(id, review.revision)), 409)
      assert.equal(await status(fetch(origin + data.sharePath)), action === 'take_down' ? 410 : 404)
      assert.equal(await status(owner.readPage(data.sharePath)), 200)
      assert.equal(await status(moderator.readPage(image)), 200)
      const usage = await owner.quota()
      assert.equal(usage.usedBytes.raw, bytes)
    }
  })

  test('unpublishing removes access to the {$self} for everyone')
    .with(['reader', 'image', 'cover', 'card'] as const)
    .run(async ({ assert }, resource) => {
      useFakeDisk()
      const owner = await library()
      const { id, hash } = await owner.createImageDraft()
      const first = await owner.publish(id, publicationForm('Last edition'))
      const { data } = (await first.json()) as { data: Data.ZinePublication.Variants['forSharing'] }
      const reader = await readAsGuest(data.sharePath)
      const moderator = await library('moderator@example.com')
      await moderator.user.assignRole(await Role.ensureAdmin())
      assert.equal(await status(owner.unpublish(id, data.revision)), 200)

      const path = {
        reader: data.sharePath,
        image: reader.assetUrls[hash],
        cover: data.coverUrl!,
        card: data.ogImageUrl!,
      }[resource]
      const url = new URL(path, origin)
      assert.equal(await status(owner.readPage(url.pathname + url.search)), 404, path)
      assert.equal(await status(moderator.readPage(url.pathname + url.search)), 404, path)
      assert.equal(await status(fetch(url)), 404, path)
    })

  test('a removed snapshot cannot be moderated even from a previously opened list', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id } = await owner.createImageDraft()
    const first = await owner.publish(id, publicationForm('Original'))
    const { data } = (await first.json()) as { data: Data.ZinePublication.Variants['forSharing'] }
    const moderator = await library('moderator@example.com')
    await moderator.user.assignRole(await Role.ensureAdmin())
    const moderation = urlFor('admin_zine_publications.index')
    const before = await moderator.readPage(moderation)
    assert.include(await before.text(), data.publicId)
    assert.equal(await status(owner.unpublish(id, data.revision)), 200)
    const after = await moderator.readPage(moderation)
    assert.notInclude(await after.text(), data.publicId)
    const action = new FormData()
    action.set('action', 'take_down')
    const url = urlFor.post('zine_moderations.store', { id: data.id }).url
    assert.equal(await status(moderator.request(url, 'POST', action)), 403)
    assert.equal(
      await status(owner.publish(id, publicationForm('New'), { revision: data.revision + 1 })),
      200
    )
  })

  test('keeps the link disabled when republishing without a fresh {$self}')
    .with(['cover', 'ogImage'])
    .run(async ({ assert }, missing) => {
      useFakeDisk()
      const owner = await library()
      const { id } = await owner.createImageDraft()
      const first = await owner.publish(id, publicationForm('Original'))
      const { data } = (await first.json()) as { data: Data.ZinePublication.Variants['forSharing'] }
      assert.equal(await status(owner.unpublish(id, data.revision)), 200)
      const form = publicationForm('Republished')
      form.delete(missing)
      assert.equal(await status(owner.publish(id, form, { revision: data.revision + 1 })), 422)
      assert.equal(await status(owner.readPage(data.sharePath)), 404)
    })

  test('republishing after removal reuses the address and preferences with new pages and previews', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id } = await owner.createImageDraft()
    const form = publicationForm('Issue 1')
    form.set('authorName', 'Studio')
    form.set('description', 'A little book')
    form.set('allowDownloadFanzine', 'true')
    const published = await owner.publish(id, form)
    const { data: original } = (await published.json()) as {
      data: Data.ZinePublication.Variants['forSharing']
    }
    assert.equal(await status(owner.save(undefined, id)), 200)
    const removed = await owner.unpublish(id, original.revision)
    const { data: removedPublication } = (await removed.json()) as {
      data: Data.ZinePublication.Variants['forSharing']
    }
    assert.isFalse(removedPublication.hasSnapshot)
    assert.isNull(removedPublication.coverUrl)
    assert.isNull(removedPublication.ogImageUrl)
    const blue = createSolidPngBytes(0, 0, 255)
    const previews = publicationForm('', blue)
    previews.delete('title')
    assert.equal(
      await status(
        owner.publish(id, previews, { version: 2, revision: removedPublication.revision })
      ),
      200
    )
    const reader = await readAsGuest(original.sharePath)
    assert.equal(reader.title, 'Issue 1')
    assert.equal(reader.authorName, 'Studio')
    assert.equal(reader.description, 'A little book')
    assert.isTrue(reader.allowDownloadFanzine)
    assert.deepEqual(reader.document.assets, {})
    assert.notEqual(reader.coverUrl, original.coverUrl)
    assert.notEqual(reader.ogImageUrl, original.ogImageUrl)
    const cover = await fetch(new URL(reader.coverUrl!, origin))
    const card = await fetch(new URL(reader.ogImageUrl, origin))
    assert.deepEqual(Buffer.from(await cover.arrayBuffer()), blue)
    assert.deepEqual(Buffer.from(await card.arrayBuffer()), blue)
  })

  test('republishing lets the creator clear attribution and turn off downloads', async ({
    assert,
  }) => {
    useFakeDisk()
    const owner = await library()
    const { id } = await owner.createImageDraft()
    const form = publicationForm('Original')
    form.set('authorName', 'Studio')
    form.set('allowDownloadFanzine', 'true')
    const first = await owner.publish(id, form)
    const { data } = (await first.json()) as { data: Data.ZinePublication.Variants['forSharing'] }
    assert.equal(await status(owner.unpublish(id, data.revision)), 200)
    form.set('authorName', '')
    form.set('allowDownloadFanzine', 'false')
    assert.equal(await status(owner.publish(id, form, { revision: data.revision + 1 })), 200)
    const reader = await readAsGuest(data.sharePath)
    assert.isFalse(reader.allowDownloadFanzine)
    assert.isNotOk(reader.authorName)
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
