import type { HttpContext } from '@adonisjs/core/http'
import i18nManager from '@adonisjs/i18n/services/main'
import ZineImage from '#fanzine/zine_image'
import UserEntitlement from '#models/user_entitlement'
import ZinePublication from '#models/zine_publication'
import ZineAsset from '#models/zine_asset'
import ZinePolicy from '#policies/zine_policy'
import env from '#start/env'
import ZinePublicationTransformer from '#transformers/zine_publication_transformer'
import { LOCALE_BY_CODE, type AppLocale } from '#values/locales'

export default class PublishedZinesController {
  async show(ctx: HttpContext) {
    const { bouncer, inertia, params, response } = ctx
    // Global touch: public shareable reader resolves a zine by its unguessable publicId,
    // gated below by ZinePolicy.viewPublished (active snapshot, owner, or moderator).
    const publication = await ZinePublication.query()
      .where('publicId', params.publicId)
      .firstOrFail()

    response.header('Cache-Control', 'private, no-store')
    const canView = await bouncer.with(ZinePolicy).allows('viewPublished', publication)
    if (!canView) {
      response.header('X-Robots-Tag', 'noindex, nofollow')
      response.status(publication.isTakenDown() ? 410 : 404)
      return inertia.render('errors/not_found', {})
    }

    if (!publication.isPubliclyReadable()) inertia.encryptHistory()

    const pubLocaleMeta =
      publication.locale && publication.locale in LOCALE_BY_CODE
        ? LOCALE_BY_CODE[publication.locale as AppLocale]
        : null
    if (pubLocaleMeta) {
      ctx.i18n = i18nManager.locale(pubLocaleMeta.code)
      if ('view' in ctx) {
        ctx.view.share({
          i18n: ctx.i18n,
          locale: pubLocaleMeta,
        })
      }
    }

    if (!publication.isIndexable()) {
      response.header('X-Robots-Tag', 'noindex, nofollow')
    }

    const authorEntitlement = await UserEntitlement.forUser(publication.userId)
    const hideBranding = authorEntitlement?.hasActivePro() ?? false

    const baseUrl = env.get('APP_URL').replace(/\/+$/, '')
    const fallbackTitle = ctx.i18n.t('zines.untitled')
    const displayTitle = publication.title.trim() || fallbackTitle
    const ogTitle = hideBranding ? displayTitle : `${displayTitle} | Fanzines`
    const ogDescription =
      publication.description?.trim() ||
      (hideBranding
        ? displayTitle
        : ctx.i18n.t('reader.seo.defaultDescription', { title: displayTitle }))
    const fallbackOgImage =
      !pubLocaleMeta || pubLocaleMeta.isDefault
        ? `${baseUrl}/images/og-fanzines.png`
        : `${baseUrl}/images/og-fanzines-${pubLocaleMeta.code}.png`
    const ogImage = publication.ogImageKey
      ? new ZineImage(publication.ogImageKey).socialCardUrl(publication.publicId, baseUrl)
      : fallbackOgImage

    return inertia.render(
      'zines/show',
      {
        publication: async () => {
          const urls = await ZineAsset.signedUrlsFor(publication)
          return ZinePublicationTransformer.transform(publication, urls).useVariant('forReader')
        },
        hideBranding,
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
