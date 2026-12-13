import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { urlFor } from '@adonisjs/core/services/url_builder'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { extractInertiaPageFromHtml } from '#tests/helpers/entitlement_fixtures'
import type { Data } from '../../.adonisjs/client/data.js'
import { setupPublishedZine, TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'
import { library, useR2ImageSigning } from '#tests/helpers/image_quota'

const origin = `http://${process.env.HOST}:${process.env.PORT}`

test.group('Zine images', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => limiter.clear(['memory']))

  test('preloads the first cover image in the initial {$self} HTML')
    .with(['editor', 'reader'] as const)
    .run(async ({ assert }, surface) => {
      using disk = drive.fake('fs')
      assert.exists(disk)
      const owner = await library()
      const { id, hash: sha256 } = await owner.createImageDraft()
      let image: string
      let response: Response
      if (surface === 'editor') {
        image = urlFor('zine_draft_assets.show', { zine_id: id, sha256 })
        response = await owner.readEditor(id)
      } else {
        const published = await owner.publish(id)
        const {
          data: { publicId },
        } = (await published.json()) as { data: { publicId: string } }
        image = urlFor('published_zine_assets.show', { publicId, sha256 })
        response = await fetch(origin + urlFor('published_zines.show', { publicId }))
      }

      assert.equal(response.status, 200)
      const html = await response.text()
      const [head] = html.split('</head>')
      const preloads = head.match(/<link\b[^>]*rel="preload"[^>]*>/g) ?? []
      assert.isTrue(
        preloads.some((link) => link.includes('as="image"') && link.includes(`href="${image}"`))
      )
    })

  test('signs only the current owner’s referenced draft images and keeps the editor URLs stable', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const owner = await library()
    const { id, hash } = await owner.createImageDraft()
    await owner.upload('jpeg')
    const other = await library('other@example.com')
    await other.createImageDraft()
    const image = await owner.user.related('zineAssets').query().where('sha256', hash).firstOrFail()
    disk.assertExists(image.storageKey)
    useR2ImageSigning()

    const response = await owner.readEditor(id)
    assert.include(response.headers.get('cache-control') ?? '', 'no-store')
    const html = await response.text()
    const {
      props: { zine },
    } = extractInertiaPageFromHtml<{ zine: Data.Zine.Variants['forEditor'] }>(html)
    const path = urlFor('zine_draft_assets.show', { zine_id: id, sha256: hash })
    assert.deepEqual(zine.assetUrls, { [hash]: path })
    assert.deepEqual(Object.keys(zine.signedAssetUrls), [hash])
    const signed = new URL(zine.signedAssetUrls[hash])
    assert.equal(signed.origin, 'https://r2.example.invalid')
    assert.equal(signed.pathname, '/test-images/' + image.storageKey)
    assert.equal(signed.searchParams.get('X-Amz-Expires'), '900')
    assert.isTrue(signed.searchParams.has('X-Amz-Signature'))
    assert.notInclude(JSON.stringify(zine.document), 'X-Amz-')
    const refresh = await owner.readImage(id, hash)
    assert.equal(refresh.status, 302)
    assert.include(refresh.headers.get('cache-control') ?? '', 'no-store')
    assert.equal(new URL(refresh.headers.get('location')!).pathname, signed.pathname)
    const denied = await other.readImage(id, hash)
    assert.equal(denied.status, 404)
    assert.isNull(denied.headers.get('location'))
    const forbidden = await other.readEditor(id)
    assert.equal(forbidden.status, 404)
  })

  test('keeps the same cover fallback until the image changes and signs the library preview', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const owner = await library()
    const cover = new Blob([TINY_PNG_BYTES], { type: 'image/png' })
    const created = await owner.save(undefined, undefined, 1, undefined, cover)
    const { data: draft } = (await created.json()) as { data: Data.Zine.Variants['forSaveResult'] }
    const saved = await owner.save(undefined, draft.id)
    const { data: updated } = (await saved.json()) as { data: Data.Zine.Variants['forSaveResult'] }
    assert.equal(updated.coverUrl, draft.coverUrl)
    const replaced = await owner.save(undefined, draft.id, 2, undefined, cover)
    const { data: latest } = (await replaced.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }
    assert.notEqual(latest.coverUrl, draft.coverUrl)
    const record = await owner.user.related('zines').query().where('id', draft.id).firstOrFail()
    disk.assertExists(record.coverKey!)
    useR2ImageSigning()
    const response = await owner.readLibrary()
    assert.include(response.headers.get('cache-control') ?? '', 'no-store')
    const { props } = extractInertiaPageFromHtml<{
      zines: { data: Data.Zine.Variants['forLibrary'][] }
    }>(await response.text())
    const [card] = props.zines.data
    assert.equal(card.coverUrl, latest.coverUrl)
    const signed = new URL(card.signedCoverUrl!)
    assert.equal(signed.pathname, '/test-images/' + record.coverKey)
    assert.isTrue(signed.searchParams.has('X-Amz-Signature'))
    assert.equal(signed.searchParams.get('X-Amz-Expires'), '900')
  })

  test('signs the published snapshot even after the owner edits the draft', async ({ assert }) => {
    using disk = drive.fake('fs')
    const owner = await library()
    const { id, hash } = await owner.createImageDraft()
    const image = await owner.user.related('zineAssets').query().where('sha256', hash).firstOrFail()
    disk.assertExists(image.storageKey)
    const form = new FormData()
    form.append('cover', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'cover.png')
    const publication = await owner.publish(id, form)
    const {
      data: { publicId },
    } = (await publication.json()) as { data: Data.ZinePublication }
    const replacement = await owner.upload('jpeg')
    const { data: next } = (await replacement.json()) as { data: Data.ZineAsset }
    const saved = await owner.save(next.sha256, id)
    assert.equal(saved.status, 200)
    useR2ImageSigning()

    const page = await fetch(origin + urlFor('published_zines.show', { publicId }))
    assert.include(page.headers.get('cache-control') ?? '', 'no-store')
    const html = await page.text()
    const {
      props: { publication: reader },
    } = extractInertiaPageFromHtml<{ publication: Data.ZinePublication.Variants['forReader'] }>(
      html
    )
    assert.deepEqual(Object.keys(reader.signedAssetUrls), [hash])
    const imageUrl = new URL(reader.signedAssetUrls[hash])
    assert.equal(imageUrl.pathname, '/test-images/' + image.storageKey)
    assert.isTrue(imageUrl.searchParams.has('X-Amz-Signature'))
    assert.isTrue(new URL(reader.signedCoverUrl!).searchParams.has('X-Amz-Signature'))
    assert.notInclude(JSON.stringify(reader.document), 'X-Amz-')
    const absent = await fetch(
      origin + urlFor('published_zine_assets.show', { publicId, sha256: next.sha256 }),
      { redirect: 'manual' }
    )
    assert.equal(absent.status, 404)
    assert.isNull(absent.headers.get('location'))
  })

  test('redirects published {$self} reads to R2 only while the snapshot is accessible')
    .with(['image', 'cover', 'social card'] as const)
    .run(async ({ assert }, kind) => {
      using disk = drive.fake('fs')
      const owner = await library()
      const { id, hash } = await owner.createImageDraft()
      const form = new FormData()
      const cover = new Blob([TINY_PNG_BYTES], { type: 'image/png' })
      form.append('cover', cover, 'cover.png')
      form.append('ogImage', cover, 'card.png')
      const published = await owner.publish(id, form)
      const {
        data: { publicId, coverUrl, ogImageUrl },
      } = (await published.json()) as { data: Data.ZinePublication }
      const publication = await owner.user
        .related('zinePublications')
        .query()
        .where('publicId', publicId)
        .firstOrFail()
      const image = await owner.user
        .related('zineAssets')
        .query()
        .where('sha256', hash)
        .firstOrFail()
      const [path, key] = {
        'image': [
          urlFor('published_zine_assets.show', { publicId, sha256: hash }),
          image.storageKey,
        ],
        'cover': [coverUrl!, publication.coverKey!],
        'social card': [ogImageUrl!, publication.ogImageKey!],
      }[kind]
      disk.assertExists(key)
      useR2ImageSigning()
      const url = new URL(path, origin)
      const response = await fetch(url, { redirect: 'manual' })
      assert.equal(response.status, 302)
      assert.include(response.headers.get('cache-control') ?? '', 'no-store')
      const signed = new URL(response.headers.get('location')!)
      assert.equal(signed.pathname, '/test-images/' + key)
      assert.isTrue(signed.searchParams.has('X-Amz-Signature'))
      assert.isFalse(signed.searchParams.has('v'))
      assert.equal(signed.searchParams.get('X-Amz-Expires'), '900')
      await owner.unpublish(id)
      const denied = await fetch(url, { redirect: 'manual' })
      assert.equal(denied.status, 404)
      assert.isNull(denied.headers.get('location'))
    })

  test('avoids immutable caching of a 404 when a published cover is missing from storage', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const { publication } = await setupPublishedZine()
    const coverKey = 'missing/cover.png'
    await publication.merge({ coverKey }).save()
    disk.assertMissing(coverKey)
    const path = urlFor('published_zine_covers.show', { publicId: publication.publicId })
    const response = await fetch(`${origin}${path}?v=cover`)
    assert.equal(response.status, 404)
    assert.notInclude(response.headers.get('cache-control') ?? '', 'immutable')
  })
})
