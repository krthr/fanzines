import { belongsTo, column, manyToMany, scope } from '@adonisjs/lucid/orm'
import type { BelongsTo, ManyToMany } from '@adonisjs/lucid/types/relations'
import { ZinePublicationSchema } from '#database/schema'
import User from '#models/user'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { ZineVisibility } from '#values/zine_visibility'
import type { ZineDocumentV1 } from '../../types/fanzine.js'

export default class ZinePublication extends ZinePublicationSchema {
  @column({
    consume: (value: unknown): ZineDocumentV1 =>
      typeof value === 'string' ? (JSON.parse(value) as ZineDocumentV1) : (value as ZineDocumentV1),
    prepare: (value: unknown): string =>
      typeof value === 'string' ? value : JSON.stringify(value),
  })
  declare document: ZineDocumentV1

  @column({
    consume: (value: unknown): boolean => Boolean(value),
  })
  declare allowDownloadFanzine: boolean

  @belongsTo(() => Zine)
  declare zine: BelongsTo<typeof Zine>

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  @belongsTo(() => User, { foreignKey: 'moderatedByUserId' })
  declare moderatedBy: BelongsTo<typeof User>

  @manyToMany(() => ZineAsset, {
    pivotTable: 'zine_publication_assets',
    pivotForeignKey: 'zine_publication_id',
    pivotRelatedForeignKey: 'zine_asset_id',
  })
  declare assets: ManyToMany<typeof ZineAsset>

  static active = scope((query) => {
    query.where('status', ZinePublicationStatus.ACTIVE)
  })

  static forUser = scope((query, userId: number) => {
    query.where('userId', userId)
  })

  isPubliclyReadable(): boolean {
    return this.status === ZinePublicationStatus.ACTIVE
  }

  isTakenDown(): boolean {
    return this.status === ZinePublicationStatus.TAKEN_DOWN
  }

  isIndexable(): boolean {
    return this.isPubliclyReadable() && this.visibility === ZineVisibility.PUBLIC
  }
}
