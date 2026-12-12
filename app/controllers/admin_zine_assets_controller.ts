import type { HttpContext } from '@adonisjs/core/http'
import drive from '@adonisjs/drive/services/main'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'

export default class AdminZineAssetsController {
  async show({ params, response }: HttpContext) {
    // Global preview is gated by admin.access. Only serve assets of this draft's owner.
    const zine = await Zine.findOrFail(params.zine_id)
    if (!zine.referencesAsset(params.sha256)) {
      return response.status(404)
    }

    const asset = await ZineAsset.query()
      .where('userId', zine.userId)
      .where('sha256', params.sha256)
      .firstOrFail()

    const stream = await drive.use().getStream(asset.storageKey)
    response.header('Content-Type', asset.mimeType)
    response.header('Cache-Control', 'private, no-store')
    response.header('X-Robots-Tag', 'noindex, nofollow')
    response.header('X-Content-Type-Options', 'nosniff')
    response.header('Content-Security-Policy', "default-src 'none'; sandbox")
    response.header('Cross-Origin-Resource-Policy', 'same-origin')
    return response.stream(stream)
  }
}
