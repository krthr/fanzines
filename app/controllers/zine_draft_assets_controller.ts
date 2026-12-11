import type { HttpContext } from '@adonisjs/core/http'
import drive from '@adonisjs/drive/services/main'
import ZinePolicy from '#policies/zine_policy'

export default class ZineDraftAssetsController {
  async show({ auth, bouncer, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user.related('zines').query().where('id', params.zine_id).firstOrFail()

    await bouncer.with(ZinePolicy).authorize('view', zine)

    if (!zine.referencesAsset(params.sha256)) {
      return response.status(404)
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
