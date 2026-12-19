import type { I18n } from '@adonisjs/i18n'
import type User from '#models/user'
import type { ImageUpload } from '#validators/zine_asset'
import drive from '@adonisjs/drive/services/main'
import type ImagePayload from '#fanzine/image_payload'
import ZineImage from '#fanzine/zine_image'
import ZineAsset from '#models/zine_asset'
import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'

export default class ZineUploadService {
  async reserve(user: User, image: ImagePayload, payload: ImageUpload, i18n: I18n) {
    // Hash the canonical bytes before obtaining SQLite's write lock.
    image.sha256()
    const message = i18n.t('zines.errors.storageQuotaExceeded')
    const existing = await ZineAsset.writeTransaction((trx) =>
      ZineAsset.reserveUpload(user, image, payload, message, trx)
    )
    if (existing) {
      if (existing.key && !(await drive.use().exists(existing.key))) {
        await new ZineImage(existing.key, image.mimeType()).store(image)
      }
      return existing
    }

    // Pruning or rolling back another upload of this hash must never delete this file.
    const uploaded = await ZineImage.forAsset(user.id, image).store(image)
    const discardUpload = () => uploaded.deleteQuietly('failed to discard unused zine asset upload')

    let result
    try {
      result = await ZineAsset.writeTransaction(async (trx) => {
        const reserved = await ZineAsset.reserveUpload(user, image, payload, message, trx, uploaded)
        if (!reserved) throw new InvalidZinePayloadException(i18n.t('zines.errors.uploadFailed'))
        return reserved
      })
    } catch (error) {
      await discardUpload()
      throw error
    }

    if (!result.created) {
      await discardUpload()
    }

    return result
  }
}
