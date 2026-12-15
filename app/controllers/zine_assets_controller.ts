import { readFile } from 'node:fs/promises'
import string from '@adonisjs/core/helpers/string'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import ImagePayload from '#fanzine/image_payload'
import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'
import ZineAsset from '#models/zine_asset'
import ZinePolicy from '#policies/zine_policy'
import ZineAssetTransformer from '#transformers/zine_asset_transformer'
import { uploadZineAssetValidator } from '#validators/zine_asset'
import { MAX_SINGLE_ASSET_BYTES } from '#values/zine_limits'

export default class ZineAssetsController {
  async store({ auth, bouncer, i18n, request, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    await bouncer.with(ZinePolicy).authorize('create')

    const { file, uploadSession } = await request.validateUsing(uploadZineAssetValidator)
    if (!file.tmpPath) {
      throw new InvalidZinePayloadException(i18n.t('zines.errors.uploadFailed'))
    }

    const rawBytes = await readFile(file.tmpPath)
    const image = ImagePayload.fromBytes(rawBytes, {
      maxBytes: MAX_SINGLE_ASSET_BYTES,
    }).stripMetadata()

    const sha256 = image.sha256()
    const message = i18n.t('zines.errors.storageQuotaExceeded')
    const existing = await db.transaction((trx) =>
      ZineAsset.prepareUpload(user, sha256, image.byteLength(), message, trx, uploadSession)
    )
    if (existing) return serialize(ZineAssetTransformer.transform(existing))

    // Pruning or rolling back another upload of this hash must never delete this file.
    const storageKey = `zine-assets/${user.id}/${string.uuid()}.${image.extension()}`
    await drive.use().put(storageKey, image.bytes(), {
      contentType: image.mimeType(),
      visibility: 'private',
    })

    const dims = image.dimensions()
    const { asset, created } = await db.transaction(async (trx) => {
      const discardUpload = async () => {
        try {
          await drive.use().delete(storageKey)
        } catch (error) {
          logger.error(
            { err: error, key: storageKey },
            'failed to discard unused zine asset upload'
          )
        }
      }
      trx.after('rollback', discardUpload)

      const duplicate = await ZineAsset.prepareUpload(
        user,
        sha256,
        image.byteLength(),
        message,
        trx,
        uploadSession
      )
      if (duplicate) {
        trx.after('commit', discardUpload)
        return { asset: duplicate, created: false }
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
      await createdAsset.reserve(trx, uploadSession)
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
