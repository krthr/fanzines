import { inject } from '@adonisjs/core'
import { HttpContext } from '@adonisjs/core/http'
import { BaseTransformer } from '@adonisjs/core/transformers'
import type ZinePublication from '#models/zine_publication'
import env from '#start/env'
import UserTransformer from '#transformers/user_transformer'
import { ZinePublicationStatusSlug } from '#values/zine_publication_status'
import { ZineVisibilitySlug } from '#values/zine_visibility'

export default class ZinePublicationTransformer extends BaseTransformer<ZinePublication> {
  @inject()
  toObject({ i18n }: HttpContext) {
    const baseUrl = env.get('APP_URL').replace(/\/+$/, '')
    const publicId = this.resource.publicId
    const version = this.resource.publishedVersion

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
      coverUrl: this.resource.coverKey ? `/z/${publicId}/cover?v=${version}` : null,
      ogImageUrl: this.resource.ogImageKey ? `${baseUrl}/z/${publicId}/og.png?v=${version}` : null,
      publishedAt: {
        raw: this.resource.publishedAt.toISO(),
        formatted: i18n.formatDate(this.resource.publishedAt, { dateStyle: 'medium' }),
      },
    }
  }

  @inject()
  forReader(ctx: HttpContext) {
    const base = this.toObject(ctx)
    const assetUrls: Record<string, string> = {}

    if (Array.isArray(this.resource.assets)) {
      for (const asset of this.resource.assets) {
        assetUrls[asset.sha256] = `/z/${this.resource.publicId}/assets/${asset.sha256}`
      }
    }

    const viewer = ctx.auth.user
    const canManage = Boolean(viewer && viewer.id === this.resource.userId)

    return {
      ...base,
      document: this.resource.document,
      assetUrls,
      canManage,
    }
  }

  @inject()
  forModeration(ctx: HttpContext) {
    const base = this.toObject(ctx)
    const moderatedAt = this.resource.moderatedAt

    return {
      ...base,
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
