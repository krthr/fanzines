import { urlFor } from '@adonisjs/core/services/url_builder'
import UserTransformer from '#transformers/user_transformer'
import { ZinePublicationStatusSlug } from '#values/zine_publication_status'
import { inject } from '@adonisjs/core'
import { HttpContext } from '@adonisjs/core/http'
import { BaseTransformer } from '@adonisjs/core/transformers'
import type Zine from '#models/zine'
import ZinePolicy from '#policies/zine_policy'
import ZinePublicationTransformer from '#transformers/zine_publication_transformer'

export default class ZineTransformer extends BaseTransformer<Zine> {
  @inject()
  async toObject({ i18n, bouncer }: HttpContext) {
    const policy = bouncer.with(ZinePolicy)
    const publication = this.whenLoaded(this.resource.publication)

    return {
      ...this.pick(this.resource, [
        'id',
        'title',
        'format',
        'paperSize',
        'locale',
        'version',
        'elementCount',
        'filledPageCount',
      ]),
      coverUrl: this.resource.coverKey
        ? `/zines/${this.resource.id}/cover?v=${this.resource.version}`
        : null,
      hasUnpublishedChanges: this.resource.hasUnpublishedChanges(),
      createdAt: {
        raw: this.resource.createdAt.toISO(),
        formatted: i18n.formatDate(this.resource.createdAt, { dateStyle: 'medium' }),
      },
      updatedAt: {
        raw: this.resource.updatedAt.toISO(),
        formatted: i18n.formatDate(this.resource.updatedAt, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      },
      publication: publication ? ZinePublicationTransformer.transform(publication) : null,
      permissions: {
        update: await policy.allows('update', this.resource),
        delete: await policy.allows('delete', this.resource),
        publish: await policy.allows('publish', this.resource),
      },
    }
  }

  @inject()
  async forEditor(ctx: HttpContext) {
    const base = await this.toObject(ctx)
    const assetUrls: Record<string, string> = {}

    for (const sha256 of Object.keys(this.resource.document?.assets ?? {})) {
      assetUrls[sha256] = `/zines/${this.resource.id}/assets/${sha256}`
    }

    return {
      ...base,
      displayTitle: this.resource.title.trim() || ctx.i18n.t('zines.untitled'),
      document: this.resource.document,
      assetUrls,
    }
  }

  @inject()
  async forSaveResult({ i18n }: HttpContext) {
    return {
      ...this.pick(this.resource, ['id', 'title', 'version', 'elementCount', 'filledPageCount']),
      coverUrl: this.resource.coverKey
        ? `/zines/${this.resource.id}/cover?v=${this.resource.version}`
        : null,
      hasUnpublishedChanges: this.resource.hasUnpublishedChanges(),
      updatedAt: {
        raw: this.resource.updatedAt.toISO(),
        formatted: i18n.formatDate(this.resource.updatedAt, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      },
    }
  }

  @inject()
  forAdmin({ i18n }: HttpContext) {
    const publication = this.whenLoaded(this.resource.publication).value
    return {
      id: this.resource.id,
      title: this.resource.title.trim() || i18n.t('zines.untitled'),
      owner: UserTransformer.transform(this.whenLoaded(this.resource.user))?.useVariant(
        'forCatalog'
      ),
      status: publication ? ZinePublicationStatusSlug[publication.status] : ('draft' as const),
      hasUnpublishedChanges: this.resource.hasUnpublishedChanges(),
      updated: {
        raw: this.resource.updatedAt.toISO(),
        formatted: i18n.formatDate(this.resource.updatedAt, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      },
    }
  }

  @inject()
  forAdminReader({ i18n }: HttpContext) {
    const assetUrls: Record<string, string> = {}
    for (const sha256 of Object.keys(this.resource.document.assets)) {
      assetUrls[sha256] = urlFor('admin_zine_assets.show', { zine_id: this.resource.id, sha256 })
    }

    return {
      title: this.resource.title.trim() || i18n.t('zines.untitled'),
      document: this.resource.document,
      assetUrls,
    }
  }
}
