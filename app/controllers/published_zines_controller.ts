import type { HttpContext } from '@adonisjs/core/http'
import ZinePublication from '#models/zine_publication'
import ZinePolicy from '#policies/zine_policy'
import env from '#start/env'
import ZinePublicationTransformer from '#transformers/zine_publication_transformer'

export default class PublishedZinesController {
  async show({ bouncer, i18n, inertia, params, response }: HttpContext) {
    // Global touch: public shareable reader resolves a zine by its unguessable publicId,
    // gated below by ZinePolicy.viewPublished (active snapshot, owner, or moderator).
    const publication = await ZinePublication.query()
      .where('publicId', params.publicId)
      .preload('assets')
      .firstOrFail()

    const canView = await bouncer.with(ZinePolicy).allows('viewPublished', publication)
    if (!canView) {
      response.header('X-Robots-Tag', 'noindex, nofollow')
      response.status(publication.isTakenDown() ? 410 : 404)
      return inertia.render('errors/not_found', {})
    }

    if (!publication.isIndexable()) {
      response.header('X-Robots-Tag', 'noindex, nofollow')
    }

    const baseUrl = env.get('APP_URL').replace(/\/+$/, '')
    const fallbackTitle = i18n.t('zines.untitled')
    const displayTitle = publication.title.trim() || fallbackTitle
    const ogTitle = `${displayTitle} | Fanzines`
    const ogDescription =
      publication.description?.trim() ||
      i18n.t('reader.seo.defaultDescription', { title: displayTitle })
    const ogImage = publication.ogImageKey
      ? `${baseUrl}/z/${publication.publicId}/og.png?v=${publication.publishedVersion}`
      : `${baseUrl}/images/og-fanzines.webp`

    return inertia.render(
      'zines/show',
      {
        publication: () =>
          ZinePublicationTransformer.transform(publication).useVariant('forReader'),
      },
      {
        readerMeta: {
          title: ogTitle,
          description: ogDescription,
          ogImage,
          url: `${baseUrl}/z/${publication.publicId}`,
          robots: publication.isIndexable() ? 'index, follow' : 'noindex, nofollow',
        },
      }
    )
  }
}
