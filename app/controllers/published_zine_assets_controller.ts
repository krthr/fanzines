import type { HttpContext } from '@adonisjs/core/http'
import drive from '@adonisjs/drive/services/main'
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

    const stream = await drive.use().getStream(asset.storageKey)
    response.header('Content-Type', asset.mimeType)
    response.header(
      'Cache-Control',
      publication.isPubliclyReadable() ? 'public, max-age=31536000, immutable' : 'private, no-store'
    )
    response.header('X-Content-Type-Options', 'nosniff')
    response.header('Content-Security-Policy', "default-src 'none'; sandbox")
    response.header('Cross-Origin-Resource-Policy', 'same-origin')
    return response.stream(stream)
  }
}
