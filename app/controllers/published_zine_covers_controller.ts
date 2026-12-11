import type { HttpContext } from '@adonisjs/core/http'
import drive from '@adonisjs/drive/services/main'
import ZinePublication from '#models/zine_publication'
import ZinePolicy from '#policies/zine_policy'

export default class PublishedZineCoversController {
  async show({ bouncer, params, request, response }: HttpContext) {
    // Global touch: public reader cover lookup by publicId, gated by ZinePolicy.viewPublished.
    const publication = await ZinePublication.query()
      .where('publicId', params.publicId)
      .firstOrFail()

    const canView = await bouncer.with(ZinePolicy).allows('viewPublished', publication)
    if (!canView) {
      return response.status(publication.isTakenDown() ? 410 : 404)
    }

    if (!publication.coverKey) {
      return response.status(404)
    }

    const disk = drive.use()
    if (!(await disk.exists(publication.coverKey))) {
      return response.status(404)
    }

    const cacheToken = publication.coverKey
      .split('/')
      .pop()!
      .replace(/\.[^.]+$/, '')
    const versionMatch = String(request.input('v', '')) === cacheToken
    const contentType = publication.coverKey.endsWith('.png') ? 'image/png' : 'image/webp'
    const stream = await disk.getStream(publication.coverKey)

    response.header('Content-Type', contentType)
    response.header(
      'Cache-Control',
      publication.isPubliclyReadable()
        ? versionMatch
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=300, stale-while-revalidate=3600'
        : 'private, no-store'
    )
    response.header('X-Content-Type-Options', 'nosniff')
    response.header('Cross-Origin-Resource-Policy', 'cross-origin')
    return response.stream(stream)
  }
}
