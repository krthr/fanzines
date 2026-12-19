import type { HttpContext } from '@adonisjs/core/http'
import drive from '@adonisjs/drive/services/main'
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
    const { file, uploadSession, expectedUserId, zineId } =
      await request.validateUsing(uploadZineAssetValidator)
    await bouncer.with(ZinePolicy).authorize('create', expectedUserId)
    if (zineId) {
      const zine = await user.related('zines').query().where('id', zineId).firstOrFail()
      await bouncer.with(ZinePolicy).authorize('update', zine)
    }
    if (!file.tmpPath) {
      throw new InvalidZinePayloadException(i18n.t('zines.errors.uploadFailed'))
    }

    const image = await ImagePayload.fromAssetFile(file.tmpPath)
    const message = i18n.t('zines.errors.storageQuotaExceeded')
    const existing = await ZineAsset.writeTransaction((trx) =>
      ZineAsset.reserveUpload(user, image, uploadSession, zineId, message, trx)
    )
    if (existing) {
      if (!(await drive.use().exists(existing.key))) {
        await new ZineImage(existing.key, image.mimeType()).store(image)
      }
      return serialize(ZineAssetTransformer.transform(existing.asset))
    }

    // Pruning or rolling back another upload of this hash must never delete this file.
    const uploaded = await ZineImage.forAsset(user.id, image).store(image)
    const discardUpload = () => uploaded.deleteQuietly('failed to discard unused zine asset upload')

    let result: { asset: ZineAsset; created: boolean }
    try {
      result = await ZineAsset.writeTransaction(async (trx) => {
        const reserved = await ZineAsset.reserveUpload(
          user,
          image,
          uploadSession,
          zineId,
          message,
          trx,
          uploaded
        )
        if (!reserved) throw new InvalidZinePayloadException(i18n.t('zines.errors.uploadFailed'))
        return reserved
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
