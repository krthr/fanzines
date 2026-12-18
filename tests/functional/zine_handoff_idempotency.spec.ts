import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { FREE_MAX_ZINES_PER_USER } from '#values/zine_limits'
import { useFakeDisk } from '#tests/helpers/drive'
import { seedDraftZinesForUser } from '#tests/helpers/entitlement_fixtures'
import { useFakePostHog } from '#tests/helpers/fake_posthog'
import { library } from '#tests/helpers/image_quota'
import type { Data } from '../../.adonisjs/client/data.js'

test.group('Zine handoff idempotency', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))

  test('reuses the existing zine for a repeated handoffKey and clears retry upload reservations', async ({
    assert,
    db: dbAssert,
  }) => {
    useFakeDisk()
    const analytics = useFakePostHog()
    const owner = await library('handoff@example.com')
    const handoffKey = randomUUID()
    const initialSession = randomUUID()
    const retrySession = randomUUID()

    const firstUpload = await owner.upload('png', initialSession)
    assert.equal(firstUpload.status, 200)
    const { data: asset } = (await firstUpload.json()) as { data: Data.ZineAsset }

    const firstSave = await owner.save(
      asset.sha256,
      undefined,
      1,
      initialSession,
      undefined,
      handoffKey
    )
    assert.equal(firstSave.status, 200)
    const { data: firstZine } = (await firstSave.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }
    assert.isTrue(firstZine.created)

    const retryUpload = await owner.upload('png', retrySession)
    assert.equal(retryUpload.status, 200)
    const reservationsBefore = await db
      .from('zine_asset_reservations')
      .where('editor', retrySession)
    assert.lengthOf(reservationsBefore, 1)

    const retrySave = await owner.save(
      asset.sha256,
      undefined,
      1,
      retrySession,
      undefined,
      handoffKey
    )
    assert.equal(retrySave.status, 200)
    const { data: retriedZine } = (await retrySave.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }
    assert.equal(retriedZine.id, firstZine.id)
    assert.isFalse(retriedZine.created)
    await dbAssert.assertCount('zines', 1)

    const reservationsAfter = await db.from('zine_asset_reservations').where('editor', retrySession)
    assert.lengthOf(reservationsAfter, 0)
    assert.lengthOf(
      analytics.events.filter((event) => event.event === 'zine_cloud_created'),
      1
    )
  })

  test('reuses a committed handoffKey even after reaching the Free draft limit', async ({
    assert,
    db: dbAssert,
  }) => {
    useFakeDisk()
    const owner = await library('cap@example.com')
    await seedDraftZinesForUser(owner.user, FREE_MAX_ZINES_PER_USER - 1)
    const handoffKey = randomUUID()

    const firstSave = await owner.save(undefined, undefined, 1, undefined, undefined, handoffKey)
    assert.equal(firstSave.status, 200)
    const { data: firstZine } = (await firstSave.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }
    assert.isTrue(firstZine.created)

    const retrySave = await owner.save(undefined, undefined, 1, undefined, undefined, handoffKey)
    assert.equal(retrySave.status, 200)
    const { data: retriedZine } = (await retrySave.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }
    assert.equal(retriedZine.id, firstZine.id)
    assert.isFalse(retriedZine.created)
    await dbAssert.assertCount('zines', FREE_MAX_ZINES_PER_USER)
  })

  test('scopes handoffKey uniqueness per user', async ({ assert, db: dbAssert }) => {
    useFakeDisk()
    const firstOwner = await library('first-handoff@example.com')
    const secondOwner = await library('second-handoff@example.com')
    const sharedHandoffKey = randomUUID()

    const firstSave = await firstOwner.save(
      undefined,
      undefined,
      1,
      undefined,
      undefined,
      sharedHandoffKey
    )
    assert.equal(firstSave.status, 200)
    const { data: firstZine } = (await firstSave.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }

    const secondSave = await secondOwner.save(
      undefined,
      undefined,
      1,
      undefined,
      undefined,
      sharedHandoffKey
    )
    assert.equal(secondSave.status, 200)
    const { data: secondZine } = (await secondSave.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }

    assert.isTrue(firstZine.created)
    assert.isTrue(secondZine.created)
    assert.notEqual(secondZine.id, firstZine.id)
    await dbAssert.assertCount('zines', 2)
  })
})
