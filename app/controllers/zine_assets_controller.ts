import { readFile } from 'node:fs/promises'
import { DateTime } from 'luxon'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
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
import { MAX_SINGLE_ASSET_BYTES } from '#values/zine_limits'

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

    const [usedBytes, limits] = await Promise.all([
      ZineAsset.totalBytesForUser(user.id),
      user.limits(),
    ])
    if (usedBytes + image.byteLength() > limits.maxAssetBytes) {
      throw new ZineQuotaExceededException(
        i18n.t('zines.errors.storageQuotaExceeded'),
        !limits.isPro
      )
    }

    const storageKey = `zine-assets/${user.id}/${sha256}.${image.extension()}`
    await drive.use().put(storageKey, image.bytes(), {
      contentType: image.mimeType(),
      visibility: 'private',
    })

    const dims = image.dimensions()
    const { asset, created } = await db.transaction(async (trx) => {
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
        return { asset: existingInTrx, created: false }
      }

      const [currentBytes, trxLimits] = await Promise.all([
        ZineAsset.totalBytesForUser(user.id, trx),
        user.limits(trx),
      ])
      if (currentBytes + image.byteLength() > trxLimits.maxAssetBytes) {
        throw new ZineQuotaExceededException(
          i18n.t('zines.errors.storageQuotaExceeded'),
          !trxLimits.isPro
        )
      }

      const createdAsset = await ZineAsset.create(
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
      return { asset: createdAsset, created: true }
    })

    if (created) {
      const posthog = await app.container.make('posthog')
      if (posthog) {
        posthog.capture({
          distinctId: String(user.id),
          event: 'zine_cloud_asset_uploaded',
          properties: {
            app: 'fanzines',
            surface: 'server',
            mime_type: asset.mimeType,
            bytes: asset.bytes,
          },
        })
      }
    }

    return serialize(ZineAssetTransformer.transform(asset))
  }
}
