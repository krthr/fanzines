import { DateTime } from 'luxon'
import string from '@adonisjs/core/helpers/string'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import i18nManager from '@adonisjs/i18n/services/main'
import db from '@adonisjs/lucid/services/db'
import FanzineDocument from '#fanzine/fanzine_document'
import ImagePayload from '#fanzine/image_payload'
import ZineImage from '#fanzine/zine_image'
import ZineConflictException from '#exceptions/zine_conflict_exception'
import ZineQuotaExceededException from '#exceptions/zine_quota_exceeded_exception'
import UserEntitlement from '#models/user_entitlement'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import ZinePolicy from '#policies/zine_policy'
import LibraryQuotaTransformer from '#transformers/library_quota_transformer'
import UserPlanTransformer from '#transformers/user_plan_transformer'
import ZineTransformer from '#transformers/zine_transformer'
import {
  createZineValidator,
  deleteZineValidator,
  listZinesValidator,
  updateZineValidator,
} from '#validators/zine'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'

export default class ZinesController {
  async index({ auth, inertia, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const filters = await request.validateUsing(listZinesValidator)

    response.header('X-Robots-Tag', 'noindex, nofollow')
    response.header('Cache-Control', 'private, no-store')
    inertia.encryptHistory()

    return inertia.render('zines/index', {
      lifetimeUpgrade: (): { notice: string | null; price: string } | null => {
        if (!filters.upgradeId) return null
        const upgrade = session.get('lifetimeUpgrade')
        if (upgrade?.userId !== user.id || upgrade.upgradeId !== filters.upgradeId) return null
        session.forget('lifetimeUpgrade')
        return { notice: upgrade.notice, price: upgrade.price }
      },
      zines: async () => {
        const paginator = await user
          .related('zines')
          .query()
          .preload('publication')
          .orderBy('updated_at', 'desc')
          .orderBy('id', 'desc')
          .paginate(filters.page ?? 1, filters.perPage ?? 18)

        return ZineTransformer.paginate(paginator.all(), paginator.getMeta()).useVariant(
          'forLibrary'
        )
      },
      plan: async () => {
        const entitlement =
          (await UserEntitlement.forUser(user.id)) ?? UserEntitlement.defaultFreeFor(user.id)
        return UserPlanTransformer.transform(entitlement)
      },
      quota: async () => {
        const [usedZines, usedBytes, storage] = await Promise.all([
          Zine.countForUser(user.id),
          ZineAsset.totalBytesForUser(user.id),
          ZineAsset.storageForUser(user.id),
        ])
        return LibraryQuotaTransformer.transform({ usedZines, usedBytes, storage })
      },
    })
  }

  async edit({ auth, bouncer, inertia, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user
      .related('zines')
      .query()
      .where('id', params.id)
      .preload('publication')
      .firstOrFail()

    await bouncer.with(ZinePolicy).authorize('view', zine)

    response.header('X-Robots-Tag', 'noindex, nofollow')
    response.header('Cache-Control', 'private, no-store')
    inertia.encryptHistory()

    return inertia.render('editor', {
      zine: async () => {
        const urls = await ZineAsset.signedUrlsFor(zine)
        return ZineTransformer.transform(zine, urls).useVariant('forEditor')
      },
    })
  }

  async store({ auth, bouncer, i18n, request, response, serialize, session }: HttpContext) {
    const user = auth.getUserOrFail()
    await bouncer.with(ZinePolicy).authorize('create')

    const payload = await request.validateUsing(createZineValidator)
    const [currentCount, limits] = await Promise.all([Zine.countForUser(user.id), user.limits()])
    if (currentCount >= limits.maxZines) {
      throw new ZineQuotaExceededException(
        i18n.t('zines.errors.maxZinesReached', { max: limits.maxZines }),
        !limits.isPro
      )
    }

    let parsed =
      payload.title !== undefined
        ? payload.document.withTitle(payload.title ?? '')
        : payload.document

    let uploadedCover: ZineImage | null = null
    if (payload.cover?.tmpPath) {
      const cover = await ImagePayload.fromCoverFile(payload.cover.tmpPath)
      const key = `zine-covers/${user.id}/${string.uuid()}.${cover.extension()}`
      uploadedCover = await new ZineImage(key, cover.mimeType()).store(cover)
    }

    const zine = await db.transaction(async (trx) => {
      if (uploadedCover) {
        const coverToClean = uploadedCover
        trx.after('rollback', () =>
          coverToClean.deleteQuietly('failed to rollback zine cover upload')
        )
      }

      const trxLimits = await user.limits(trx)
      if ((await Zine.countForUser(user.id, trx)) >= trxLimits.maxZines) {
        throw new ZineQuotaExceededException(
          i18n.t('zines.errors.maxZinesReached', { max: trxLimits.maxZines }),
          !trxLimits.isPro
        )
      }

      const { verified, reactivated } = await ZineAsset.verifyDocument(
        user,
        parsed,
        trx,
        payload.uploadSession
      )
      parsed = verified
      if (reactivated) {
        await ZineAsset.checkSpace(user, 0, i18n.t('zines.errors.storageQuotaExceeded'), trx)
      }

      const docValue = parsed.toValue()
      return Zine.create(
        {
          userId: user.id,
          title: parsed.title(),
          format: docValue.format,
          paperSize: docValue.paperSize,
          locale: payload.locale ?? parsed.locale(),
          schemaVersion: docValue.schemaVersion,
          version: 1,
          document: docValue,
          elementCount: parsed.elementCount(),
          filledPageCount: parsed.filledPageCount(),
          coverKey: uploadedCover?.key ?? null,
        },
        { client: trx }
      )
    })

    const posthog = await app.container.make('posthog')
    posthog?.capture({
      distinctId: String(user.id),
      event: 'zine_cloud_created',
      properties: {
        app: 'fanzines',
        surface: 'server',
        format: zine.format,
        paper_size: zine.paperSize,
        locale: zine.locale,
        element_count: zine.elementCount,
        filled_page_count: zine.filledPageCount,
        has_cover: Boolean(zine.coverKey),
      },
    })

    if (!request.header('x-inertia') && request.accepts(['html', 'json']) === 'json') {
      return serialize(ZineTransformer.transform(zine).useVariant('forSaveResult'))
    }

    session.flash('success', i18n.t('zines.flash.created'))
    const locale: AppLocale =
      i18n.locale in LOCALE_BY_CODE ? (i18n.locale as AppLocale) : DEFAULT_LOCALE
    return locale === DEFAULT_LOCALE
      ? response.redirect().toRoute('zines.edit', { id: zine.id })
      : response.redirect().toRoute('localized.zines.edit', { locale, id: zine.id })
  }

  async update({
    auth,
    bouncer,
    i18n,
    params,
    request,
    response,
    serialize,
    session,
  }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user
      .related('zines')
      .query()
      .where('id', params.id)
      .preload('publication')
      .firstOrFail()

    await bouncer.with(ZinePolicy).authorize('update', zine)

    const payload = await request.validateUsing(updateZineValidator)
    const activeI18n = payload.uiLocale ? i18nManager.locale(payload.uiLocale) : i18n

    if (payload.expectedVersion !== undefined && payload.expectedVersion !== zine.version) {
      throw new ZineConflictException(zine.version, zine.updatedAt.toISO()!)
    }

    let parsed = payload.document ?? FanzineDocument.parse(zine.document)
    if (payload.title !== undefined) parsed = parsed.withTitle(payload.title ?? '')

    const previousCoverKey = zine.coverKey
    let uploadedCover: ZineImage | null = null
    if (payload.cover?.tmpPath) {
      const cover = await ImagePayload.fromCoverFile(payload.cover.tmpPath)
      const key = `zine-covers/${user.id}/${string.uuid()}.${cover.extension()}`
      uploadedCover = await new ZineImage(key, cover.mimeType()).store(cover)
    }

    const nextCoverKey = uploadedCover?.key ?? previousCoverKey
    const expectedVersion = payload.expectedVersion ?? zine.version
    const nextVersion = expectedVersion + 1
    const now = DateTime.now()

    await db.transaction(async (trx) => {
      if (uploadedCover) {
        const coverToClean = uploadedCover
        trx.after('rollback', () =>
          coverToClean.deleteQuietly('failed to rollback zine cover update')
        )
      }

      const { verified, reactivated } = await ZineAsset.verifyDocument(
        user,
        parsed,
        trx,
        payload.uploadSession,
        zine.document
      )
      parsed = verified

      const updatedRows = await trx
        .from('zines')
        .where('id', zine.id)
        .where('user_id', user.id)
        .where('version', expectedVersion)
        .update({
          title: parsed.title(),
          locale: payload.locale !== undefined ? payload.locale : zine.locale,
          version: nextVersion,
          document: parsed.toJson(),
          element_count: parsed.elementCount(),
          filled_page_count: parsed.filledPageCount(),
          cover_key: nextCoverKey,
          updated_at: now.toSQL(),
        })

      const affected = Number(Array.isArray(updatedRows) ? (updatedRows[0] ?? 0) : updatedRows)
      if (affected === 0) {
        const latest = await Zine.query({ client: trx })
          .where('id', zine.id)
          .where('userId', user.id)
          .firstOrFail()
        throw new ZineConflictException(latest.version, latest.updatedAt.toISO()!)
      }

      const removed = Object.keys(zine.document.assets).filter(
        (hash) => !Object.hasOwn(parsed.toValue().assets, hash)
      )
      await ZineAsset.releaseUnused(user.id, removed, trx)
      // An undo can replace an exclusive image at the cap. Charge only the final document.
      if (reactivated) {
        await ZineAsset.checkSpace(user, 0, activeI18n.t('zines.errors.storageQuotaExceeded'), trx)
      }

      if (uploadedCover && previousCoverKey && previousCoverKey !== uploadedCover.key) {
        trx.after('commit', () =>
          new ZineImage(previousCoverKey).deleteQuietly('failed to delete old zine cover')
        )
      }
    })

    Object.assign(zine, {
      title: parsed.title(),
      version: nextVersion,
      elementCount: parsed.elementCount(),
      filledPageCount: parsed.filledPageCount(),
      coverKey: nextCoverKey,
      updatedAt: now,
    })

    if (!request.header('x-inertia') && request.accepts(['html', 'json']) === 'json') {
      return serialize(ZineTransformer.transform(zine).useVariant('forSaveResult'))
    }

    session.flash('success', activeI18n.t('zines.flash.renamed'))
    return response.redirect().back()
  }

  async destroy({ auth, bouncer, params, request, response, session }: HttpContext) {
    const { locale = DEFAULT_LOCALE } = await request.validateUsing(deleteZineValidator)
    const user = auth.getUserOrFail()
    const zine = await db.transaction(async (trx) => {
      const current = await Zine.query({ client: trx })
        .where('userId', user.id)
        .where('id', params.id)
        .preload('publication')
        .firstOrFail()
      await bouncer.with(ZinePolicy).authorize('delete', current)

      const keysToDelete = [
        current.coverKey,
        current.publication?.coverKey,
        current.publication?.ogImageKey,
      ].filter((key): key is string => Boolean(key))

      const hashes = [
        ...Object.keys(current.document.assets),
        ...Object.keys(current.publication?.document.assets ?? {}),
      ]
      await current.delete()
      await ZineAsset.releaseUnused(user.id, hashes, trx)

      if (keysToDelete.length > 0) {
        trx.after('commit', async () => {
          await Promise.all(
            keysToDelete.map((key) =>
              new ZineImage(key).deleteQuietly('failed to delete zine cover after destroy')
            )
          )
        })
      }
      return current
    })

    const posthog = await app.container.make('posthog')
    posthog?.capture({
      distinctId: String(user.id),
      event: 'zine_cloud_deleted',
      properties: {
        app: 'fanzines',
        surface: 'server',
        format: zine.format,
        paper_size: zine.paperSize,
        was_published: Boolean(zine.publication?.isPubliclyReadable()),
      },
    })

    session.flash('success', i18nManager.locale(locale).t('zines.flash.deleted'))
    return locale === DEFAULT_LOCALE
      ? response.redirect().toRoute('zines.index')
      : response.redirect().toRoute('localized.zines.index', { locale })
  }
}
