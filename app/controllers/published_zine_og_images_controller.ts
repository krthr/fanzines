import type { HttpContext } from '@adonisjs/core/http'
import drive from '@adonisjs/drive/services/main'
import ZinePublication from '#models/zine_publication'

export default class PublishedZineOgImagesController {
  async handle({ params, request, response }: HttpContext) {
    // Global touch: public OpenGraph card image lookup by publicId for social crawlers,
    // restricted strictly to active (non-taken-down, non-unpublished) publications.
    const publication = await ZinePublication.query()
      .where('publicId', params.publicId)
      .firstOrFail()

    if (!publication.isPubliclyReadable()) {
      return response.status(publication.isTakenDown() ? 410 : 404)
    }

    if (!publication.ogImageKey) {
      return response.status(404)
    }

    const disk = drive.use()
    if (!(await disk.exists(publication.ogImageKey))) {
      return response.status(404)
    }

    const cacheToken = publication.ogImageKey
      .split('/')
      .pop()!
      .replace(/\.[^.]+$/, '')
    const versionMatch = String(request.input('v', '')) === cacheToken
    const contentType = publication.ogImageKey.endsWith('.jpg') ? 'image/jpeg' : 'image/png'
    const stream = await disk.getStream(publication.ogImageKey)

    response.header('Content-Type', contentType)
    response.header(
      'Cache-Control',
      versionMatch
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=300, stale-while-revalidate=86400'
    )
    response.header('X-Content-Type-Options', 'nosniff')
    response.header('Cross-Origin-Resource-Policy', 'cross-origin')
    return response.stream(stream)
  }
}
