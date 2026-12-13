import ZineImage from '#fanzine/zine_image'
import { urlFor } from '@adonisjs/core/services/url_builder'
import { inject } from '@adonisjs/core'
import { HttpContext } from '@adonisjs/core/http'
import { BaseTransformer } from '@adonisjs/core/transformers'
import type ZinePublication from '#models/zine_publication'
import env from '#start/env'
import UserTransformer from '#transformers/user_transformer'
import { LOCALE_BY_CODE, type AppLocale } from '#values/locales'
import { ZinePublicationStatusSlug } from '#values/zine_publication_status'
import { ZineVisibilitySlug } from '#values/zine_visibility'

export default class ZinePublicationTransformer extends BaseTransformer<ZinePublication> {
  constructor(
    resource: ZinePublication,
    private readonly signedAssetUrls: Record<string, string> = {}
  ) {
    super(resource)
  }

  @inject()
  toObject({ i18n }: HttpContext) {
    const baseUrl = env.get('APP_URL').replace(/\/+$/, '')
    const publicId = this.resource.publicId

    return {
      ...this.pick(this.resource, [
        'id',
        'zineId',
        'publicId',
        'status',
        'visibility',
        'publishedVersion',
        'title',
        'description',
        'authorName',
        'locale',
        'allowDownloadFanzine',
        'moderationReason',
      ]),
      statusSlug: ZinePublicationStatusSlug[this.resource.status],
      visibilitySlug: ZineVisibilitySlug[this.resource.visibility],
      isPubliclyReadable: this.resource.isPubliclyReadable(),
      isTakenDown: this.resource.isTakenDown(),
      isIndexable: this.resource.isIndexable(),
      sharePath: `/z/${publicId}`,
      shareUrl: `${baseUrl}/z/${publicId}`,
      coverUrl: this.resource.coverKey
        ? new ZineImage(this.resource.coverKey).publishedCoverUrl(publicId)
        : null,
      ogImageUrl: this.resource.ogImageKey
        ? new ZineImage(this.resource.ogImageKey).socialCardUrl(publicId, baseUrl)
        : null,
      publishedAt: {
        raw: this.resource.publishedAt.toISO(),
        formatted: i18n.formatDate(this.resource.publishedAt, { dateStyle: 'medium' }),
      },
    }
  }

  @inject()
  async forReader(ctx: HttpContext) {
    const baseUrl = env.get('APP_URL').replace(/\/+$/, '')
    const publicId = this.resource.publicId
    const assetUrls: Record<string, string> = {}

    for (const sha256 of Object.keys(this.resource.document?.assets ?? {})) {
      assetUrls[sha256] = urlFor('published_zine_assets.show', { publicId, sha256 })
    }

    const viewer = ctx.auth.user
    const canManage = Boolean(viewer && viewer.id === this.resource.userId)

    const localeMeta =
      this.resource.locale && this.resource.locale in LOCALE_BY_CODE
        ? LOCALE_BY_CODE[this.resource.locale as AppLocale]
        : null
    const fallbackOgImageUrl =
      !localeMeta || localeMeta.isDefault
        ? `${baseUrl}/images/og-fanzines.png`
        : `${baseUrl}/images/og-fanzines-${localeMeta.code}.png`

    return {
      ...this.pick(this.resource, [
        'zineId',
        'publicId',
        'title',
        'description',
        'authorName',
        'locale',
        'allowDownloadFanzine',
      ]),
      isPubliclyReadable: this.resource.isPubliclyReadable(),
      isTakenDown: this.resource.isTakenDown(),
      isIndexable: this.resource.isIndexable(),
      shareUrl: `${baseUrl}/z/${publicId}`,
      coverUrl: this.resource.coverKey
        ? new ZineImage(this.resource.coverKey).publishedCoverUrl(publicId)
        : null,
      ogImageUrl: this.resource.ogImageKey
        ? new ZineImage(this.resource.ogImageKey).socialCardUrl(publicId, baseUrl)
        : fallbackOgImageUrl,
      document: this.resource.document,
      assetUrls,
      signedAssetUrls: this.signedAssetUrls,
      signedCoverUrl: this.resource.coverKey
        ? await new ZineImage(this.resource.coverKey).signedUrl()
        : null,
      canManage,
    }
  }

  @inject()
  forModeration(ctx: HttpContext) {
    const base = this.toObject(ctx)
    const moderatedAt = this.resource.moderatedAt
    const statusKind = this.resource.isTakenDown()
      ? ('danger' as const)
      : this.resource.isPubliclyReadable()
        ? ('live' as const)
        : ('draft' as const)
    const statusLabel = this.resource.isTakenDown()
      ? ctx.i18n.t('zines.status.takenDown')
      : this.resource.isPubliclyReadable()
        ? ctx.i18n.t('zines.status.shared')
        : ctx.i18n.t('zines.status.unpublished')

    return {
      ...base,
      statusKind,
      statusLabel,
      author: UserTransformer.transform(this.whenLoaded(this.resource.user)),
      moderatedAt: moderatedAt
        ? {
            raw: moderatedAt.toISO(),
            formatted: ctx.i18n.formatDate(moderatedAt, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          }
        : null,
    }
  }
}
