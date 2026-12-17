import type { HttpContext } from '@adonisjs/core/http'
import ZineImage from '#fanzine/zine_image'
import ZineAsset from '#models/zine_asset'
import ZinePublication from '#models/zine_publication'
import ZinePolicy from '#policies/zine_policy'

export default class PublishedZineAssetsController {
  async show({ bouncer, params, response }: HttpContext) {
    // Global touch: public reader asset lookup by publicId, gated by ZinePolicy.viewPublished
    // and restricted strictly to assets referenced in the published snapshot document.
    const publication = await ZinePublication.query()
      .where('publicId', params.publicId)
      .firstOrFail()

    const canView = await bouncer.with(ZinePolicy).allows('viewPublished', publication)
    if (!canView) {
      return response.status(publication.isTakenDown() ? 410 : 404)
    }

    if (!publication.referencesAsset(params.sha256)) {
      return response.status(404)
    }

    const asset = await ZineAsset.query()
      .where('userId', publication.userId)
      .where('sha256', params.sha256)
      .firstOrFail()

    return new ZineImage(asset.storageKey, asset.mimeType).serveAsset(
      response,
      publication.isPubliclyReadable() ? 'public, max-age=31536000, immutable' : 'private, no-store'
    )
  }
}
