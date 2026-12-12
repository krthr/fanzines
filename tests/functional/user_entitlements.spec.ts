import { DateTime } from 'luxon'
import { test } from '@japa/runner'
import string from '@adonisjs/core/helpers/string'
import testUtils from '@adonisjs/core/services/test_utils'
import { urlFor } from '@adonisjs/core/services/url_builder'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import ZinePublication from '#models/zine_publication'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { ZineVisibility } from '#values/zine_visibility'
import {
  extractInertiaPageFromHtml,
  grantCanceledAnnualInGracePeriod,
  grantLapsedProAnnual,
  grantProAnnual,
  grantProLifetime,
  seedAssetsSummingToBytes,
  seedDraftZinesForUser,
} from '#tests/helpers/entitlement_fixtures'
import type { ZinesIndexTestProps } from '#tests/helpers/types'
import {
  TINY_PNG_BYTES,
  createDraftZineForUser,
  createSampleZineDocument,
  signInTestUser,
} from '#tests/helpers/zine_fixtures'

const baseOrigin = `http://${process.env.HOST ?? '127.0.0.1'}:${process.env.PORT}`
const FREE_ZINES_LIMIT = 10
const FREE_BYTES_LIMIT = 50 * 1024 * 1024
const PRO_ZINES_LIMIT = 200
const PRO_BYTES_LIMIT = 1024 * 1024 * 1024

test.group('User entitlements and per-user zine quotas', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => limiter.clear(['memory']))

  test('blocks a free user from creating an 11th cloud zine and leaves count unchanged', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'free-cap@example.com')
    await seedDraftZinesForUser(user, FREE_ZINES_LIMIT, 'Free Zine')

    const res = await fetch(`${baseOrigin}${urlFor.post('zines.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Zine #11',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Zine #11' })),
      }),
    })

    assert.equal(res.status, 422)
    const body = (await res.json()) as { code: string; message: string }
    assert.equal(body.code, 'E_ZINE_QUOTA_EXCEEDED')
    assert.include(body.message, '10')
    assert.equal(await Zine.countForUser(user.id), FREE_ZINES_LIMIT)
  })

  test('blocks a free user from duplicating a zine once at the 10-zine cap', async ({ assert }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'free-dup@example.com')
    const first = await createDraftZineForUser(user, 'First Zine')
    await seedDraftZinesForUser(user, FREE_ZINES_LIMIT - 1, 'Other Zine')

    const res = await fetch(
      `${baseOrigin}${urlFor.post('zine_duplicates.store', { id: first.id }).url}`,
      {
        method: 'POST',
        headers,
      }
    )

    assert.equal(res.status, 422)
    const body = (await res.json()) as { code: string }
    assert.equal(body.code, 'E_ZINE_QUOTA_EXCEEDED')
    assert.equal(await Zine.countForUser(user.id), FREE_ZINES_LIMIT)
  })

  test('allows an active Pro Annual user to create beyond the 10-zine free cap', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'pro-annual@example.com')
    await grantProAnnual(user)
    await seedDraftZinesForUser(user, FREE_ZINES_LIMIT, 'Pro Zine')

    const res = await fetch(`${baseOrigin}${urlFor.post('zines.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Pro Zine #11',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Pro Zine #11' })),
      }),
    })

    assert.equal(res.status, 200)
    const created = (await res.json()) as { data: { title: string } }
    assert.equal(created.data.title, 'Pro Zine #11')
    assert.equal(await Zine.countForUser(user.id), FREE_ZINES_LIMIT + 1)
  })

  test('allows a Pro Lifetime user to duplicate beyond the 10-zine free cap and persists the copy', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'pro-lifetime@example.com')
    await grantProLifetime(user)
    const source = await createDraftZineForUser(user, 'Lifetime Origin')
    await seedDraftZinesForUser(user, FREE_ZINES_LIMIT - 1, 'Lifetime Zine')

    const res = await fetch(
      `${baseOrigin}${urlFor.post('zine_duplicates.store', { id: source.id }).url}`,
      {
        method: 'POST',
        headers,
        redirect: 'manual',
      }
    )

    assert.equal(res.status, 302)

    const indexRes = await fetch(
      `${baseOrigin}${urlFor('localized.zines.index', { locale: 'en' })}`,
      {
        headers: { Cookie: headers.Cookie, Accept: 'text/html' },
      }
    )
    const page = extractInertiaPageFromHtml<ZinesIndexTestProps>(await indexRes.text())
    assert.equal(page.props.quota.usedZines, FREE_ZINES_LIMIT + 1)
    assert.isTrue(
      page.props.zines?.data.some((item) => item.title === 'Lifetime Origin (copy)') ?? false
    )
  })

  test('blocks a Pro user from creating a 201st cloud zine and leaves count unchanged', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'pro-200-cap@example.com')
    await grantProAnnual(user)
    await seedDraftZinesForUser(user, PRO_ZINES_LIMIT, 'Pro Issue')

    const res = await fetch(`${baseOrigin}${urlFor.post('zines.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Pro Issue #201',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Pro Issue #201' })),
      }),
    })

    assert.equal(res.status, 422)
    const body = (await res.json()) as { canUpgrade: boolean; code: string; message: string }
    assert.equal(body.code, 'E_ZINE_QUOTA_EXCEEDED')
    assert.isFalse(body.canUpgrade)
    assert.include(body.message, '200')
    assert.equal(await Zine.countForUser(user.id), PRO_ZINES_LIMIT)
  })

  test('blocks a Pro user from duplicating a zine once at the 200-zine cap', async ({ assert }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'pro-200-dup@example.com')
    await grantProLifetime(user)
    const first = await createDraftZineForUser(user, 'First Pro Zine')
    await seedDraftZinesForUser(user, PRO_ZINES_LIMIT - 1, 'Pro Issue')

    const res = await fetch(
      `${baseOrigin}${urlFor.post('zine_duplicates.store', { id: first.id }).url}`,
      {
        method: 'POST',
        headers,
      }
    )

    assert.equal(res.status, 422)
    const body = (await res.json()) as { code: string }
    assert.equal(body.code, 'E_ZINE_QUOTA_EXCEEDED')
    assert.equal(await Zine.countForUser(user.id), PRO_ZINES_LIMIT)
  })

  test('keeps Pro limits active for a canceled annual subscription until period end', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'pro-grace@example.com')
    await grantCanceledAnnualInGracePeriod(user)
    await seedDraftZinesForUser(user, FREE_ZINES_LIMIT, 'Grace Zine')

    const res = await fetch(`${baseOrigin}${urlFor.post('zines.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Grace Zine #11',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Grace Zine #11' })),
      }),
    })

    assert.equal(res.status, 200)
    assert.equal(await Zine.countForUser(user.id), FREE_ZINES_LIMIT + 1)
  })

  test('isolates Pro entitlements to the paying account when multiple users exist', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const proSession = await signInTestUser(baseOrigin, 'isolated-pro@example.com')
    const freeSession = await signInTestUser(baseOrigin, 'isolated-free@example.com')
    await grantProAnnual(proSession.user)
    await seedDraftZinesForUser(proSession.user, FREE_ZINES_LIMIT, 'Pro Owned')
    await seedDraftZinesForUser(freeSession.user, FREE_ZINES_LIMIT, 'Free Owned')

    const proRes = await fetch(`${baseOrigin}${urlFor.post('zines.store').url}`, {
      method: 'POST',
      headers: { ...proSession.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Pro Allowed #11',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Pro Allowed #11' })),
      }),
    })
    assert.equal(proRes.status, 200)

    const freeRes = await fetch(`${baseOrigin}${urlFor.post('zines.store').url}`, {
      method: 'POST',
      headers: { ...freeSession.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Free Blocked #11',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Free Blocked #11' })),
      }),
    })
    assert.equal(freeRes.status, 422)
    assert.equal(await Zine.countForUser(freeSession.user.id), FREE_ZINES_LIMIT)
  })

  test('enforces the 50 MiB asset quota across aggregated uploads for free users', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'free-storage@example.com')
    const seededBytes = FREE_BYTES_LIMIT - 10
    await seedAssetsSummingToBytes(user, seededBytes)

    const form = new FormData()
    form.append('file', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'dot.png')

    const res = await fetch(`${baseOrigin}${urlFor.post('zine_assets.store').url}`, {
      method: 'POST',
      headers,
      body: form,
    })

    assert.equal(res.status, 422)
    const body = (await res.json()) as { canUpgrade: boolean; code: string }
    assert.equal(body.code, 'E_ZINE_QUOTA_EXCEEDED')
    assert.isTrue(body.canUpgrade)
    assert.equal(await ZineAsset.totalBytesForUser(user.id), seededBytes)
  })

  test('allows a Pro user to upload assets past the 50 MiB free cap', async ({ assert }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'pro-storage@example.com')
    await grantProAnnual(user)
    await seedAssetsSummingToBytes(user, FREE_BYTES_LIMIT)

    const form = new FormData()
    form.append('file', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'dot.png')

    const res = await fetch(`${baseOrigin}${urlFor.post('zine_assets.store').url}`, {
      method: 'POST',
      headers,
      body: form,
    })

    assert.equal(res.status, 200)
    assert.isAbove(await ZineAsset.totalBytesForUser(user.id), FREE_BYTES_LIMIT)
  })

  test('blocks a Pro user from uploading past the 1 GiB asset cap and leaves usage unchanged', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'pro-1gb-cap@example.com')
    await grantProAnnual(user)
    const seededBytes = PRO_BYTES_LIMIT - 10
    await seedAssetsSummingToBytes(user, seededBytes)

    const form = new FormData()
    form.append('file', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'dot.png')

    const res = await fetch(`${baseOrigin}${urlFor.post('zine_assets.store').url}`, {
      method: 'POST',
      headers,
      body: form,
    })

    assert.equal(res.status, 422)
    const body = (await res.json()) as { code: string }
    assert.equal(body.code, 'E_ZINE_QUOTA_EXCEEDED')
    assert.equal(await ZineAsset.totalBytesForUser(user.id), seededBytes)
  })

  test('blocks new drafts for a lapsed Pro user above the free cap', async ({ assert }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'lapsed-block@example.com')
    await grantLapsedProAnnual(user)
    await seedDraftZinesForUser(user, FREE_ZINES_LIMIT + 1, 'Existing Zine')

    const res = await fetch(`${baseOrigin}${urlFor.post('zines.store').url}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Blocked New Zine',
        locale: 'en',
        document: JSON.stringify(createSampleZineDocument({ title: 'Blocked New Zine' })),
      }),
    })

    assert.equal(res.status, 422)
    const body = (await res.json()) as { code: string }
    assert.equal(body.code, 'E_ZINE_QUOTA_EXCEEDED')
    assert.equal(await Zine.countForUser(user.id), FREE_ZINES_LIMIT + 1)
  })

  test('allows a lapsed Pro user above the free cap to edit and persist an existing zine', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'lapsed-edit@example.com')
    await grantLapsedProAnnual(user)
    const target = await createDraftZineForUser(user, 'Original Archived Title')
    await seedDraftZinesForUser(user, FREE_ZINES_LIMIT + 1, 'Archived Zine')

    const updateRes = await fetch(
      `${baseOrigin}${urlFor.patch('zines.update', { id: target.id }).url}`,
      {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Still Editable', expectedVersion: 1 }),
      }
    )

    assert.equal(updateRes.status, 200)
    const saved = (await updateRes.json()) as { data: { title: string; version: number } }
    assert.equal(saved.data.title, 'Still Editable')
    assert.equal(saved.data.version, 2)

    await target.refresh()
    assert.equal(target.title, 'Still Editable')
  })

  test('keeps published share links readable after a Pro subscription lapses', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user } = await signInTestUser(baseOrigin, 'lapsed-reader@example.com')
    await grantLapsedProAnnual(user)
    const target = await createDraftZineForUser(user, 'Published After Lapse')
    await seedDraftZinesForUser(user, FREE_ZINES_LIMIT + 1, 'Archived Zine')

    const publication = await ZinePublication.create({
      zineId: target.id,
      userId: user.id,
      publicId: string.random(22),
      status: ZinePublicationStatus.ACTIVE,
      visibility: ZineVisibility.UNLISTED,
      title: target.title,
      authorName: user.fullName,
      locale: 'en',
      document: target.document,
      allowDownloadFanzine: false,
      publishedVersion: 1,
      publishedAt: DateTime.now(),
    })

    const readerRes = await fetch(
      `${baseOrigin}${urlFor('published_zines.show', { publicId: publication.publicId })}`,
      { headers: { Accept: 'text/html' } }
    )
    assert.equal(readerRes.status, 200)
    const readerHtml = await readerRes.text()
    assert.include(readerHtml, 'Published After Lapse')
  })

  test('allows a lapsed Pro user above the free cap to delete an existing zine', async ({
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    assert.exists(fakeDisk)
    const { user, headers } = await signInTestUser(baseOrigin, 'lapsed-delete@example.com')
    await grantLapsedProAnnual(user)
    const target = await createDraftZineForUser(user, 'Removable Zine')
    await seedDraftZinesForUser(user, FREE_ZINES_LIMIT + 1, 'Archived Zine')

    const deleteRes = await fetch(
      `${baseOrigin}${urlFor.delete('zines.destroy', { id: target.id }).url}`,
      {
        method: 'DELETE',
        headers,
        redirect: 'manual',
      }
    )
    assert.equal(deleteRes.status, 302)

    const indexRes = await fetch(
      `${baseOrigin}${urlFor('localized.zines.index', { locale: 'en' })}`,
      {
        headers: { Cookie: headers.Cookie, Accept: 'text/html' },
      }
    )
    const page = extractInertiaPageFromHtml<ZinesIndexTestProps>(await indexRes.text())
    assert.equal(page.props.quota.usedZines, FREE_ZINES_LIMIT + 1)
  })

  test('returns Free plan limits and encrypted history on the zines index page', async ({
    assert,
  }) => {
    const { headers } = await signInTestUser(baseOrigin, 'props-free@example.com')

    const res = await fetch(`${baseOrigin}${urlFor('localized.zines.index', { locale: 'en' })}`, {
      headers: { Cookie: headers.Cookie, Accept: 'text/html' },
    })

    assert.equal(res.status, 200)
    const page = extractInertiaPageFromHtml<ZinesIndexTestProps>(await res.text())
    assert.isTrue(page.encryptHistory)
    assert.equal(page.props.plan?.plan, 'free')
    assert.equal(page.props.plan?.isPro, false)
    assert.isNull(page.props.plan?.billingKind)
    assert.equal(page.props.plan?.status, 'active')
    assert.equal(page.props.plan?.cancelAtPeriodEnd, false)
    assert.isNull(page.props.plan?.currentPeriodEnd)
    assert.equal(page.props.plan?.maxZines, FREE_ZINES_LIMIT)
    assert.equal(page.props.plan?.maxBytes.raw, FREE_BYTES_LIMIT)
  })

  test('returns Pro Annual plan details on the zines index page', async ({ assert }) => {
    const { user, headers } = await signInTestUser(baseOrigin, 'props-pro@example.com')
    await grantProAnnual(user)

    const res = await fetch(`${baseOrigin}${urlFor('localized.zines.index', { locale: 'en' })}`, {
      headers: { Cookie: headers.Cookie, Accept: 'text/html' },
    })

    assert.equal(res.status, 200)
    const page = extractInertiaPageFromHtml<ZinesIndexTestProps>(await res.text())
    assert.equal(page.props.plan?.plan, 'pro')
    assert.equal(page.props.plan?.isPro, true)
    assert.equal(page.props.plan?.billingKind, 'annual')
    assert.equal(page.props.plan?.status, 'active')
    assert.equal(page.props.plan?.cancelAtPeriodEnd, false)
    assert.exists(page.props.plan?.currentPeriodEnd?.formatted)
    assert.equal(page.props.plan?.maxZines, PRO_ZINES_LIMIT)
    assert.equal(page.props.plan?.maxBytes.raw, PRO_BYTES_LIMIT)
  })

  test('returns Pro Lifetime plan details on the zines index page', async ({ assert }) => {
    const { user, headers } = await signInTestUser(baseOrigin, 'props-lifetime@example.com')
    await grantProLifetime(user)

    const res = await fetch(`${baseOrigin}${urlFor('localized.zines.index', { locale: 'en' })}`, {
      headers: { Cookie: headers.Cookie, Accept: 'text/html' },
    })

    assert.equal(res.status, 200)
    const page = extractInertiaPageFromHtml<ZinesIndexTestProps>(await res.text())
    assert.equal(page.props.plan?.plan, 'pro')
    assert.equal(page.props.plan?.isPro, true)
    assert.equal(page.props.plan?.billingKind, 'lifetime')
    assert.equal(page.props.plan?.status, 'active')
    assert.equal(page.props.plan?.cancelAtPeriodEnd, false)
    assert.isNull(page.props.plan?.currentPeriodEnd)
    assert.equal(page.props.plan?.maxZines, PRO_ZINES_LIMIT)
    assert.equal(page.props.plan?.maxBytes.raw, PRO_BYTES_LIMIT)
  })

  test('returns canceled status, flag, and period end for a canceled annual plan in grace period', async ({
    assert,
  }) => {
    const { user, headers } = await signInTestUser(baseOrigin, 'props-canceled@example.com')
    await grantCanceledAnnualInGracePeriod(user)

    const res = await fetch(`${baseOrigin}${urlFor('localized.zines.index', { locale: 'en' })}`, {
      headers: { Cookie: headers.Cookie, Accept: 'text/html' },
    })

    assert.equal(res.status, 200)
    const page = extractInertiaPageFromHtml<ZinesIndexTestProps>(await res.text())
    assert.equal(page.props.plan?.plan, 'pro')
    assert.equal(page.props.plan?.isPro, true)
    assert.equal(page.props.plan?.billingKind, 'annual')
    assert.equal(page.props.plan?.status, 'canceled')
    assert.equal(page.props.plan?.cancelAtPeriodEnd, true)
    assert.exists(page.props.plan?.currentPeriodEnd?.formatted)
    assert.equal(page.props.plan?.maxZines, PRO_ZINES_LIMIT)
    assert.equal(page.props.plan?.maxBytes.raw, PRO_BYTES_LIMIT)
  })

  test('returns expired status and Free quotas for a lapsed Pro Annual user', async ({
    assert,
  }) => {
    const { user, headers } = await signInTestUser(baseOrigin, 'props-lapsed@example.com')
    await grantLapsedProAnnual(user)

    const res = await fetch(`${baseOrigin}${urlFor('localized.zines.index', { locale: 'en' })}`, {
      headers: { Cookie: headers.Cookie, Accept: 'text/html' },
    })

    assert.equal(res.status, 200)
    const page = extractInertiaPageFromHtml<ZinesIndexTestProps>(await res.text())
    assert.equal(page.props.plan?.plan, 'free')
    assert.equal(page.props.plan?.isPro, false)
    assert.equal(page.props.plan?.status, 'expired')
    assert.equal(page.props.plan?.cancelAtPeriodEnd, false)
    assert.isNull(page.props.plan?.billingKind)
    assert.isNull(page.props.plan?.currentPeriodEnd)
    assert.equal(page.props.plan?.maxZines, FREE_ZINES_LIMIT)
    assert.equal(page.props.plan?.maxBytes.raw, FREE_BYTES_LIMIT)
  })

  test('does not expose plan billing props on public unencrypted pages', async ({ assert }) => {
    const { user, headers } = await signInTestUser(baseOrigin, 'public-privacy@example.com')
    await grantProAnnual(user)

    const authedHomeRes = await fetch(
      `${baseOrigin}${urlFor('localized.home', { locale: 'en' })}`,
      {
        headers: { Cookie: headers.Cookie, Accept: 'text/html' },
      }
    )
    assert.equal(authedHomeRes.status, 200)
    const authedHomePage = extractInertiaPageFromHtml<ZinesIndexTestProps>(
      await authedHomeRes.text()
    )
    assert.isUndefined(authedHomePage.props.plan)

    const guestHomeRes = await fetch(`${baseOrigin}${urlFor('localized.home', { locale: 'en' })}`, {
      headers: { Accept: 'text/html' },
    })
    assert.equal(guestHomeRes.status, 200)
    const guestHomePage = extractInertiaPageFromHtml<ZinesIndexTestProps>(await guestHomeRes.text())
    assert.isUndefined(guestHomePage.props.plan)
  })
})
