import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { library, status } from '#tests/helpers/image_quota'
import { TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'

test.group('Zine publishing', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))

  test(
    'deletes superseded cover and social card images when overlapping publishes race on {scenario}'
  )
    .with([
      { scenario: 'an existing publication', prePublish: true },
      { scenario: 'a first publication', prePublish: false },
    ])
    .run(async ({ assert }, { prePublish }) => {
      using fake = drive.fake('fs')
      const owner = await library('publish-race@example.com')
      const created = await owner.save()
      assert.equal(created.status, 200)
      const {
        data: { id },
      } = (await created.json()) as { data: { id: number } }

      let initialCoverKey: string | null = null
      let initialOgImageKey: string | null = null

      if (prePublish) {
        const initialForm = new FormData()
        initialForm.append('cover', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'cover.png')
        initialForm.append('ogImage', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'og.png')
        const initialResponse = await owner.publish(id, initialForm)
        assert.equal(initialResponse.status, 200)

        const initialPub = await owner.user
          .related('zinePublications')
          .query()
          .where('zineId', id)
          .firstOrFail()
        initialCoverKey = initialPub.coverKey
        initialOgImageKey = initialPub.ogImageKey
        fake.assertExists(initialCoverKey!)
        fake.assertExists(initialOgImageKey!)
      }

      const disk = drive.use()
      const originalPut = disk.put.bind(disk)
      const started = Promise.withResolvers<void>()
      const resume = Promise.withResolvers<void>()

      disk.put = async (...args) => {
        disk.put = originalPut
        started.resolve()
        await resume.promise
        return originalPut(...args)
      }

      const overlappingForm = new FormData()
      overlappingForm.append(
        'cover',
        new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
        'cover-b.png'
      )
      overlappingForm.append(
        'ogImage',
        new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
        'og-b.png'
      )
      const overlappingRequest = owner.publish(id, overlappingForm)

      let middleCoverKey: string
      let middleOgImageKey: string

      try {
        await started.promise

        const competingForm = new FormData()
        competingForm.append(
          'cover',
          new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
          'cover-a.png'
        )
        competingForm.append(
          'ogImage',
          new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
          'og-a.png'
        )
        const competingResponse = await owner.publish(id, competingForm)
        assert.equal(competingResponse.status, 200)

        const middlePub = await owner.user
          .related('zinePublications')
          .query()
          .where('zineId', id)
          .firstOrFail()
        middleCoverKey = middlePub.coverKey!
        middleOgImageKey = middlePub.ogImageKey!

        fake.assertExists(middleCoverKey)
        fake.assertExists(middleOgImageKey)
        if (initialCoverKey) fake.assertMissing(initialCoverKey)
        if (initialOgImageKey) fake.assertMissing(initialOgImageKey)
      } finally {
        disk.put = originalPut
        resume.resolve()
        await overlappingRequest.catch(() => {})
      }

      const overlappingResponse = await overlappingRequest
      assert.equal(overlappingResponse.status, 200)

      const finalPub = await owner.user
        .related('zinePublications')
        .query()
        .where('zineId', id)
        .firstOrFail()

      assert.notEqual(finalPub.coverKey, middleCoverKey)
      assert.notEqual(finalPub.ogImageKey, middleOgImageKey)
      fake.assertExists(finalPub.coverKey!)
      fake.assertExists(finalPub.ogImageKey!)
      fake.assertMissing(middleCoverKey)
      fake.assertMissing(middleOgImageKey)
    })

  test('preserves a concurrently published cover when an overlapping publish replaces only the social card', async ({
    assert,
  }) => {
    using fake = drive.fake('fs')
    const owner = await library('publish-partial-race@example.com')
    const created = await owner.save()
    assert.equal(created.status, 200)
    const {
      data: { id },
    } = (await created.json()) as { data: { id: number } }

    const initialForm = new FormData()
    initialForm.append('cover', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'cover.png')
    initialForm.append('ogImage', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'og.png')
    assert.equal(await status(owner.publish(id, initialForm)), 200)

    const disk = drive.use()
    const originalPut = disk.put.bind(disk)
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()

    disk.put = async (...args) => {
      disk.put = originalPut
      started.resolve()
      await resume.promise
      return originalPut(...args)
    }

    const ogOnlyForm = new FormData()
    ogOnlyForm.append('ogImage', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'og-b.png')
    const ogOnlyRequest = owner.publish(id, ogOnlyForm)

    let middleCoverKey: string
    let middleOgImageKey: string

    try {
      await started.promise

      const competingForm = new FormData()
      competingForm.append(
        'cover',
        new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
        'cover-a.png'
      )
      competingForm.append('ogImage', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'og-a.png')
      assert.equal(await status(owner.publish(id, competingForm)), 200)

      const middlePub = await owner.user
        .related('zinePublications')
        .query()
        .where('zineId', id)
        .firstOrFail()
      middleCoverKey = middlePub.coverKey!
      middleOgImageKey = middlePub.ogImageKey!
    } finally {
      disk.put = originalPut
      resume.resolve()
      await ogOnlyRequest.catch(() => {})
    }

    const ogOnlyResponse = await ogOnlyRequest
    assert.equal(ogOnlyResponse.status, 200)

    const finalPub = await owner.user
      .related('zinePublications')
      .query()
      .where('zineId', id)
      .firstOrFail()

    assert.equal(finalPub.coverKey, middleCoverKey)
    assert.notEqual(finalPub.ogImageKey, middleOgImageKey)
    fake.assertExists(middleCoverKey)
    fake.assertExists(finalPub.ogImageKey!)
    fake.assertMissing(middleOgImageKey)
  })

  test('deletes newly uploaded cover and social card images when the publish transaction conflicts', async ({
    assert,
  }) => {
    using fake = drive.fake('fs')
    const owner = await library('publish-conflict@example.com')
    const created = await owner.save()
    assert.equal(created.status, 200)
    const {
      data: { id },
    } = (await created.json()) as { data: { id: number } }

    const initialForm = new FormData()
    initialForm.append('cover', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'cover.png')
    initialForm.append('ogImage', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'og.png')
    assert.equal(await status(owner.publish(id, initialForm)), 200)

    const initialPub = await owner.user
      .related('zinePublications')
      .query()
      .where('zineId', id)
      .firstOrFail()
    const existingCoverKey = initialPub.coverKey!
    const existingOgImageKey = initialPub.ogImageKey!

    const disk = drive.use()
    const originalPut = disk.put.bind(disk)
    const uploadedKeys: string[] = []

    disk.put = async (key, ...rest) => {
      uploadedKeys.push(key)
      const result = await originalPut(key, ...rest)
      if (uploadedKeys.length === 2) {
        disk.put = originalPut
        assert.equal(await status(owner.save(undefined, id, 1)), 200)
      }
      return result
    }

    try {
      const conflictingForm = new FormData()
      conflictingForm.append(
        'cover',
        new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
        'cover-next.png'
      )
      conflictingForm.append(
        'ogImage',
        new Blob([TINY_PNG_BYTES], { type: 'image/png' }),
        'og-next.png'
      )
      const conflictResponse = await owner.publish(id, conflictingForm)
      assert.equal(conflictResponse.status, 409)
    } finally {
      disk.put = originalPut
    }

    assert.lengthOf(uploadedKeys, 2)
    for (const key of uploadedKeys) {
      fake.assertMissing(key)
    }

    const unchangedPub = await owner.user
      .related('zinePublications')
      .query()
      .where('zineId', id)
      .firstOrFail()
    assert.equal(unchangedPub.coverKey, existingCoverKey)
    assert.equal(unchangedPub.ogImageKey, existingOgImageKey)
    fake.assertExists(existingCoverKey)
    fake.assertExists(existingOgImageKey)
  })
})
