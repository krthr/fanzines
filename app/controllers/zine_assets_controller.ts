import { readFile } from 'node:fs/promises'
import { DateTime } from 'luxon'
import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import ImagePayload from '#fanzine/image_payload'
import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'
import ZineQuotaExceededException from '#exceptions/zine_quota_exceeded_exception'
import ZineAsset from '#models/zine_asset'
import ZinePolicy from '#policies/zine_policy'
import ZineAssetTransformer from '#transformers/zine_asset_transformer'
import { uploadZineAssetValidator } from '#validators/zine_asset'
import { MAX_ASSET_BYTES_PER_USER, MAX_SINGLE_ASSET_BYTES } from '#values/zine_limits'

export default class ZineAssetsController {
  async store({ auth, bouncer, i18n, request, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    await bouncer.with(ZinePolicy).authorize('create')

    const { file } = await request.validateUsing(uploadZineAssetValidator)
    if (!file.tmpPath) {
      throw new InvalidZinePayloadException(i18n.t('zines.errors.uploadFailed'))
    }

    const rawBytes = await readFile(file.tmpPath)
    const image = ImagePayload.fromBytes(rawBytes, {
      maxBytes: MAX_SINGLE_ASSET_BYTES,
    }).stripMetadata()

    const sha256 = image.sha256()
    const existing = await user.related('zineAssets').query().where('sha256', sha256).first()
    if (existing) {
      existing.createdAt = DateTime.now()
      await existing.save()
      return serialize(ZineAssetTransformer.transform(existing))
    }

    const usedBytes = await ZineAsset.totalBytesForUser(user.id)
    if (usedBytes + image.byteLength() > MAX_ASSET_BYTES_PER_USER) {
      throw new ZineQuotaExceededException(i18n.t('zines.errors.storageQuotaExceeded'))
    }

    const storageKey = `zine-assets/${user.id}/${sha256}.${image.extension()}`
    await drive.use().put(storageKey, image.bytes(), {
      contentType: image.mimeType(),
      visibility: 'private',
    })

    const dims = image.dimensions()
    const asset = await db.transaction(async (trx) => {
      trx.after('rollback', async () => {
        try {
          await drive.use().delete(storageKey)
        } catch (error) {
          logger.error({ err: error, key: storageKey }, 'failed to rollback zine asset upload')
        }
      })

      const existingInTrx = await ZineAsset.query({ client: trx })
        .where('userId', user.id)
        .where('sha256', sha256)
        .first()
      if (existingInTrx) {
        existingInTrx.useTransaction(trx)
        existingInTrx.createdAt = DateTime.now()
        await existingInTrx.save()
        return existingInTrx
      }

      const currentBytes = await ZineAsset.totalBytesForUser(user.id, trx)
      if (currentBytes + image.byteLength() > MAX_ASSET_BYTES_PER_USER) {
        throw new ZineQuotaExceededException(i18n.t('zines.errors.storageQuotaExceeded'))
      }

      return ZineAsset.create(
        {
          userId: user.id,
          sha256,
          storageKey,
          mimeType: image.mimeType(),
          bytes: image.byteLength(),
          naturalWidth: dims?.width ?? null,
          naturalHeight: dims?.height ?? null,
        },
        { client: trx }
      )
    })

    return serialize(ZineAssetTransformer.transform(asset))
  }

  async show({ auth, bouncer, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user.related('zines').query().where('id', params.zine_id).firstOrFail()

    await bouncer.with(ZinePolicy).authorize('view', zine)

    if (!zine.referencesAsset(params.sha256)) {
      return response.notFound()
    }

    const asset = await user
      .related('zineAssets')
      .query()
      .where('sha256', params.sha256)
      .firstOrFail()

    const stream = await drive.use().getStream(asset.storageKey)
    response.header('Content-Type', asset.mimeType)
    response.header('Cache-Control', 'private, max-age=31536000, immutable')
    response.header('X-Content-Type-Options', 'nosniff')
    response.header('Content-Security-Policy', "default-src 'none'; sandbox")
    response.header('Cross-Origin-Resource-Policy', 'same-origin')
    return response.stream(stream)
  }
}
