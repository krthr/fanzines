import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import ImagePayload from '#fanzine/image_payload'
import ZineImage from '#fanzine/zine_image'
import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'
import ZineAsset from '#models/zine_asset'
import ZinePolicy from '#policies/zine_policy'
import ZineAssetTransformer from '#transformers/zine_asset_transformer'
import { uploadZineAssetValidator } from '#validators/zine_asset'

export default class ZineAssetsController {
  async store({ auth, bouncer, i18n, request, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    // flow-allow authorization.md: the create policy needs the validated account ID to reject a switched session.
    const { file, uploadSession, expectedUserId } =
      await request.validateUsing(uploadZineAssetValidator)
    await bouncer.with(ZinePolicy).authorize('create', expectedUserId)
    if (!file.tmpPath) {
      throw new InvalidZinePayloadException(i18n.t('zines.errors.uploadFailed'))
    }

    const image = await ImagePayload.fromAssetFile(file.tmpPath)
    const sha256 = image.sha256()
    const message = i18n.t('zines.errors.storageQuotaExceeded')
    const existing = await ZineAsset.writeTransaction((trx) =>
      ZineAsset.prepareUpload(user, sha256, image.byteLength(), message, trx, uploadSession)
    )
    if (existing) return serialize(ZineAssetTransformer.transform(existing))

    // Pruning or rolling back another upload of this hash must never delete this file.
    const uploaded = await ZineImage.forAsset(user.id, image).store(image)
    const storageKey = uploaded.key
    const discardUpload = () => uploaded.deleteQuietly('failed to discard unused zine asset upload')

    const dims = image.dimensions()
    let result: { asset: ZineAsset; created: boolean }
    try {
      result = await ZineAsset.writeTransaction(async (trx) => {
        const duplicate = await ZineAsset.prepareUpload(
          user,
          sha256,
          image.byteLength(),
          message,
          trx,
          uploadSession
        )
        if (duplicate) {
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
    } catch (error) {
      await discardUpload()
      throw error
    }

    const { asset, created } = result
    if (!created) {
      await discardUpload()
    }

    if (created) {
      const posthog = await app.container.make('posthog')
      posthog?.capture({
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

    return serialize(ZineAssetTransformer.transform(asset))
  }
}
