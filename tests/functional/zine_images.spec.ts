import { mock } from 'node:test'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { urlFor } from '@adonisjs/core/services/url_builder'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { extractInertiaPageFromHtml } from '#tests/helpers/entitlement_fixtures'
import type { Data } from '../../.adonisjs/client/data.js'
import { setupPublishedZine, TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { setupImageDraft, useR2ImageSigning } from '#tests/helpers/r2_images'
import { library } from '#tests/helpers/image_quota'

const origin = `http://${process.env.HOST}:${process.env.PORT}`

test.group('Zine images', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))

  test('preloads the first cover image in the initial {surface} HTML on {storage}')
    .with([
      { surface: 'editor', storage: 'fs' },
      { surface: 'reader', storage: 'fs' },
      { surface: 'editor', storage: 'r2' },
      { surface: 'reader', storage: 'r2' },
    ])
    .run(async ({ assert }, { surface, storage }) => {
      using disk = drive.fake('fs')
      const { owner, id, hash } = await setupImageDraft(disk)
      let path = urlFor('zines.edit', { id })
      if (surface === 'reader') {
        const published = await owner.publish(id)
        const {
          data: { publicId },
        } = (await published.json()) as { data: Data.ZinePublication }
        path = urlFor('published_zines.show', { publicId })
      }
      if (storage === 'r2') useR2ImageSigning()
      const response = await owner.readPage(path)
      const html = await response.text()
      const { props } = extractInertiaPageFromHtml<{
        zine: Data.Zine.Variants['forEditor']
        publication: Data.ZinePublication.Variants['forReader']
      }>(html)
      const source = surface === 'editor' ? props.zine : props.publication
      const image = storage === 'r2' ? source.signedAssetUrls[hash] : source.assetUrls[hash]
      const [head] = html.split('</head>')
      const link = head.match(/<link\b[^>]*as="(?:image|fetch)"[^>]*>/)?.[0] ?? ''
      assert.include(link, surface === 'editor' ? 'as="fetch"' : 'as="image"')
      assert.include(link, 'rel="preload"')
      assert.include(link, 'crossorigin="anonymous"')
      assert.include(link.replaceAll('&amp;', '&'), `href="${image}"`)
    })

  test('encrypts the owner’s reader history for a {state} publication')
    .with([
      { state: 'withdrawn', status: ZinePublicationStatus.UNPUBLISHED },
      { state: 'taken down', status: ZinePublicationStatus.TAKEN_DOWN },
    ])
    .run(async ({ assert }, { status }) => {
      using disk = drive.fake('fs')
      const { owner, id } = await setupImageDraft(disk)
      await owner.publish(id)
      const publication = await owner.user
        .related('zinePublications')
        .query()
        .where('zineId', id)
        .firstOrFail()
      await publication.merge({ status }).save()
      useR2ImageSigning()
      const response = await owner.readPage(
        urlFor('published_zines.show', { publicId: publication.publicId })
      )
      const page = extractInertiaPageFromHtml(await response.text())
      assert.equal(page.component, 'zines/show')
      assert.isTrue(page.encryptHistory)
    })

  test('reuses private R2 image URLs for five minutes and rotates them at the boundary', async ({
    assert,
    cleanup,
  }) => {
    using disk = drive.fake('fs')
    const { owner, id, hash } = await setupImageDraft(disk)
    useR2ImageSigning()
    const start = Math.floor(Date.now() / 300000) * 300000
    mock.timers.enable({ apis: ['Date'], now: start })
    cleanup(() => mock.timers.reset())
    const readUrl = async () => {
      const response = await owner.readPage(urlFor('zines.edit', { id }))
      const { props } = extractInertiaPageFromHtml<{ zine: Data.Zine.Variants['forEditor'] }>(
        await response.text()
      )
      return props.zine.signedAssetUrls[hash]
    }
    const first = await readUrl()
    mock.timers.tick(299999)
    assert.equal(await readUrl(), first)
    mock.timers.tick(1)
    assert.notEqual(await readUrl(), first)
    assert.equal(new URL(first).searchParams.get('response-cache-control'), 'private, max-age=300')
  })

  test('signs only the current owner’s referenced draft images and keeps the editor URLs stable', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const { owner, id, hash, storageKey } = await setupImageDraft(disk)
    await owner.upload('jpeg')
    useR2ImageSigning()

    const response = await owner.readPage(urlFor('zines.edit', { id }))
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
    assert.equal(signed.pathname, '/test-images/' + storageKey)
    assert.equal(signed.searchParams.get('X-Amz-Expires'), '900')
    assert.isTrue(signed.searchParams.has('X-Amz-Signature'))
    assert.notInclude(JSON.stringify(zine.document), 'X-Amz-')
  })

  test('renews a draft image through a short-lived redirect for its owner', async ({ assert }) => {
    using disk = drive.fake('fs')
    const { owner, id, hash, storageKey } = await setupImageDraft(disk)
    useR2ImageSigning()
    const refresh = await owner.readImage(id, hash)
    assert.equal(refresh.status, 302)
    assert.include(refresh.headers.get('cache-control') ?? '', 'no-store')
    const signed = new URL(refresh.headers.get('location')!)
    assert.equal(signed.pathname, '/test-images/' + storageKey)
    assert.equal(signed.searchParams.get('X-Amz-Expires'), '60')
  })

  test('denies access to another owner’s {$self} even with a matching image hash')
    .with(['editor', 'image'] as const)
    .run(async ({ assert }, surface) => {
      using disk = drive.fake('fs')
      const { id, hash } = await setupImageDraft(disk)
      const other = await library('other@example.com')
      await other.createImageDraft()
      useR2ImageSigning()
      const denied =
        surface === 'editor'
          ? await other.readPage(urlFor('zines.edit', { id }))
          : await other.readImage(id, hash)
      assert.equal(denied.status, 404)
      assert.isNull(denied.headers.get('location'))
    })

  test('signs the library preview and preserves the versioned cover fallback', async ({
    assert,
  }) => {
    using disk = drive.fake('fs')
    const owner = await library()
    const cover = new Blob([TINY_PNG_BYTES], { type: 'image/png' })
    const created = await owner.save(undefined, undefined, 1, undefined, cover)
    const { data: draft } = (await created.json()) as { data: Data.Zine.Variants['forSaveResult'] }
    const record = await owner.user.related('zines').query().where('id', draft.id).firstOrFail()
    disk.assertExists(record.coverKey!)
    useR2ImageSigning()
    const response = await owner.readPage(urlFor('zines.index'))
    assert.include(response.headers.get('cache-control') ?? '', 'no-store')
    const { props } = extractInertiaPageFromHtml<{
      zines: { data: Data.Zine.Variants['forLibrary'][] }
    }>(await response.text())
    const [card] = props.zines.data
    assert.equal(
      card.coverUrl,
      urlFor('zine_covers.show', { id: draft.id }, { qs: { v: draft.version } })
    )
    const signed = new URL(card.signedCoverUrl!)
    assert.equal(signed.pathname, '/test-images/' + record.coverKey)
    assert.isTrue(signed.searchParams.has('X-Amz-Signature'))
    assert.equal(signed.searchParams.get('X-Amz-Expires'), '900')
  })

  test('signs the published snapshot even after the owner edits the draft', async ({ assert }) => {
    using disk = drive.fake('fs')
    const { owner, id, hash, storageKey } = await setupImageDraft(disk)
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
    assert.equal(imageUrl.pathname, '/test-images/' + storageKey)
    assert.isTrue(imageUrl.searchParams.has('X-Amz-Signature'))
    assert.isTrue(new URL(reader.signedCoverUrl!).searchParams.has('X-Amz-Signature'))
    assert.notInclude(JSON.stringify(reader.document), 'X-Amz-')
  })

  test('blocks direct requests for images outside the published snapshot', async ({ assert }) => {
    using disk = drive.fake('fs')
    const { owner, id } = await setupImageDraft(disk)
    const published = await owner.publish(id)
    const {
      data: { publicId },
    } = (await published.json()) as { data: Data.ZinePublication }
    const replacement = await owner.upload('jpeg')
    const { data: next } = (await replacement.json()) as { data: Data.ZineAsset }
    useR2ImageSigning()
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
      const { owner, id, hash, storageKey } = await setupImageDraft(disk)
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
      const [path, key] = {
        'image': [urlFor('published_zine_assets.show', { publicId, sha256: hash }), storageKey],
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
      assert.equal(signed.searchParams.get('X-Amz-Expires'), '60')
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
