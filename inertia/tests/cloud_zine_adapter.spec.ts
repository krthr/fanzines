import { test } from '@japa/runner'
import type { ZineDocumentV1 } from '../types/fanzine_file.js'
import { CloudRequestError } from '../session/ports/cloud_zine_port.js'
import { HttpCloudZineAdapter } from '../session/adapters/http_cloud_zine_adapter.js'
import { InMemoryCloudZineAdapter } from '../session/adapters/in_memory_cloud_zine_adapter.js'

const EMPTY_DOC: ZineDocumentV1 = {
  schemaVersion: 1,
  format: 'mini-8',
  paperSize: 'a4',
  pageUnits: { width: 1000, height: 1414.14 },
  metadata: {
    title: 'Test Issue',
    locale: 'en',
    createdAt: '2026-12-14T20:00:00.000Z',
    updatedAt: '2026-12-14T20:00:00.000Z',
  },
  print: { guides: true, safeMargins: true },
  pages: [],
  assets: {},
}

test.group('HttpCloudZineAdapter', () => {
  test('attaches XSRF token, FormData fields, and cover upload on createZine', async ({
    assert,
  }) => {
    const calls: { url: string; init: RequestInit }[] = []
    const adapter = new HttpCloudZineAdapter({
      readCookie: () => 'foo=1; XSRF-TOKEN=abc%2F123; bar=2',
      fetch: async (input, init = {}) => {
        calls.push({ url: String(input), init })
        return new Response(
          JSON.stringify({
            data: {
              id: 7,
              title: 'Test Issue',
              version: 1,
              elementCount: 0,
              filledPageCount: 0,
              coverUrl: '/zines/7/cover?v=1',
              hasUnpublishedChanges: false,
              updatedAt: { raw: '2026-12-14T20:00:00Z', formatted: 'Dec 14' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      },
    })

    const saved = await adapter.createZine({
      document: EMPTY_DOC,
      title: 'Test Issue',
      locale: 'en',
      uploadSession: 'sess-1',
      cover: { bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/webp' },
    })

    assert.equal(saved.id, 7)
    assert.lengthOf(calls, 1)
    assert.equal(calls[0].url, '/zines')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.credentials, 'same-origin')
    assert.deepEqual(calls[0].init.headers, {
      'Accept': 'application/json',
      'X-XSRF-TOKEN': 'abc/123',
    })

    const body = calls[0].init.body as FormData
    assert.equal(body.get('title'), 'Test Issue')
    assert.equal(body.get('locale'), 'en')
    assert.equal(body.get('uploadSession'), 'sess-1')
    assert.isNull(body.get('expectedVersion'))
    const cover = body.get('cover') as File
    assert.equal(cover.name, 'cover.webp')
  })

  test('translates 409 responses on updateZine into structured conflict results', async ({
    assert,
  }) => {
    const adapter = new HttpCloudZineAdapter({
      readCookie: () => '',
      fetch: async () =>
        new Response(JSON.stringify({ currentVersion: 5, updatedAt: '2026-12-14T21:00:00Z' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        }),
    })

    const result = await adapter.updateZine({
      zineId: 7,
      expectedVersion: 3,
      document: EMPTY_DOC,
      title: 'Test Issue',
    })

    assert.deepEqual(result, {
      kind: 'conflict',
      conflict: { currentVersion: 5, updatedAt: '2026-12-14T21:00:00Z' },
    })
  })

  test('decodes E_ZINE_QUOTA_EXCEEDED into CloudRequestError with quota and canUpgrade', async ({
    assert,
  }) => {
    const adapter = new HttpCloudZineAdapter({
      readCookie: () => '',
      fetch: async () =>
        new Response(
          JSON.stringify({
            code: 'E_ZINE_QUOTA_EXCEEDED',
            quota: 'images',
            canUpgrade: true,
            message: 'Limit reached',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        ),
    })

    try {
      await adapter.uploadAsset({ bytes: new Uint8Array([9, 8, 7]) })
      assert.fail('Expected CloudRequestError')
    } catch (error) {
      assert.instanceOf(error, CloudRequestError)
      assert.equal((error as CloudRequestError).quota, 'images')
      assert.isTrue((error as CloudRequestError).canUpgrade)
    }
  })

  test('publishes and unpublishes through the port without leaking fetch details', async ({
    assert,
  }) => {
    const requests: string[] = []
    const adapter = new HttpCloudZineAdapter({
      readCookie: () => '',
      fetch: async (input, init = {}) => {
        requests.push(`${init.method} ${String(input)}`)
        const live = init.method === 'POST'
        return new Response(
          JSON.stringify({
            data: {
              id: 1,
              zineId: 7,
              publicId: 'pub-7',
              status: live ? 1 : 2,
              isPubliclyReadable: live,
              isTakenDown: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      },
    })

    const published = await adapter.publishZine({
      zineId: 7,
      title: 'Issue 1',
      description: 'Notes',
      authorName: 'Ana',
      allowDownloadFanzine: true,
      ogImage: new Uint8Array([1, 2]),
    })
    assert.isTrue(published.ok && published.data.isPubliclyReadable)

    const unpublished = await adapter.unpublishZine(7)
    assert.isTrue(unpublished.ok && !unpublished.data.isPubliclyReadable)
    assert.deepEqual(requests, ['POST /zines/7/publication', 'DELETE /zines/7/publication'])
  })
})

test.group('InMemoryCloudZineAdapter', () => {
  test('enforces asset dedup, version conflicts, quotas, and publication transitions', async ({
    assert,
  }) => {
    const cloud = new InMemoryCloudZineAdapter({ maxZines: 1, maxAssetBytes: 10 })

    const bytes = new Uint8Array([1, 2, 3, 4])
    const first = await cloud.uploadAsset({ bytes })
    const second = await cloud.uploadAsset({ bytes })
    assert.equal(first.sha256, second.sha256)
    assert.equal(cloud.assets.size, 1)

    await assert.rejects(
      () => cloud.uploadAsset({ bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7]) }),
      /Image storage quota exceeded/
    )

    const created = await cloud.createZine({ document: EMPTY_DOC, title: 'One' })
    assert.equal(created.id, 1)
    assert.equal(created.version, 1)

    await assert.rejects(
      () => cloud.createZine({ document: EMPTY_DOC, title: 'Two' }),
      /Draft quota exceeded/
    )

    cloud.bumpServerVersion(1)
    const conflict = await cloud.updateZine({
      zineId: 1,
      expectedVersion: 1,
      document: EMPTY_DOC,
      title: 'Stale',
    })
    assert.equal(conflict.kind, 'conflict')
    if (conflict.kind === 'conflict') {
      assert.equal(conflict.conflict.currentVersion, 2)
    }

    const updated = await cloud.updateZine({
      zineId: 1,
      expectedVersion: 2,
      document: EMPTY_DOC,
      title: 'Fresh',
    })
    assert.equal(updated.kind, 'ok')

    const pub = await cloud.publishZine({
      zineId: 1,
      title: 'Fresh',
      description: '',
      authorName: 'Ana',
      allowDownloadFanzine: false,
    })
    assert.isTrue(pub.ok && pub.data.isPubliclyReadable)

    const unpub = await cloud.unpublishZine(1)
    assert.isTrue(unpub.ok && !unpub.data.isPubliclyReadable)
  })
})
