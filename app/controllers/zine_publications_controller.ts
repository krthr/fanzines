import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import ZineConflictException from '#exceptions/zine_conflict_exception'
import ImagePayload from '#fanzine/image_payload'
import ClientConnection from '#http/client_connection'
import ZinePolicy from '#policies/zine_policy'
import ZinePublishingService from '#services/zine_publishing_service'
import ZinePublicationTransformer from '#transformers/zine_publication_transformer'
import { publishZineValidator, unpublishZineValidator } from '#validators/zine_publication'
import { ZineVisibility } from '#values/zine_visibility'

export default class ZinePublicationsController {
  @inject()
  async store(
    { auth, bouncer, i18n, params, request, serialize }: HttpContext,
    publishing: ZinePublishingService
  ) {
    const user = auth.getUserOrFail()
    const zine = await user.related('zines').query().where('id', params.zine_id).firstOrFail()
    await bouncer.with(ZinePolicy).authorize('publish', zine)

    const payload = await request.validateUsing(publishZineValidator)
    if (payload.expectedVersion !== zine.version) {
      throw new ZineConflictException(zine.version, zine.updatedAt.toISO()!)
    }

    const [cover, ogImage] = await Promise.all([
      payload.cover?.tmpPath ? ImagePayload.fromCoverFile(payload.cover.tmpPath) : undefined,
      payload.ogImage?.tmpPath ? ImagePayload.fromOgFile(payload.ogImage.tmpPath) : undefined,
    ])

    const publication = await publishing.publish(user, zine, {
      missingImage: i18n.t('zines.errors.missingImage'),
      storageQuotaExceeded: i18n.t('zines.errors.storageQuotaExceeded'),
      expectedRevision: payload.expectedRevision,
      title: payload.title !== undefined ? (payload.title ?? '') : zine.title,
      description: payload.description ?? null,
      authorName: payload.authorName !== undefined ? payload.authorName : user.fullName,
      visibility: ZineVisibility.UNLISTED,
      allowDownloadFanzine: payload.allowDownloadFanzine ?? false,
      cover,
      ogImage,
    })

    const posthog = await app.container.make('posthog')
    posthog?.capture({
      distinctId: String(user.id),
      event: 'zine_published',
      properties: {
        app: 'fanzines',
        surface: 'server',
        visibility: publication.visibility,
        allow_download_fanzine: publication.allowDownloadFanzine,
        has_cover: Boolean(publication.coverKey),
        has_og_image: Boolean(publication.ogImageKey),
      },
    })

    return serialize(ZinePublicationTransformer.transform(publication).useVariant('forSharing'))
  }

  async destroy(ctx: HttpContext) {
    const { auth, bouncer, i18n, params, response, serialize, session } = ctx
    const user = auth.getUserOrFail()
    const zine = await user.related('zines').query().where('id', params.zine_id).firstOrFail()
    await bouncer.with(ZinePolicy).authorize('publish', zine)

    const { expectedRevision } = await ctx.request.validateUsing(unpublishZineValidator)
    const publication = await zine
      .related('publication')
      .query()
      .where('userId', user.id)
      .firstOrFail()
    if (await publication.unpublish(expectedRevision)) {
      const posthog = await app.container.make('posthog')
      posthog?.capture({
        distinctId: String(user.id),
        event: 'zine_unpublished',
        properties: { app: 'fanzines', surface: 'server' },
      })
    }

    if (new ClientConnection(ctx).expectsJson()) {
      return serialize(ZinePublicationTransformer.transform(publication).useVariant('forSharing'))
    }

    session.flash('success', i18n.t('zines.flash.unpublished'))
    return response.redirect().back()
  }
}
