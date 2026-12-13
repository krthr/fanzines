import { readFile } from 'node:fs/promises'
import { DateTime } from 'luxon'
import string from '@adonisjs/core/helpers/string'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import i18nManager from '@adonisjs/i18n/services/main'
import logger from '@adonisjs/core/services/logger'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import FanzineDocument from '#fanzine/fanzine_document'
import ImagePayload from '#fanzine/image_payload'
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
import { ALLOWED_COVER_MIME_TYPES, MAX_COVER_BYTES, MAX_COVER_EDGE_PX } from '#values/zine_limits'

export default class ZinesController {
  async index({ auth, inertia, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const filters = await request.validateUsing(listZinesValidator)
    const page = filters.page ?? 1
    const perPage = filters.perPage ?? 18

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
          .paginate(page, perPage)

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

    let parsed = payload.document
    if (payload.title !== undefined) {
      parsed = parsed.withTitle(payload.title ?? '')
    }

    let coverKey: string | null = null
    if (payload.cover?.tmpPath) {
      const rawCover = await readFile(payload.cover.tmpPath)
      const cover = ImagePayload.fromBytes(rawCover, {
        maxBytes: MAX_COVER_BYTES,
        allowedMimeTypes: ALLOWED_COVER_MIME_TYPES,
        maxEdgePx: MAX_COVER_EDGE_PX,
      }).stripMetadata()

      coverKey = `zine-covers/${user.id}/${string.uuid()}.${cover.extension()}`
      await drive.use().put(coverKey, cover.bytes(), {
        contentType: cover.mimeType(),
        visibility: 'private',
      })
    }

    const zine = await db.transaction(async (trx) => {
      if (coverKey) {
        const keyToClean = coverKey
        trx.after('rollback', async () => {
          try {
            await drive.use().delete(keyToClean)
          } catch (error) {
            logger.error({ err: error, key: keyToClean }, 'failed to rollback zine cover upload')
          }
        })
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
      const created = await Zine.create(
        {
          userId: user.id,
          title: parsed.title(),
          format: parsed.toValue().format,
          paperSize: parsed.toValue().paperSize,
          locale: payload.locale ?? parsed.locale(),
          schemaVersion: parsed.toValue().schemaVersion,
          version: 1,
          document: parsed.toValue(),
          elementCount: parsed.elementCount(),
          filledPageCount: parsed.filledPageCount(),
          coverKey,
        },
        { client: trx }
      )

      return created
    })

    const posthog = await app.container.make('posthog')
    if (posthog) {
      posthog.capture({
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
    }

    if (!request.header('x-inertia') && request.accepts(['html', 'json']) === 'json') {
      return serialize(ZineTransformer.transform(zine).useVariant('forSaveResult'))
    }

    session.flash('success', i18n.t('zines.flash.created'))
    const locale: AppLocale =
      i18n.locale in LOCALE_BY_CODE ? (i18n.locale as AppLocale) : DEFAULT_LOCALE
    if (locale === DEFAULT_LOCALE) {
      return response.redirect().toRoute('zines.edit', { id: zine.id })
    }
    return response.redirect().toRoute('localized.zines.edit', { locale, id: zine.id })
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

    if (payload.title !== undefined) {
      parsed = parsed.withTitle(payload.title ?? '')
    }

    const previousCoverKey = zine.coverKey
    let nextCoverKey = previousCoverKey
    let uploadedNewCoverKey: string | null = null

    if (payload.cover?.tmpPath) {
      const rawCover = await readFile(payload.cover.tmpPath)
      const cover = ImagePayload.fromBytes(rawCover, {
        maxBytes: MAX_COVER_BYTES,
        allowedMimeTypes: ALLOWED_COVER_MIME_TYPES,
        maxEdgePx: MAX_COVER_EDGE_PX,
      }).stripMetadata()

      uploadedNewCoverKey = `zine-covers/${user.id}/${string.uuid()}.${cover.extension()}`
      await drive.use().put(uploadedNewCoverKey, cover.bytes(), {
        contentType: cover.mimeType(),
        visibility: 'private',
      })
      nextCoverKey = uploadedNewCoverKey
    }

    const expectedVersion = payload.expectedVersion ?? zine.version
    const nextVersion = expectedVersion + 1
    const now = DateTime.now()

    await db.transaction(async (trx) => {
      if (uploadedNewCoverKey) {
        const keyToClean = uploadedNewCoverKey
        trx.after('rollback', async () => {
          try {
            await drive.use().delete(keyToClean)
          } catch (error) {
            logger.error({ err: error, key: keyToClean }, 'failed to rollback zine cover update')
          }
        })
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

      const affectedCount = Array.isArray(updatedRows)
        ? Number(updatedRows[0] ?? 0)
        : Number(updatedRows)
      if (affectedCount === 0) {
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

      if (uploadedNewCoverKey && previousCoverKey && previousCoverKey !== uploadedNewCoverKey) {
        trx.after('commit', async () => {
          try {
            await drive.use().delete(previousCoverKey)
          } catch (error) {
            logger.error({ err: error, key: previousCoverKey }, 'failed to delete old zine cover')
          }
        })
      }
    })

    zine.title = parsed.title()
    zine.version = nextVersion
    zine.elementCount = parsed.elementCount()
    zine.filledPageCount = parsed.filledPageCount()
    zine.coverKey = nextCoverKey
    zine.updatedAt = now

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
        current.publication?.coverKey ?? null,
        current.publication?.ogImageKey ?? null,
      ].filter((key): key is string => Boolean(key))

      const hashes = [
        ...Object.keys(current.document.assets),
        ...Object.keys(current.publication?.document.assets ?? {}),
      ]
      await current.delete()
      await ZineAsset.releaseUnused(user.id, hashes, trx)

      if (keysToDelete.length > 0) {
        trx.after('commit', async () => {
          const disk = drive.use()
          for (const key of keysToDelete) {
            try {
              await disk.delete(key)
            } catch (error) {
              logger.error({ err: error, key }, 'failed to delete zine cover after destroy')
            }
          }
        })
      }
      return current
    })

    const posthog = await app.container.make('posthog')
    if (posthog) {
      posthog.capture({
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
    }

    session.flash('success', i18nManager.locale(locale).t('zines.flash.deleted'))
    if (locale === DEFAULT_LOCALE) {
      return response.redirect().toRoute('zines.index')
    }
    return response.redirect().toRoute('localized.zines.index', { locale })
  }
}
