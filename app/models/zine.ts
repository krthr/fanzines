import { DateTime } from 'luxon'
import { belongsTo, column, hasOne, manyToMany, scope } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasOne, ManyToMany } from '@adonisjs/lucid/types/relations'
import { ZineSchema } from '#database/schema'
import User from '#models/user'
import ZineAsset from '#models/zine_asset'
import ZinePublication from '#models/zine_publication'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import type { ZineDocumentV1 } from '../../types/fanzine.js'

export default class Zine extends ZineSchema {
  @column({
    consume: (value: unknown): ZineDocumentV1 =>
      typeof value === 'string' ? (JSON.parse(value) as ZineDocumentV1) : (value as ZineDocumentV1),
    prepare: (value: unknown): string =>
      typeof value === 'string' ? value : JSON.stringify(value),
  })
  declare document: ZineDocumentV1

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  @hasOne(() => ZinePublication)
  declare publication: HasOne<typeof ZinePublication>

  @manyToMany(() => ZineAsset, {
    pivotTable: 'zine_draft_assets',
    pivotForeignKey: 'zine_id',
    pivotRelatedForeignKey: 'zine_asset_id',
  })
  declare assets: ManyToMany<typeof ZineAsset>

  static forUser = scope((query, userId: number) => {
    query.where('userId', userId)
  })

  isPublished(): boolean {
    return this.publication?.status === ZinePublicationStatus.ACTIVE
  }

  hasUnpublishedChanges(): boolean {
    if (!this.publication || this.publication.status !== ZinePublicationStatus.ACTIVE) {
      return false
    }

    return this.version > this.publication.publishedVersion
  }

  touchUpdatedAt() {
    this.updatedAt = DateTime.now()
  }
}
