import { readFile } from 'node:fs/promises'
import { DateTime } from 'luxon'
import string from '@adonisjs/core/helpers/string'
import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import FanzineDocument from '#fanzine/fanzine_document'
import ImagePayload from '#fanzine/image_payload'
import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'
import ZineConflictException from '#exceptions/zine_conflict_exception'
import ZineQuotaExceededException from '#exceptions/zine_quota_exceeded_exception'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import ZinePolicy from '#policies/zine_policy'
import ZineTransformer from '#transformers/zine_transformer'
import { createZineValidator, listZinesValidator, updateZineValidator } from '#validators/zine'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'
import {
  ALLOWED_COVER_MIME_TYPES,
  MAX_ASSET_BYTES_PER_USER,
  MAX_COVER_BYTES,
  MAX_COVER_EDGE_PX,
  MAX_ZINES_PER_USER,
} from '#values/zine_limits'

export default class ZinesController {
  async index({ auth, inertia, request }: HttpContext) {
    const user = auth.getUserOrFail()
    const filters = await request.validateUsing(listZinesValidator)
    const page = filters.page ?? 1
    const perPage = filters.perPage ?? 18

    return inertia.render('zines/index', {
      zines: async () => {
        const paginator = await user
          .related('zines')
          .query()
          .preload('publication')
          .orderBy('updated_at', 'desc')
          .orderBy('id', 'desc')
          .paginate(page, perPage)

        return ZineTransformer.paginate(paginator.all(), paginator.getMeta())
      },
      quota: async () => {
        const [countRow, usedBytes] = await Promise.all([
          user.related('zines').query().count('* as total').first(),
          ZineAsset.totalBytesForUser(user.id),
        ])
        const usedZines = Number(countRow?.$extras.total ?? 0)

        return {
          usedZines,
          maxZines: MAX_ZINES_PER_USER,
          usedBytes: {
            raw: usedBytes,
            formatted: string.bytes.format(usedBytes) ?? '0 B',
          },
          maxBytes: {
            raw: MAX_ASSET_BYTES_PER_USER,
            formatted: string.bytes.format(MAX_ASSET_BYTES_PER_USER) ?? '150 MB',
          },
        }
      },
    })
  }

  async edit({ auth, bouncer, inertia, params }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user
      .related('zines')
      .query()
      .where('id', params.id)
      .preload('assets')
      .preload('publication')
      .firstOrFail()

    await bouncer.with(ZinePolicy).authorize('view', zine)

    return inertia.render('editor', {
      zine: () => ZineTransformer.transform(zine).useVariant('forEditor'),
    })
  }

  async store({ auth, bouncer, i18n, request, response, serialize, session }: HttpContext) {
    const user = auth.getUserOrFail()
    await bouncer.with(ZinePolicy).authorize('create')

    const payload = await request.validateUsing(createZineValidator)

    const countRow = await user.related('zines').query().count('* as total').first()
    const currentCount = Number(countRow?.$extras.total ?? 0)
    if (currentCount >= MAX_ZINES_PER_USER) {
      throw new ZineQuotaExceededException(
        i18n.t('zines.errors.maxZinesReached', { max: MAX_ZINES_PER_USER })
      )
    }

    let parsed = FanzineDocument.parse(payload.document)
    if (payload.title !== undefined) {
      parsed = parsed.withTitle(payload.title ?? '')
    }

    const referencedIds = parsed.referencedAssetIds()
    const ownedAssets =
      referencedIds.length > 0
        ? await user
            .related('zineAssets')
            .query()
            .whereIn('sha256', [...referencedIds])
        : []

    if (ownedAssets.length !== referencedIds.length) {
      throw new InvalidZinePayloadException('One or more referenced image assets do not exist')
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

      if (ownedAssets.length > 0) {
        await created.related('assets').sync(ownedAssets.map((asset) => asset.id))
      }

      return created
    })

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

    if (payload.expectedVersion !== undefined && payload.expectedVersion !== zine.version) {
      throw new ZineConflictException(zine.version, zine.updatedAt.toISO()!)
    }

    let parsed =
      payload.document !== undefined
        ? FanzineDocument.parse(payload.document)
        : FanzineDocument.parse(zine.document)

    if (payload.title !== undefined) {
      parsed = parsed.withTitle(payload.title ?? '')
    }

    const referencedIds = parsed.referencedAssetIds()
    const ownedAssets =
      referencedIds.length > 0
        ? await user
            .related('zineAssets')
            .query()
            .whereIn('sha256', [...referencedIds])
        : []

    if (ownedAssets.length !== referencedIds.length) {
      throw new InvalidZinePayloadException('One or more referenced image assets do not exist')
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

      const boundZine = await Zine.query({ client: trx })
        .where('id', zine.id)
        .where('userId', user.id)
        .firstOrFail()

      await boundZine.related('assets').sync(ownedAssets.map((asset) => asset.id))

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

    session.flash('success', i18n.t('zines.flash.renamed'))
    return response.redirect().back()
  }

  async destroy({ auth, bouncer, i18n, params, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user
      .related('zines')
      .query()
      .where('id', params.id)
      .preload('publication')
      .firstOrFail()

    await bouncer.with(ZinePolicy).authorize('delete', zine)

    const keysToDelete = [
      zine.coverKey,
      zine.publication?.coverKey ?? null,
      zine.publication?.ogImageKey ?? null,
    ].filter((key): key is string => Boolean(key))

    await db.transaction(async (trx) => {
      zine.useTransaction(trx)
      await zine.delete()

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
    })

    session.flash('success', i18n.t('zines.flash.deleted'))
    const locale: AppLocale =
      i18n.locale in LOCALE_BY_CODE ? (i18n.locale as AppLocale) : DEFAULT_LOCALE
    if (locale === DEFAULT_LOCALE) {
      return response.redirect().toRoute('zines.index')
    }
    return response.redirect().toRoute('localized.zines.index', { locale })
  }
}
