import { readFile } from 'node:fs/promises'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import ImagePayload from '#fanzine/image_payload'
import ZinePolicy from '#policies/zine_policy'
import ZinePublishingService from '#services/zine_publishing_service'
import ZinePublicationTransformer from '#transformers/zine_publication_transformer'
import { publishZineValidator } from '#validators/zine_publication'
import {
  ALLOWED_COVER_MIME_TYPES,
  ALLOWED_OG_MIME_TYPES,
  MAX_COVER_BYTES,
  MAX_COVER_EDGE_PX,
  MAX_OG_IMAGE_BYTES,
} from '#values/zine_limits'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { ZineVisibility } from '#values/zine_visibility'

export default class ZinePublicationsController {
  @inject()
  async store(
    { auth, bouncer, params, request, serialize }: HttpContext,
    publishing: ZinePublishingService
  ) {
    const user = auth.getUserOrFail()
    const zine = await user.related('zines').query().where('id', params.zine_id).firstOrFail()

    await bouncer.with(ZinePolicy).authorize('publish', zine)

    const payload = await request.validateUsing(publishZineValidator)

    let cover: ImagePayload | undefined
    if (payload.cover?.tmpPath) {
      const rawCover = await readFile(payload.cover.tmpPath)
      cover = ImagePayload.fromBytes(rawCover, {
        maxBytes: MAX_COVER_BYTES,
        allowedMimeTypes: ALLOWED_COVER_MIME_TYPES,
        maxEdgePx: MAX_COVER_EDGE_PX,
      }).stripMetadata()
    }

    let ogImage: ImagePayload | undefined
    if (payload.ogImage?.tmpPath) {
      const rawOg = await readFile(payload.ogImage.tmpPath)
      ogImage = ImagePayload.fromBytes(rawOg, {
        maxBytes: MAX_OG_IMAGE_BYTES,
        allowedMimeTypes: ALLOWED_OG_MIME_TYPES,
        maxEdgePx: MAX_COVER_EDGE_PX,
      }).stripMetadata()
    }

    const publication = await publishing.publish(zine, {
      title: payload.title !== undefined ? (payload.title ?? '') : zine.title,
      description: payload.description ?? null,
      authorName: payload.authorName !== undefined ? payload.authorName : user.fullName,
      visibility: ZineVisibility.UNLISTED,
      allowDownloadFanzine: payload.allowDownloadFanzine ?? false,
      cover,
      ogImage,
    })

    const posthog = await app.container.make('posthog')
    if (posthog) {
      posthog.capture({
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
    }

    return serialize(ZinePublicationTransformer.transform(publication))
  }

  async destroy({
    auth,
    bouncer,
    i18n,
    params,
    request,
    response,
    serialize,
    session,
  }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user.related('zines').query().where('id', params.zine_id).firstOrFail()

    await bouncer.with(ZinePolicy).authorize('publish', zine)

    const publication = await zine.related('publication').query().firstOrFail()
    if (!publication.isTakenDown()) {
      const wasPublished = publication.status !== ZinePublicationStatus.UNPUBLISHED
      publication.status = ZinePublicationStatus.UNPUBLISHED
      await publication.save()

      if (wasPublished) {
        const posthog = await app.container.make('posthog')
        if (posthog) {
          posthog.capture({
            distinctId: String(user.id),
            event: 'zine_unpublished',
            properties: {
              app: 'fanzines',
              surface: 'server',
            },
          })
        }
      }
    }

    if (!request.header('x-inertia') && request.accepts(['html', 'json']) === 'json') {
      return serialize(ZinePublicationTransformer.transform(publication))
    }

    session.flash('success', i18n.t('zines.flash.unpublished'))
    return response.redirect().back()
  }
}
