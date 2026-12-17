import type { HttpContext } from '@adonisjs/core/http'
import ZineImage from '#fanzine/zine_image'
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

    return new ZineImage(asset.storageKey, asset.mimeType).serveAsset(
      response,
      'private, max-age=31536000, immutable'
    )
  }
}
