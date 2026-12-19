import { belongsTo, column, hasOne, scope } from '@adonisjs/lucid/orm'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import type { BelongsTo, HasOne } from '@adonisjs/lucid/types/relations'
import { ZineSchema } from '#database/schema'
import ZineConflictException from '#exceptions/zine_conflict_exception'
import FanzineDocument from '#fanzine/fanzine_document'
import User from '#models/user'
import ZineAsset from '#models/zine_asset'
import ZinePublication from '#models/zine_publication'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import type { ZineDocumentV1 } from '../../types/fanzine.js'

const PUBLICATION_STATUS_FILTER = {
  active: ZinePublicationStatus.ACTIVE,
  unpublished: ZinePublicationStatus.UNPUBLISHED,
  taken_down: ZinePublicationStatus.TAKEN_DOWN,
} as const

export default class Zine extends ZineSchema {
  @column(FanzineDocument.columnCodec)
  declare document: ZineDocumentV1

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  @hasOne(() => ZinePublication)
  declare publication: HasOne<typeof ZinePublication>

  static forUser = scope((query, userId: number) => {
    query.where('userId', userId)
  })

  static publicationStatus = scope<
    typeof Zine,
    (
      query: ModelQueryBuilderContract<typeof Zine>,
      status: 'draft' | 'active' | 'unpublished' | 'taken_down'
    ) => void
  >((query, status) => {
    if (status === 'draft') {
      query.doesntHave('publication')
      return
    }
    query.whereHas('publication', (pub) => pub.where('status', PUBLICATION_STATUS_FILTER[status]))
  })

  static async countForUser(userId: number, client?: TransactionClientContract): Promise<number> {
    const row = await Zine.query({ client }).where('userId', userId).count('* as total').first()
    return Number(row?.$extras.total ?? 0)
  }

  // A copy or publication must not restore images released while its cover was uploading.
  async assertCurrent(client: TransactionClientContract) {
    const latest = await Zine.query({ client })
      .select('version', 'updatedAt')
      .where('userId', this.userId)
      .where('id', this.id)
      .firstOrFail()
    if (latest.version !== this.version) {
      throw new ZineConflictException(latest.version, latest.updatedAt.toISO()!)
    }
  }

  async legacyImageReferences(editor?: string, client?: TransactionClientContract) {
    if (this.ownedImagesAt) return []
    const publication = await ZinePublication.query({ client })
      .where('userId', this.userId)
      .where('zineId', this.id)
      .first()
    const reserved = editor
      ? await ZineAsset.query({ client })
          .join('zine_asset_reservations as r', 'r.asset_id', 'zine_assets.id')
          .where('zine_assets.user_id', this.userId)
          .where('r.editor', `${this.id}:${editor}`)
          .select('zine_assets.sha256')
      : []
    return [
      ...FanzineDocument.storedAssetIds(this.document),
      ...(publication ? FanzineDocument.storedAssetIds(publication.document) : []),
      ...reserved.map((asset) => asset.sha256),
    ]
  }

  isPublished(): boolean {
    return this.publication?.status === ZinePublicationStatus.ACTIVE
  }

  hasUnpublishedChanges(): boolean {
    return this.isPublished() && this.version > this.publication.publishedVersion
  }

  referencesAsset(sha256: string): boolean {
    return FanzineDocument.storedAssetIds(this.document).includes(sha256)
  }
}
