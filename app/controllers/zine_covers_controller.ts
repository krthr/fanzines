import type { HttpContext } from '@adonisjs/core/http'
import ZineImage from '#fanzine/zine_image'
import ZinePolicy from '#policies/zine_policy'

export default class ZineCoversController {
  async show({ auth, bouncer, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user.related('zines').query().where('id', params.id).firstOrFail()

    await bouncer.with(ZinePolicy).authorize('view', zine)

    if (!zine.coverKey) {
      return response.status(404)
    }

    const image = new ZineImage(zine.coverKey)
    response.header('X-Content-Type-Options', 'nosniff')
    response.header('Cross-Origin-Resource-Policy', 'same-origin')
    return image.serve(response, 'private, max-age=31536000, immutable')
  }
}
