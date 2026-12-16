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

  #sharedUrls() {
    const baseUrl = env.get('APP_URL').replace(/\/+$/, '')
    const { publicId, coverKey, ogImageKey } = this.resource
    return {
      baseUrl,
      shareUrl: `${baseUrl}/z/${publicId}`,
      coverUrl: coverKey ? new ZineImage(coverKey).publishedCoverUrl(publicId) : null,
      ogImageUrl: ogImageKey ? new ZineImage(ogImageKey).socialCardUrl(publicId, baseUrl) : null,
    }
  }

  @inject()
  toObject({ i18n }: HttpContext) {
    const { shareUrl, coverUrl, ogImageUrl } = this.#sharedUrls()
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
      sharePath: `/z/${this.resource.publicId}`,
      shareUrl,
      coverUrl,
      ogImageUrl,
      publishedAt: {
        raw: this.resource.publishedAt.toISO(),
        formatted: i18n.formatDate(this.resource.publishedAt, { dateStyle: 'medium' }),
      },
    }
  }

  @inject()
  async forReader(ctx: HttpContext) {
    const { baseUrl, shareUrl, coverUrl, ogImageUrl } = this.#sharedUrls()
    const publicId = this.resource.publicId
    const assetUrls = Object.fromEntries(
      Object.keys(this.resource.document?.assets ?? {}).map((sha256) => [
        sha256,
        urlFor('published_zine_assets.show', { publicId, sha256 }),
      ])
    )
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
      shareUrl,
      coverUrl,
      ogImageUrl: ogImageUrl ?? fallbackOgImageUrl,
      document: this.resource.document,
      assetUrls,
      signedAssetUrls: this.signedAssetUrls,
      signedCoverUrl: this.resource.coverKey
        ? await new ZineImage(this.resource.coverKey).signedUrl()
        : null,
      canManage: Boolean(ctx.auth.user && ctx.auth.user.id === this.resource.userId),
    }
  }

  @inject()
  forModeration(ctx: HttpContext) {
    const moderatedAt = this.resource.moderatedAt
    const [statusKind, labelKey] = this.resource.isTakenDown()
      ? (['danger', 'zines.status.takenDown'] as const)
      : this.resource.isPubliclyReadable()
        ? (['live', 'zines.status.shared'] as const)
        : (['draft', 'zines.status.unpublished'] as const)

    return {
      ...this.toObject(ctx),
      statusKind,
      statusLabel: ctx.i18n.t(labelKey),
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
