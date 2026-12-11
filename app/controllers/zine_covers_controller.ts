import type { HttpContext } from '@adonisjs/core/http'
import drive from '@adonisjs/drive/services/main'
import ZinePolicy from '#policies/zine_policy'

export default class ZineCoversController {
  async show({ auth, bouncer, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user.related('zines').query().where('id', params.id).firstOrFail()

    await bouncer.with(ZinePolicy).authorize('view', zine)

    if (!zine.coverKey) {
      return response.status(404)
    }

    const disk = drive.use()
    if (!(await disk.exists(zine.coverKey))) {
      return response.status(404)
    }

    const contentType = zine.coverKey.endsWith('.png') ? 'image/png' : 'image/webp'
    const stream = await disk.getStream(zine.coverKey)
    response.header('Content-Type', contentType)
    response.header('Cache-Control', 'private, max-age=31536000, immutable')
    response.header('X-Content-Type-Options', 'nosniff')
    response.header('Cross-Origin-Resource-Policy', 'same-origin')
    return response.stream(stream)
  }
}
