import { urlFor } from '@adonisjs/core/services/url_builder'
import type { Data } from '../../.adonisjs/client/data.js'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { useFakeDisk } from '#tests/helpers/drive'
import {
  createDraftZineForUser,
  signInTestUser,
  createSampleZineDocument,
  TINY_PNG_BYTES,
} from '#tests/helpers/zine_fixtures'
import { library, status } from '#tests/helpers/image_quota'

test.group('Cloud fanzine verification', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => limiter.clear(['memory']))

  test('an account switch cannot send the previous owner’s {$self} to the new account')
    .with(['image', 'copy'] as const)
    .run(async ({ assert }, resource) => {
      useFakeDisk()
      const original = await library('first@example.com')
      const origin = `http://${process.env.HOST}:${process.env.PORT}`
      const { headers } = await signInTestUser(origin, 'second@example.com')
      const body = new FormData()
      body.append('expectedUserId', String(original.user.id))
      if (resource === 'image') {
        body.append(
          'file',
          new Blob([new Uint8Array(TINY_PNG_BYTES)], { type: 'image/png' }),
          'photo.png'
        )
      } else {
        body.append('document', JSON.stringify(createSampleZineDocument()))
      }
      const path =
        resource === 'image' ? urlFor.post('zine_assets.store').url : urlFor.post('zines.store').url
      const result = await fetch(origin + path, {
        method: 'POST',
        headers,
        body,
        redirect: 'manual',
      })
      assert.equal(result.status, 403)
    })

  test('does not disclose the recovery document to a different account', async ({
    assert,
    route,
  }) => {
    const owner = await library('owner@example.com')
    const other = await library('other@example.com')
    const draft = await createDraftZineForUser(owner.user, 'Private')
    assert.equal(await status(other.readPage(route('zines.show', { id: draft.id }))), 404)
  })

  test('returns the last committed version after a stale update is rejected', async ({
    assert,
    route,
  }) => {
    const owner = await library('owner@example.com')
    const created = await owner.save()
    const { data } = (await created.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }
    const path = route('zines.show', { id: data.id })
    assert.equal(await status(owner.save(undefined, data.id)), 200)
    assert.equal(await status(owner.save(undefined, data.id)), 409)

    const result = await owner.readPage(path)
    assert.include(result.headers.get('cache-control') ?? '', 'no-store')
    const { data: saved } = (await result.json()) as { data: Data.Zine.Variants['forRecovery'] }
    assert.equal(saved.version, 2)
    assert.equal(saved.document.metadata.title, 'Test Zine')
  })
})
